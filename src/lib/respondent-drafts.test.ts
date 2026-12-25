import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./tenant/context", () => ({ listActiveWorkspaceIds: vi.fn(async () => []) }));
vi.mock("./tenant/db", () => ({ tenantDb: vi.fn() }));

const {
  createDraft,
  DraftExpiredError,
  findValidDraft,
  isTokenSignatureValid,
  issueDraftToken,
  purgeExpiredDrafts,
  purgeExpiredDraftsAll,
  RESPONDENT_DRAFT_TTL_MS,
  tokenHash,
} = await import("./respondent-drafts");
const { tenantDb } = await import("./tenant/db");
const { listActiveWorkspaceIds } = await import("./tenant/context");

beforeEach(() => {
  vi.stubEnv("RESPONDENT_DRAFT_SECRET", "secret-de-test");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

// Faux client Prisma en mémoire pour FormDraft : reproduit les filtres utilisés par la lib.
type Row = { id: string; formId: string; workspaceId: string; tokenHash: string; data: unknown; expiresAt: Date };
function fakeDraftDb(rows: Row[]) {
  return {
    formDraft: {
      create: vi.fn(async ({ data }: { data: Omit<Row, "id"> }) => {
        const row = { ...data, id: `draft-${rows.length + 1}` };
        rows.push(row);
        return row;
      }),
      findFirst: vi.fn(async ({ where }: { where: Partial<Pick<Row, "tokenHash" | "formId">> }) =>
        rows.find((row) => (where.tokenHash === undefined || row.tokenHash === where.tokenHash) && (where.formId === undefined || row.formId === where.formId)) ?? null,
      ),
      delete: vi.fn(async ({ where }: { where: { id: string } }) => {
        const index = rows.findIndex((row) => row.id === where.id);
        if (index < 0) throw new Error("introuvable");
        return rows.splice(index, 1)[0];
      }),
      deleteMany: vi.fn(async ({ where }: { where: { expiresAt: { lte: Date } } }) => {
        const kept = rows.filter((row) => row.expiresAt > where.expiresAt.lte);
        const count = rows.length - kept.length;
        rows.splice(0, rows.length, ...kept);
        return { count };
      }),
    },
  } as never;
}

describe("jeton signé", () => {
  it("émet un jeton signé vérifiable, avec expiration embarquée = TTL", () => {
    const now = Date.now();
    const { token, expiresAt } = issueDraftToken(now);
    expect(token.split(".")).toHaveLength(4);
    expect(expiresAt.getTime()).toBe(now + RESPONDENT_DRAFT_TTL_MS);
    expect(isTokenSignatureValid(token, now)).toBe(true);
    expect(isTokenSignatureValid(token, now + RESPONDENT_DRAFT_TTL_MS + 1)).toBe(false); // TTL expiré refusé
  });

  it("refuse un jeton modifié, mal signé, d'une autre version ou illisible", () => {
    const { token } = issueDraftToken();
    const parts = token.split(".");
    const tampered = `${parts[0]}.${parts[1]}.${parts[2]}.${"0".repeat(64)}`;
    expect(isTokenSignatureValid(tampered)).toBe(false);
    expect(isTokenSignatureValid(`${parts[0]}.${Buffer.from("autre").toString("base64url")}.${parts[2]}.${parts[3]}`)).toBe(false);
    expect(isTokenSignatureValid(`v9.${parts[1]}.${parts[2]}.${parts[3]}`)).toBe(false);
    expect(isTokenSignatureValid("")).toBe(false);
    expect(isTokenSignatureValid("a.b.c")).toBe(false);
    expect(isTokenSignatureValid("d1.a.b.c.d")).toBe(false);
  });

  it("deux jetons émis ne sont jamais identiques et l'empreinte est un SHA-256 hex", () => {
    const a = issueDraftToken();
    const b = issueDraftToken();
    expect(a.token).not.toBe(b.token);
    expect(tokenHash(a.token)).toMatch(/^[0-9a-f]{64}$/);
    expect(tokenHash(a.token)).not.toBe(a.token); // le jeton en clair n'est pas stocké
  });
});

describe("createDraft / findValidDraft", () => {
  it("enregistre puis relit un brouillon valide pour le bon formulaire", async () => {
    const rows: Row[] = [];
    const db = fakeDraftDb(rows);
    const now = new Date("2027-01-10T12:00:00Z");
    const { token, expiresAt } = await createDraft(db, { formId: "form-A", workspaceId: "w1", data: { nom: "Inès" } }, now);
    expect(expiresAt.getTime()).toBe(now.getTime() + RESPONDENT_DRAFT_TTL_MS);
    expect(rows).toHaveLength(1);
    expect(rows[0].tokenHash).toBe(tokenHash(token));

    const found = await findValidDraft(db, { formId: "form-A", token }, now);
    expect(found).not.toBeNull();
    expect(found!.data).toEqual({ nom: "Inès" });
  });

  it("aucune fuite inter-formulaires : le jeton d'un formulaire ne répond pas pour un autre", async () => {
    const rows: Row[] = [];
    const db = fakeDraftDb(rows);
    const { token } = await createDraft(db, { formId: "form-A", workspaceId: "w1", data: { nom: "Inès" } });
    expect(await findValidDraft(db, { formId: "form-B", token })).toBeNull();
  });

  it("jeton mal signé ou expiré (signature) : aucun accès, même si une ligne existe", async () => {
    const rows: Row[] = [];
    const db = fakeDraftDb(rows);
    const { token } = await createDraft(db, { formId: "form-A", workspaceId: "w1", data: { nom: "Inès" } });
    const parts = token.split(".");
    const falsifie = `${parts[0]}.${parts[1]}.${parts[2]}.${"f".repeat(64)}`;
    expect(await findValidDraft(db, { formId: "form-A", token: falsifie })).toBeNull();
    const futur = new Date(Date.now() + RESPONDENT_DRAFT_TTL_MS + 60_000);
    expect(await findValidDraft(db, { formId: "form-A", token }, futur)).toBeNull();
  });

  it("brouillon expiré en base (TTL dépassé) : refusé, ligne supprimée", async () => {
    const rows: Row[] = [];
    const db = fakeDraftDb(rows);
    const { token } = issueDraftToken(); // signature encore valable
    rows.push({
      id: "draft-1",
      formId: "form-A",
      workspaceId: "w1",
      tokenHash: tokenHash(token),
      data: { nom: "Inès" },
      expiresAt: new Date(Date.now() - 1_000), // expiré en base
    });
    await expect(findValidDraft(db, { formId: "form-A", token })).rejects.toBeInstanceOf(DraftExpiredError);
    expect(rows).toHaveLength(0); // la ligne expirée est supprimée à la lecture
  });
});

describe("purge du cron", () => {
  it("purgeExpiredDrafts ne supprime que les lignes expirées", async () => {
    const now = new Date("2027-01-10T12:00:00Z");
    const rows: Row[] = [
      { id: "1", formId: "f", workspaceId: "w1", tokenHash: "a", data: {}, expiresAt: new Date(now.getTime() - 1) },
      { id: "2", formId: "f", workspaceId: "w1", tokenHash: "b", data: {}, expiresAt: now },
      { id: "3", formId: "f", workspaceId: "w1", tokenHash: "c", data: {}, expiresAt: new Date(now.getTime() + 60_000) },
    ];
    const db = fakeDraftDb(rows);
    expect(await purgeExpiredDrafts(db as never, now)).toBe(2);
    expect(rows.map((row) => row.id)).toEqual(["3"]);
  });

  it("purgeExpiredDraftsAll balaie tous les espaces actifs via tenantDb", async () => {
    const now = new Date("2027-01-10T12:00:00Z");
    vi.mocked(listActiveWorkspaceIds).mockResolvedValue(["w1", "w2"]);
    const perWorkspace: Record<string, Row[]> = {
      w1: [{ id: "1", formId: "f", workspaceId: "w1", tokenHash: "a", data: {}, expiresAt: new Date(now.getTime() - 1) }],
      w2: [
        { id: "2", formId: "f", workspaceId: "w2", tokenHash: "b", data: {}, expiresAt: new Date(now.getTime() - 1) },
        { id: "3", formId: "f", workspaceId: "w2", tokenHash: "c", data: {}, expiresAt: new Date(now.getTime() + 1) },
      ],
    };
    vi.mocked(tenantDb).mockImplementation(
      (async (ctx: { workspaceId: string }, fn: (db: unknown) => Promise<number>) =>
        fn(fakeDraftDb(perWorkspace[ctx.workspaceId]))) as never,
    );
    expect(await purgeExpiredDraftsAll(now)).toBe(2);
    expect(perWorkspace.w1).toHaveLength(0);
    expect(perWorkspace.w2.map((row) => row.id)).toEqual(["3"]);
  });
});
