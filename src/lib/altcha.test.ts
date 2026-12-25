import { createChallenge as createSignedChallenge, randomInt, solveChallenge, type Challenge } from "altcha-lib";
import { deriveKey } from "altcha-lib/algorithms/pbkdf2";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createAltchaGuard,
  newChallenge,
  purgeExpiredAltchaReplays,
  purgeExpiredAltchaReplaysAll,
  verifyAltcha,
  type AltchaReplayDb,
} from "./altcha";
import { DEFAULT_WORKSPACE_ID, tenantContext, type TenantContext } from "./tenant/types";

// Base injectée : la couche à tenant est remplacée par une table `AltchaReplay` en mémoire,
// partagée par toutes les gardes du fichier (autant de « processus »), avec la règle de la vraie
// table — clé primaire sur la signature, conflit P2002 — et un commutateur « base indisponible ».
const store = vi.hoisted(() => {
  const state = {
    rows: new Map<string, Date>(),
    unavailable: false,
    // Contextes passés à la couche à tenant, dans l'ordre des appels.
    contexts: [] as Array<{ workspaceId: string; mode: string; actor: string }>,
    // Le client `db` reçu par le callback de `tenantDb` : la table `altchaReplay` y est un modèle.
    altchaReplay: {
      async create({ data }: { data: { signature: string; expiresAt: Date } }) {
        if (state.unavailable) {
          throw Object.assign(new Error("connect ECONNREFUSED postgresql://app:s3cr3t@db:5432/forms"), {
            code: "ECONNREFUSED",
          });
        }
        if (state.rows.has(data.signature)) {
          throw Object.assign(new Error("Unique constraint failed on the fields: (`signature`)"), { code: "P2002" });
        }
        state.rows.set(data.signature, data.expiresAt);
        return { signature: data.signature };
      },
      async deleteMany({ where }: { where: { expiresAt: { lt: Date } } }) {
        let count = 0;
        for (const [signature, expiresAt] of state.rows) {
          if (expiresAt < where.expiresAt.lt) {
            state.rows.delete(signature);
            count++;
          }
        }
        return { count };
      },
    },
  };
  return state;
});

vi.mock("@/lib/tenant/db", () => ({
  tenantDb: async (ctx: TenantContext, fn: (db: typeof store) => Promise<unknown>) => {
    store.contexts.push({ workspaceId: ctx.workspaceId, mode: ctx.mode, actor: ctx.actor.type });
    return fn(store);
  },
}));

const SPACE_A = "11111111-1111-4111-8111-111111111111";
const SPACE_B = "22222222-2222-4222-8222-222222222222";
// En self-hosted, l'espace est toujours `default` (résolution par hôte).
const selfHosted: TenantContext = tenantContext(DEFAULT_WORKSPACE_ID, "self-hosted", { type: "public" });
const saasA: TenantContext = tenantContext(SPACE_A, "saas", { type: "public" });
const saasB: TenantContext = tenantContext(SPACE_B, "saas", { type: "public" });

beforeAll(() => {
  process.env.ALTCHA_HMAC_KEY = "secret-de-test";
});
beforeEach(() => {
  store.rows.clear();
  store.contexts.length = 0;
  store.unavailable = false;
});
afterEach(() => {
  vi.restoreAllMocks();
});

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64");

// Charge du navigateur : le défi résolu.
async function payloadOf(challenge: Challenge) {
  const solution = await solveChallenge({ challenge, deriveKey });
  expect(solution).not.toBeNull();
  return encode({ challenge, solution });
}

// Défi signé par la clé de test, émis hors de `newChallenge` : forme antérieure à l'espace signé,
// défi d'un autre espace ou défi expiré. Mêmes paramètres que les défis « upload » (résolution rapide).
const signedUploadChallenge = (data: Record<string, string | number> | undefined, expiresAt = new Date(Date.now() + 600_000)) =>
  createSignedChallenge({
    algorithm: "PBKDF2/SHA-256",
    cost: 1_000,
    counter: randomInt(500, 2_000),
    deriveKey,
    expiresAt,
    data,
    hmacSignatureSecret: "secret-de-test",
    hmacKeySignatureSecret: "secret-de-test:key",
  });

