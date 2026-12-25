import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getMode } from "../mode";
import type { TenantContext } from "../tenant/types";
import { verifySignatureHeader } from "./signature";
import { buildDescribeRequest, buildTwentyPayload, createTwentyConnector, describeFields, TWENTY_TARGET, twentyConfig } from "./twenty";
import type { ConnectorDeliveryInput } from "./types";

// Isolation de l'environnement du shell : la suite doit passer même avec NODE_ENV=production (ou
// un WEBHOOK_ALLOWED_HOSTS) exporté dans le shell qui lance npm test. Les livraisons simulées visent
// des hôtes de test approuvés par la liste ci-dessous ; les tests de comportement « production »
// posent eux-mêmes leurs valeurs avec vi.stubEnv.
const SHELL_ENV: Record<string, string | undefined> = {};
const TEST_ENV: Record<string, string> = { NODE_ENV: "test", WEBHOOK_ALLOWED_HOSTS: "api.brevo.com,crm.zztest.example" };
beforeEach(() => {
  for (const key of Object.keys(TEST_ENV)) SHELL_ENV[key] = process.env[key];
  Object.assign(process.env, TEST_ENV);
});
afterEach(() => {
  for (const [key, value] of Object.entries(SHELL_ENV)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

// Livraisons simulées : l'outbox est testée sans PostgreSQL ni Twenty (fetch remplacé). La couche
// `tenantDb(ctx, fn)` est remplacée par un client injecté ; l'isolation RLS est prouvée sur base réelle.
type Row = Record<string, unknown> & { id: string; status: string; attempts: number };
const rows = new Map<string, Row>();

const delivery = vi.hoisted(() => ({
  count: vi.fn(),
  findFirstOrThrow: vi.fn(),
  update: vi.fn(),
  updateMany: vi.fn(),
  findMany: vi.fn(),
  createMany: vi.fn(),
  groupBy: vi.fn(),
  findFirst: vi.fn(),
}));

// Reprise ciblée : lit le mapping courant du formulaire pour l'instantané de la nouvelle livraison.
const submission = vi.hoisted(() => ({
  findFirstOrThrow: vi.fn(),
}));

vi.mock("../tenant/db", () => ({
  tenantDb: vi.fn(async (_ctx: unknown, fn: (db: { delivery: typeof delivery; submission: typeof submission }) => unknown) =>
    fn({ delivery, submission })),
}));
vi.mock("../tenant/context", () => ({
  listActiveWorkspaceIds: vi.fn(async () => ["ws-default"]),
}));
vi.mock("../mode", () => ({
  getMode: vi.fn(() => "self-hosted"),
}));

const { buildRequest, deliver, runDueDeliveries } = await import("../outbox");
const { describeTwentyCatalog, parseReplayBody, replayTwentySubmissions, requeueFailedTwentyDeliveries, requeueFailedTwentyDeliveriesAll, testTwentyConnection, twentyDiagnosticsAll, TwentyUnavailableError } =
  await import("./diagnostics");

const ctx: TenantContext = { workspaceId: "ws-default", mode: "self-hosted", actor: { type: "system" } };

const SECRET = "zztest-secret-twenty-courant-0123456789";
const PREVIOUS = "zztest-secret-twenty-precedent-01234567";
const ENV = {
  TWENTY_WEBHOOK_URL: "https://crm.zztest.example/s/trameforms/submissions",
  TWENTY_WEBHOOK_SECRET: SECRET,
  FORMS_PUBLIC_URL: "https://formulaires.zztest.example",
  WEBHOOK_ALLOWED_HOSTS: "crm.zztest.example",
};

const schema = {
  display: "form",
  components: [
    { key: "prenom", type: "textfield", input: true, label: "Prénom" },
    { key: "email", type: "email", input: true, label: "E-mail" },
    { key: "colonnes", type: "columns", input: false, columns: [{ components: [{ key: "societe", type: "textfield", input: true, label: "Société" }] }] },
    { key: "submit", type: "button", input: true, label: "Envoyer" },
  ],
};

const input: ConnectorDeliveryInput = {
  deliveryId: "dlv-zztest-1",
  submission: {
    id: "sub-zztest-1",
    idempotencyKey: "idem-zztest-1",
    createdAt: new Date("2026-12-02T22:00:00.000Z"),
    data: { prenom: "ZZTEST Camille", email: "zztest.camille@example.org", societe: "ZZTEST SARL" },
  },
  form: { id: "form-zztest", slug: "contact-zztest", title: "Contact ZZTEST" },
  formVersion: { version: 3, schema },
  crmMapping: { version: 1, person: { matchBy: "emails.primaryEmail", fields: { "emails.primaryEmail": { from: "email" } } } },
  crmMappingRevision: 4,
};

// Comportements de la base simulée, posés au début de chaque test de la section outbox/reprise.
function installDeliveryMock() {
  delivery.findFirstOrThrow.mockImplementation(async ({ where }: { where: { id: string } }) => {
    const row = rows.get(where.id);
    if (!row) throw new Error("introuvable");
    return structuredClone(row);
  });
  delivery.update.mockImplementation(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
    const row = rows.get(where.id)!;
    Object.assign(row, data);
    return row;
  });
  delivery.updateMany.mockImplementation(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
    if (typeof where.id === "string") {
      const row = rows.get(where.id);
      const nextAttemptAt = (row?.nextAttemptAt as Date | undefined)?.getTime();
      const lte = (where.nextAttemptAt as { lte?: Date } | undefined)?.lte?.getTime();
      const due = nextAttemptAt !== undefined && lte !== undefined && nextAttemptAt <= lte;
      if (!row || row.status !== where.status || !due) return { count: 0 };
      Object.assign(row, data);
      return { count: 1 };
    }
    const matching = [...rows.values()].filter((row) => row.targetUrl === where.targetUrl && row.status === where.status);
    for (const row of matching) Object.assign(row, data);
    return { count: matching.length };
  });
  delivery.findMany.mockImplementation(async ({ where }: { where: { targetUrl: string; submissionId: { in: string[] } } }) =>
    [...rows.values()]
      .filter((row) => row.targetUrl === where.targetUrl && where.submissionId.in.includes(String(row.submissionId)))
      .map((row) => ({ submissionId: row.submissionId, status: row.status })),
  );
  delivery.createMany.mockImplementation(async ({ data }: { data: { submissionId: string; targetUrl: string }[] }) => {
    for (const item of data) {
      const id = `dlv-zztest-${rows.size + 1}`;
      rows.set(id, { id, ...item, status: "PENDING", attempts: 0 });
    }
    return { count: data.length };
  });
}

describe("configuration du connecteur Twenty", () => {
  it("désactivé sans adresse, incomplet sans secret courant", () => {
    expect(createTwentyConnector({}).isEnabled()).toBe(false);
    const sansSecret = createTwentyConnector({ TWENTY_WEBHOOK_URL: ENV.TWENTY_WEBHOOK_URL, TWENTY_WEBHOOK_SECRET_PREVIOUS: PREVIOUS });
    expect(sansSecret.isEnabled()).toBe(true);
    expect(sansSecret.isConfigured()).toBe(false);
    expect(createTwentyConnector(ENV).isConfigured()).toBe(true);
  });

  it("exige https hors localhost", () => {
    expect(twentyConfig({ TWENTY_WEBHOOK_URL: "http://crm.zztest.example/x" }).urlError).toMatch(/https/);
    expect(twentyConfig({ TWENTY_WEBHOOK_URL: "http://localhost:3000/s/x" }).urlError).toBeNull();
    expect(twentyConfig({ TWENTY_WEBHOOK_URL: "pas une url" }).urlError).toMatch(/valide/);
  });

  it("teste l'adresse autorisée sans secret dans la requête et accepte tout code HTTP", async () => {
    const fetcher = vi.fn(async () => new Response(null, { status: 405 }));
    const result = await testTwentyConnection(ENV, fetcher as typeof fetch);
    expect(result).toMatchObject({ ok: true, status: 405 });
    expect(fetcher).toHaveBeenCalledWith(
      new URL(ENV.TWENTY_WEBHOOK_URL),
      expect.objectContaining({ method: "HEAD", redirect: "manual", cache: "no-store" }),
    );
    expect(JSON.stringify(fetcher.mock.calls)).not.toContain(SECRET);
  });

  it("refuse le test si la destination n'est pas autorisée", async () => {
    const fetcher = vi.fn();
    const result = await testTwentyConnection({ ...ENV, WEBHOOK_ALLOWED_HOSTS: "n8n.zztest.example", NODE_ENV: "production" }, fetcher as typeof fetch);
    expect(result).toMatchObject({ ok: false, reason: "destination" });
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("requête signée crm.describe (M5)", () => {
  it("construit une requête signée vers l'app, événement crm.describe, sans secret en clair", () => {
    const request = buildDescribeRequest(ENV);
    expect(JSON.parse(request.body)).toEqual({ schema: "trameforms.submission.v1", event: "crm.describe" });
    expect(request.headers["X-Trameforms-Event"]).toBe("crm.describe");
    expect(verifySignatureHeader({ header: request.headers["X-Trameforms-Signature"], rawBody: request.body, secrets: [SECRET] }).ok).toBe(true);
    expect(JSON.stringify(request)).not.toContain(SECRET);
  });

  it("charge le catalogue autorisé ; une app trop ancienne (422) donne le message de mise à jour", async () => {
    const okBody = JSON.stringify({
      ok: true,
      appVersion: "2.54.0",
      capabilities: ["crm-mapping-in-payload", "describe"],
      catalog: {
        person: [{ path: "name.firstName", label: "Prénom", type: "text" }],
        company: [{ path: "name", label: "Nom de l'Entreprise", type: "text" }],
      },
    });
    const fetcher = vi.fn(async () => new Response(okBody, { status: 200 }));
    const result = await describeTwentyCatalog(ENV, fetcher as typeof fetch);
    expect(result).toMatchObject({ ok: true, appVersion: "2.54.0" });
    if (result.ok) {
      expect(result.catalog.person).toEqual([{ path: "name.firstName", label: "Prénom", type: "text" }]);
      expect(result.catalog.company).toEqual([{ path: "name", label: "Nom de l'Entreprise", type: "text" }]);
    }

    const stale = vi.fn(async () => new Response(JSON.stringify({ ok: false, error: "unsupported_event" }), { status: 422 }));
    const oldResult = await describeTwentyCatalog(ENV, stale as typeof fetch);
    expect(oldResult).toMatchObject({ ok: false, reason: "update_required" });
    expect("message" in oldResult && oldResult.message).toMatch(/à jour/);
  });

  it("secret erroné (401) et réponse non-2xx donnent un refus lisible", async () => {
    const unauthorized = vi.fn(async () => new Response(null, { status: 401 }));
    expect(await describeTwentyCatalog(ENV, unauthorized as typeof fetch)).toMatchObject({ ok: false, reason: "refused" });
    const gone = vi.fn(async () => new Response(null, { status: 500 }));
    expect(await describeTwentyCatalog(ENV, gone as typeof fetch)).toMatchObject({ ok: false, reason: "refused" });
  });

  it("échec fermé en saas : le catalogue n'est jamais décrit", async () => {
    vi.mocked(getMode).mockReturnValue("saas");
    const fetcher = vi.fn();
    expect(await describeTwentyCatalog(ENV, fetcher as typeof fetch)).toMatchObject({ ok: false, reason: "disabled" });
    expect(fetcher).not.toHaveBeenCalled();
    vi.mocked(getMode).mockReturnValue("self-hosted");
  });
});

describe("payload trameforms.submission.v1", () => {
  it("décrit la soumission, la version et les libellés des champs saisis", () => {
    const payload = buildTwentyPayload(input, ENV);
    expect(payload).toMatchObject({
      schema: "trameforms.submission.v1",
      event: "submission.created",
      deliveryId: "dlv-zztest-1",
      idempotencyKey: "idem-zztest-1",
      occurredAt: "2026-12-02T22:00:00.000Z",
      source: { instance: "https://formulaires.zztest.example" },
      form: { id: "form-zztest", slug: "contact-zztest", title: "Contact ZZTEST", version: 3 },
      submission: { id: "sub-zztest-1", data: input.submission.data },
      crm: { mapping: input.crmMapping, revision: 4, source: "trameforms" },
    });
    expect(describeFields(schema)).toEqual([
      { key: "prenom", label: "Prénom", type: "textfield" },
      { key: "email", label: "E-mail", type: "email" },
      { key: "societe", label: "Société", type: "textfield" },
    ]);
  });

  it("corps identique à chaque tentative, signature horodatée vérifiable sur le corps brut", () => {
    const connector = createTwentyConnector(ENV);
    const first = connector.buildRequest(input, new Date("2026-12-02T22:00:00Z"));
    const retry = connector.buildRequest(input, new Date("2026-12-02T23:00:00Z"));
    expect(retry.body).toBe(first.body);
    expect(retry.headers["X-Trameforms-Signature"]).not.toBe(first.headers["X-Trameforms-Signature"]);
    expect(first.headers["Idempotency-Key"]).toBe("idem-zztest-1");
    expect(first.headers["X-Trameforms-Delivery"]).toBe("dlv-zztest-1");
    const verified = verifySignatureHeader({
      header: first.headers["X-Trameforms-Signature"],
      rawBody: first.body,
      secrets: [SECRET],
      now: new Date("2026-12-02T22:01:00Z"),
    });
    expect(verified.ok).toBe(true);
    // Aucun secret en clair dans la requête.
    expect(JSON.stringify(first)).not.toContain(SECRET);
  });

  it("pendant une rotation, signe avec les deux secrets", () => {
    const request = createTwentyConnector({ ...ENV, TWENTY_WEBHOOK_SECRET_PREVIOUS: PREVIOUS }).buildRequest(input);
    for (const secret of [SECRET, PREVIOUS]) {
      expect(verifySignatureHeader({ header: request.headers["X-Trameforms-Signature"], rawBody: request.body, secrets: [secret] }).ok).toBe(true);
    }
  });
});

describe("outbox → connecteur Twenty", () => {
  const fetchMock = vi.fn();
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const fn of Object.values(delivery)) fn.mockReset();
    installDeliveryMock();
    rows.clear();
    rows.set("dlv-zztest-1", {
      id: "dlv-zztest-1",
      targetUrl: TWENTY_TARGET,
      status: "PENDING",
      attempts: 0,
      nextAttemptAt: new Date(0),
      submission: {
        ...input.submission,
        form: { ...input.form, payloadFormat: "NATIVE", legacyFormId: null },
        formVersion: { version: 3, schema },
      },
    });
    for (const key of Object.keys(ENV)) saved[key] = process.env[key];
    Object.assign(process.env, ENV);
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    delete process.env.TWENTY_WEBHOOK_SECRET_PREVIOUS;
  });

  it("livre une fois ; une livraison répétée n'est pas renvoyée", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    expect(await deliver(ctx, "dlv-zztest-1")).toBe("DELIVERED");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe(ENV.TWENTY_WEBHOOK_URL);
    expect(verifySignatureHeader({ header: init.headers["X-Trameforms-Signature"], rawBody: init.body, secrets: [SECRET] }).ok).toBe(true);

    expect(await deliver(ctx, "dlv-zztest-1")).toBe("DELIVERED");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(rows.get("dlv-zztest-1")).toMatchObject({ status: "DELIVERED", attempts: 1, responseCode: 200, lastError: null });
  });

  it("échec HTTP : reprise programmée, corps de réponse non conservé", async () => {
    fetchMock.mockResolvedValue(new Response("détail ZZTEST confidentiel", { status: 503 }));
    expect(await deliver(ctx, "dlv-zztest-1")).toBe("PENDING");
    const row = rows.get("dlv-zztest-1")!;
    expect(row).toMatchObject({ status: "PENDING", attempts: 1, responseCode: 503, lastError: "HTTP 503" });
    expect((row.nextAttemptAt as Date).getTime()).toBeGreaterThan(Date.now());
  });

  it("configuration incomplète : échec diagnostiqué sans fuite de secret, rien n'est envoyé", async () => {
    delete process.env.TWENTY_WEBHOOK_SECRET;
    process.env.TWENTY_WEBHOOK_SECRET_PREVIOUS = PREVIOUS;
    expect(await deliver(ctx, "dlv-zztest-1")).toBe("PENDING");
    expect(fetchMock).not.toHaveBeenCalled();
    const row = rows.get("dlv-zztest-1")!;
    expect(row.lastError).toBe("Connecteur Twenty : TWENTY_WEBHOOK_SECRET absent");
    expect(String(row.lastError)).not.toContain(PREVIOUS);
  });

  it("abandonne après le nombre maximal de tentatives", async () => {
    rows.get("dlv-zztest-1")!.attempts = 7;
    fetchMock.mockRejectedValue(new Error("connexion refusée"));
    expect(await deliver(ctx, "dlv-zztest-1")).toBe("FAILED");
    expect(rows.get("dlv-zztest-1")).toMatchObject({ status: "FAILED", attempts: 8, lastError: "connexion refusée" });
  });

  it("refus Twenty (mapping invalide, 422) : non acquittée, rejouée, puis remise en file une fois FAILED", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: false, error: "invalid_mapping" }), { status: 422 }));
    expect(await deliver(ctx, "dlv-zztest-1")).toBe("PENDING");
    rows.get("dlv-zztest-1")!.attempts = 7;
    // Le délai de rejeu est écoulé : la livraison est de nouveau échue et peut être reprise.
    rows.get("dlv-zztest-1")!.nextAttemptAt = new Date(0);
    expect(await deliver(ctx, "dlv-zztest-1")).toBe("FAILED");
    expect(rows.get("dlv-zztest-1")).toMatchObject({ status: "FAILED", responseCode: 422, lastError: "HTTP 422" });

    // Mapping corrigé dans Twenty : la reprise relance un cycle complet et la livraison passe.
    expect(await requeueFailedTwentyDeliveries({ delivery } as never)).toBe(1);
    expect(rows.get("dlv-zztest-1")).toMatchObject({ status: "PENDING", attempts: 0 });
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: true, status: "SYNCED" }), { status: 200 }));
    expect(await deliver(ctx, "dlv-zztest-1")).toBe("DELIVERED");
  });

  it("destination Twenty hors WEBHOOK_ALLOWED_HOSTS en production : rien n'est envoyé", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("WEBHOOK_ALLOWED_HOSTS", "n8n.zztest.example");
    try {
      expect(await deliver(ctx, "dlv-zztest-1")).toBe("PENDING");
      expect(fetchMock).not.toHaveBeenCalled();
      expect(String(rows.get("dlv-zztest-1")!.lastError)).toMatch(/crm\.zztest\.example/);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("reprise ciblée d'une soumission (POST /api/connectors/twenty { submissionIds })", () => {
  beforeEach(() => {
    for (const fn of Object.values(delivery)) fn.mockReset();
    for (const fn of Object.values(submission)) fn.mockReset();
    installDeliveryMock();
    // Mapping courant du formulaire : la reprise en prend un instantané, contrairement à la
    // livraison d'origine qui conserve le mapping au moment de sa création.
    submission.findFirstOrThrow.mockImplementation(async ({ where }: { where: { id: string } }) => ({
      id: where.id,
      form: { crmMapping: { version: 1, person: { matchBy: "emails.primaryEmail", fields: { "emails.primaryEmail": { from: "email" } } } }, crmMappingRevision: 7 },
    }));
    rows.clear();
    rows.set("dlv-zztest-1", { id: "dlv-zztest-1", submissionId: "sub-zztest-1", targetUrl: TWENTY_TARGET, status: "DELIVERED", attempts: 1 });
    rows.set("dlv-zztest-2", { id: "dlv-zztest-2", submissionId: "sub-zztest-2", targetUrl: TWENTY_TARGET, status: "PENDING", attempts: 2 });
    rows.set("dlv-zztest-3", { id: "dlv-zztest-3", submissionId: "sub-zztest-3", targetUrl: "https://n8n.zztest.example/webhook", status: "DELIVERED", attempts: 1 });
  });

  it("crée une nouvelle livraison (autre deliveryId) pour une soumission déjà livrée", async () => {
    const result = await replayTwentySubmissions(["sub-zztest-1", "sub-zztest-1"]);
    expect(result).toEqual({ replayed: ["sub-zztest-1"], skipped: [] });
    const created = [...rows.values()].filter((row) => row.submissionId === "sub-zztest-1" && row.status === "PENDING");
    expect(created).toHaveLength(1);
    expect(created[0].id).not.toBe("dlv-zztest-1");
    expect(created[0].targetUrl).toBe(TWENTY_TARGET);
    // La reprise prend le mapping courant du formulaire (instantané dans la nouvelle livraison).
    expect(created[0].crmMapping).toEqual({ version: 1, person: { matchBy: "emails.primaryEmail", fields: { "emails.primaryEmail": { from: "email" } } } });
    expect(created[0].crmMappingRevision).toBe(7);
    // Une seconde demande pendant que la reprise attend ne crée pas de doublon.
    expect(await replayTwentySubmissions(["sub-zztest-1"])).toEqual({ replayed: [], skipped: [{ submissionId: "sub-zztest-1", reason: "pending" }] });
  });

  it("ignore les soumissions inconnues du connecteur ou déjà en attente", async () => {
    expect(await replayTwentySubmissions(["sub-zztest-2", "sub-zztest-3", "sub-inconnue"])).toEqual({
      replayed: [],
      skipped: [
        { submissionId: "sub-zztest-2", reason: "pending" },
        { submissionId: "sub-zztest-3", reason: "unknown" },
        { submissionId: "sub-inconnue", reason: "unknown" },
      ],
    });
    expect(rows.size).toBe(3);
  });

  it("valide le corps de la requête", () => {
    expect(parseReplayBody(null)).toEqual({ ok: true, submissionIds: null });
    expect(parseReplayBody({})).toEqual({ ok: true, submissionIds: null });
    expect(parseReplayBody({ submissionIds: ["a"] })).toEqual({ ok: true, submissionIds: ["a"] });
    expect(parseReplayBody({ submissionIds: [] }).ok).toBe(false);
    expect(parseReplayBody({ submissionIds: [1] }).ok).toBe(false);
    expect(parseReplayBody({ submissionIds: Array.from({ length: 101 }, (_, i) => `s${i}`) }).ok).toBe(false);
    expect(parseReplayBody([]).ok).toBe(false);
  });
});

describe("fermeture Twenty en saas (échec fermé)", () => {
  afterEach(() => {
    vi.mocked(getMode).mockReturnValue("self-hosted");
  });

  it("refuse le diagnostic, la requeue et la reprise en mode saas", async () => {
    vi.mocked(getMode).mockReturnValue("saas");
    await expect(twentyDiagnosticsAll()).rejects.toBeInstanceOf(TwentyUnavailableError);
    await expect(requeueFailedTwentyDeliveriesAll()).rejects.toBeInstanceOf(TwentyUnavailableError);
    await expect(replayTwentySubmissions(["sub-zztest-1"])).rejects.toBeInstanceOf(TwentyUnavailableError);
  });

  it("remet en file sur tous les espaces en self-hosted (inchangé)", async () => {
    for (const fn of Object.values(delivery)) fn.mockReset();
    installDeliveryMock();
    rows.clear();
    rows.set("dlv-zztest-1", { id: "dlv-zztest-1", targetUrl: TWENTY_TARGET, status: "FAILED", attempts: 8 });
    expect(await requeueFailedTwentyDeliveriesAll()).toBe(1);
    expect(rows.get("dlv-zztest-1")).toMatchObject({ status: "PENDING", attempts: 0 });
  });
});

describe("outbox : fermeture Twenty en saas (échec fermé, aucune construction ni envoi)", () => {
  const fetchMock = vi.fn();
  const saved: Record<string, string | undefined> = {};

  // Livraison Twenty complète (existante ou remise en file par l'admin), au format attendu par
  // buildRequest : la fermeture en saas doit s'appliquer à CE chemin d'exécution, pas seulement à
  // la création de nouvelles livraisons.
  const twentyDelivery = () => rows.get("dlv-zztest-1") as unknown as Parameters<typeof buildRequest>[0];

  beforeEach(() => {
    for (const fn of Object.values(delivery)) fn.mockReset();
    installDeliveryMock();
    rows.clear();
    rows.set("dlv-zztest-1", {
      id: "dlv-zztest-1",
      targetUrl: TWENTY_TARGET,
      status: "PENDING",
      attempts: 0,
      nextAttemptAt: new Date(0),
      submission: {
        ...input.submission,
        form: { ...input.form, payloadFormat: "NATIVE", legacyFormId: null },
        formVersion: { version: 3, schema },
      },
    });
    for (const key of Object.keys(ENV)) saved[key] = process.env[key];
    Object.assign(process.env, ENV);
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    vi.mocked(getMode).mockReturnValue("saas");
  });

  afterEach(() => {
    vi.mocked(getMode).mockReturnValue("self-hosted");
    vi.unstubAllGlobals();
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it("buildRequest échoue fermé en saas : aucune requête n'est construite", () => {
    expect(() => buildRequest(twentyDelivery())).toThrow(TwentyUnavailableError);
  });

  it("deliver en saas n'envoie rien et consigne l'échec explicite", async () => {
    expect(await deliver(ctx, "dlv-zztest-1")).toBe("PENDING");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(rows.get("dlv-zztest-1")!.lastError).toBe("Connecteur Twenty indisponible en mode saas");
  });

  it("runDueDeliveries en saas ne livre aucune livraison Twenty (aucun fetch)", async () => {
    delivery.findMany.mockResolvedValue([{ id: "dlv-zztest-1" }]);
    expect(await runDueDeliveries()).toEqual([{ id: "dlv-zztest-1", status: "PENDING" }]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("self-hosted inchangé : la requête est construite puis envoyée", async () => {
    vi.mocked(getMode).mockReturnValue("self-hosted");
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    expect(buildRequest(twentyDelivery())?.via).toBe("connector");
    expect(await deliver(ctx, "dlv-zztest-1")).toBe("DELIVERED");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