describe("ALTCHA", () => {
  it("accepte une solution valide une seule fois", async () => {
    const payload = await payloadOf(await newChallenge(selfHosted));
    expect(await verifyAltcha(payload, selfHosted)).toBe(true);
    expect(await verifyAltcha(payload, selfHosted)).toBe(false);
    // La mémoire du processus est un premier filtre : le rejeu évident ne sollicite pas la base.
    expect(store.contexts).toHaveLength(1);
    // Même charge de travail (défi de soumission, compteur aléatoire) que « refuse un défi de
    // soumission pour un dépôt de fichier » : même marge, la résolution peut dépasser 30 s.
  }, 60_000);

  it("refuse une charge vide, illisible ou falsifiée, sans toucher la base", async () => {
    const challenge = await newChallenge(selfHosted);
    expect(await verifyAltcha("", selfHosted)).toBe(false);
    expect(await verifyAltcha("pas-du-base64-json", selfHosted)).toBe(false);
    expect(await verifyAltcha(encode({ challenge, solution: { counter: 1, derivedKey: "00" } }), selfHosted)).toBe(false);
    expect(await verifyAltcha(encode("A".repeat(9_000)), selfHosted)).toBe(false);
    expect(store.contexts).toEqual([]);
  });

  it("refuse une charge de forme trompeuse sans lever d'erreur", async () => {
    const challenge = await newChallenge(selfHosted, "upload");
    // Défi authentique, solution aux types inattendus : altcha-lib lèverait une TypeError.
    expect(await verifyAltcha(encode({ challenge, solution: { counter: 1, derivedKey: 5 } }), selfHosted, "upload")).toBe(false);
    // Défi dont la « signature » n'en a pas la forme : refusé avant toute cryptographie.
    const { signature, ...rest } = challenge;
    const odd = { ...rest, signature: Array.from(String(signature)) };
    expect(await verifyAltcha(encode({ challenge: odd, solution: { counter: 1, derivedKey: "00" } }), selfHosted, "upload")).toBe(false);
    expect(await verifyAltcha(encode({ challenge: [], solution: {} }), selfHosted, "upload")).toBe(false);
    expect(await verifyAltcha(null, selfHosted, "upload")).toBe(false);
    expect(store.contexts).toEqual([]);
  });
});

describe("ALTCHA par usage", () => {
  const solve = async (purpose: "submit" | "upload") => payloadOf(await newChallenge(selfHosted, purpose));

  it("n'accepte un défi « upload » que pour un dépôt de fichier", async () => {
    expect(await verifyAltcha(await solve("upload"), selfHosted, "upload")).toBe(true);
    expect(await verifyAltcha(await solve("upload"), selfHosted)).toBe(false);
  }, 60_000);

  it("refuse un défi de soumission pour un dépôt de fichier", async () => {
    expect(await verifyAltcha(await solve("submit"), selfHosted, "upload")).toBe(false);
  }, 60_000);

  it("refuse un défi dont l'usage a été modifié", async () => {
    const challenge = await newChallenge(selfHosted, "upload");
    const solution = await solveChallenge({ challenge, deriveKey });
    const forged = { ...challenge, parameters: { ...challenge.parameters, data: { purpose: "submit", workspaceId: DEFAULT_WORKSPACE_ID } } };
    expect(await verifyAltcha(encode({ challenge: forged, solution }), selfHosted)).toBe(false);
  }, 60_000);
});

describe("ALTCHA — anti-rejeu en base", () => {
  it("une solution ne sert qu'une fois, même sur deux processus sans mémoire partagée", async () => {
    // L'un après l'autre : la mémoire du second ne connaît pas le jeton, la base si.
    const payload = await payloadOf(await newChallenge(selfHosted, "upload"));
    const first = createAltchaGuard();
    const second = createAltchaGuard();
    expect(await first.verifyAltcha(payload, selfHosted, "upload")).toBe(true);
    expect(await second.verifyAltcha(payload, selfHosted, "upload")).toBe(false);
    expect(store.contexts).toHaveLength(2); // le second a interrogé la base : c'est elle qui refuse

    // Simultanément : la clé primaire ne laisse passer qu'une des deux écritures.
    const race = await payloadOf(await newChallenge(selfHosted, "upload"));
    const processA = createAltchaGuard();
    const processB = createAltchaGuard();
    const outcomes = await Promise.all([processA.verifyAltcha(race, selfHosted, "upload"), processB.verifyAltcha(race, selfHosted, "upload")]);
    expect(outcomes.filter(Boolean)).toHaveLength(1);
    expect(store.rows.size).toBe(2);
  }, 60_000);

  it("un rejeu constaté par la base est retenu par la mémoire du processus", async () => {
    const payload = await payloadOf(await newChallenge(selfHosted, "upload"));
    expect(await verifyAltcha(payload, selfHosted, "upload")).toBe(true);
    // Autre processus : sa mémoire ne connaît pas le jeton, la base répond « déjà consommé ».
    const guard = createAltchaGuard();
    expect(await guard.verifyAltcha(payload, selfHosted, "upload")).toBe(false);
    expect(store.contexts).toHaveLength(2);
    // La ligne est purgée entre-temps : le rejeu reste refusé par la mémoire, sans accès à la base.
    store.rows.clear();
    expect(await guard.verifyAltcha(payload, selfHosted, "upload")).toBe(false);
    expect(store.contexts).toHaveLength(2);
  }, 60_000);

  it("un rejeu déguisé (propriété ajoutée, champs réordonnés) est refusé par la base", async () => {
    const challenge = await newChallenge(selfHosted, "upload");
    const solution = await solveChallenge({ challenge, deriveKey });
    expect(await verifyAltcha(encode({ challenge, solution }), selfHosted, "upload")).toBe(true);
    // Solution toujours cryptographiquement valide (altcha-lib ne lit que `parameters` et
    // `signature`) : la signature canonique du défi est la clé d'anti-rejeu, elle ne change pas.
    const disguised = encode({ solution, challenge: { bruit: 1, signature: challenge.signature, parameters: challenge.parameters } });
    const other = createAltchaGuard();
    expect(await other.verifyAltcha(disguised, selfHosted, "upload")).toBe(false);
    expect(store.contexts).toHaveLength(2); // le rejeu est allé jusqu'à la base : c'est elle qui refuse
    expect(store.rows.size).toBe(1);
  }, 60_000);

  it("inscrit la signature du défi et son expiration, dans l'espace de la requête (acteur public)", async () => {
    const challenge = await newChallenge(selfHosted, "upload");
    expect(await verifyAltcha(await payloadOf(challenge), selfHosted, "upload")).toBe(true);
    expect([...store.rows.entries()]).toEqual([[challenge.signature, new Date((challenge.parameters.expiresAt as number) * 1000)]]);
    expect(store.contexts).toEqual([{ workspaceId: DEFAULT_WORKSPACE_ID, mode: "self-hosted", actor: "public" }]);
  }, 60_000);

  it("refuse un défi expiré sans rien inscrire en base", async () => {
    const payload = await payloadOf(await signedUploadChallenge({ purpose: "upload" }, new Date(Date.now() - 1_000)));
    expect(await verifyAltcha(payload, selfHosted, "upload")).toBe(false);
    expect(store.contexts).toEqual([]);
  }, 60_000);

  it("base indisponible : refuse (échec fermé), ne consomme rien, ne journalise aucun secret", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const payload = await payloadOf(await newChallenge(selfHosted, "upload"));
    store.unavailable = true;
    expect(await verifyAltcha(payload, selfHosted, "upload")).toBe(false);
    // Message constant + code expurgé : ni l'URL de connexion ni le mot de passe du pilote.
    const text = JSON.stringify(logged.mock.calls);
    expect(text).toContain("base indisponible");
    expect(text).toContain("ECONNREFUSED");
    expect(text).not.toContain("s3cr3t");
    expect(text).not.toContain("postgresql://");
    expect(text).not.toContain("db:5432");
    // Rien n'a été consommé : la base revenue, la solution passe.
    store.unavailable = false;
    expect(await verifyAltcha(payload, selfHosted, "upload")).toBe(true);
  }, 60_000);

  it("un rejeu ne fait pas de bruit dans les journaux", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const payload = await payloadOf(await newChallenge(selfHosted, "upload"));
    expect(await verifyAltcha(payload, selfHosted, "upload")).toBe(true);
    expect(await createAltchaGuard().verifyAltcha(payload, selfHosted, "upload")).toBe(false);
    expect(logged).not.toHaveBeenCalled();
  }, 60_000);
});

describe("ALTCHA — espace du défi", () => {
  it("signe l'espace de la requête dans les données du défi", async () => {
    // En self-hosted : espace `default`, sans marque d'usage pour la soumission.
    expect((await newChallenge(selfHosted)).parameters.data).toEqual({ workspaceId: DEFAULT_WORKSPACE_ID });
    const upload = await newChallenge(saasA, "upload");
    expect(upload.parameters.data).toEqual({ workspaceId: SPACE_A, purpose: "upload" });
    expect(upload.signature).toMatch(/^[0-9a-f]{64}$/);
  });

  it("refuse un défi émis pour A sur l'hôte de B", async () => {
    const payload = await payloadOf(await newChallenge(saasA, "upload"));
    expect(await verifyAltcha(payload, saasB, "upload")).toBe(false);
    expect(store.contexts).toEqual([]); // rien n'est écrit sur B
    expect(await verifyAltcha(payload, saasA, "upload")).toBe(true);
    expect(store.contexts).toEqual([{ workspaceId: SPACE_A, mode: "saas", actor: "public" }]);
  }, 60_000);

  it("refuse un défi signé pour un autre espace, même en self-hosted", async () => {
    const payload = await payloadOf(await signedUploadChallenge({ purpose: "upload", workspaceId: SPACE_B }));
    expect(await verifyAltcha(payload, selfHosted, "upload")).toBe(false);
    expect(store.rows.size).toBe(0);
  }, 60_000);

  it("refuse un défi dont l'espace a été réécrit : la signature ne correspond plus", async () => {
    const challenge = await newChallenge(saasA, "upload");
    const solution = await solveChallenge({ challenge, deriveKey });
    const forged = { ...challenge, parameters: { ...challenge.parameters, data: { purpose: "upload", workspaceId: SPACE_B } } };
    expect(await verifyAltcha(encode({ challenge: forged, solution }), saasB, "upload")).toBe(false);
    expect(store.rows.size).toBe(0);
  }, 60_000);

  it("un défi sans espace n'est accepté qu'en self-hosted, jamais en saas", async () => {
    // Défi émis avant la règle : aucune espace dans les données signées.
    const payload = await payloadOf(await signedUploadChallenge({ purpose: "upload" }));
    expect(await verifyAltcha(payload, saasA, "upload")).toBe(false);
    expect(store.contexts).toEqual([]);
    expect(await verifyAltcha(payload, selfHosted, "upload")).toBe(true);
  }, 60_000);

  it("un défi dont l'espace n'est pas une chaîne est refusé", async () => {
    const payload = await payloadOf(await signedUploadChallenge({ purpose: "upload", workspaceId: 42 }));
    expect(await verifyAltcha(payload, selfHosted, "upload")).toBe(false);
    expect(await verifyAltcha(payload, saasA, "upload")).toBe(false);
    expect(store.rows.size).toBe(0);
  }, 60_000);
});

describe("ALTCHA — purge des rejeux expirés", () => {
  it("supprime les lignes expirées depuis plus d'une minute, garde les autres", async () => {
    const now = new Date("2026-12-07T12:00:00Z");
    store.rows.set("expirée-depuis-2-min", new Date(now.getTime() - 120_000));
    store.rows.set("expirée-depuis-30-s", new Date(now.getTime() - 30_000));
    store.rows.set("à-venir", new Date(now.getTime() + 60_000));
    const db = { altchaReplay: { deleteMany: vi.fn(store.altchaReplay.deleteMany) } };
    expect(await purgeExpiredAltchaReplays(db as unknown as AltchaReplayDb, now)).toBe(1);
    expect(db.altchaReplay.deleteMany).toHaveBeenCalledWith({
      where: { expiresAt: { lt: new Date(now.getTime() - 60_000) } },
    });
    expect([...store.rows.keys()]).toEqual(["expirée-depuis-30-s", "à-venir"]);
  });

  it("le cron purge par la couche à tenant, acteur system", async () => {
    const now = new Date();
    store.rows.set("expirée", new Date(now.getTime() - 120_000));
    store.rows.set("récente", new Date(now.getTime() + 600_000));
    expect(await purgeExpiredAltchaReplaysAll(now)).toBe(1);
    expect(store.contexts).toEqual([{ workspaceId: DEFAULT_WORKSPACE_ID, mode: "self-hosted", actor: "system" }]);
    expect([...store.rows.keys()]).toEqual(["récente"]);
  });
});
