import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getMode } from "../mode";
import type { TenantContext } from "../tenant/types";
import { TWENTY_TARGET } from "./twenty";
import { BREVO_TARGET, brevoConfig, createBrevoConnector } from "./brevo";
import type { ConnectorDeliveryInput } from "./types";

// Livraisons simulées pour les tests outbox/outbound.
type Row = Record<string, unknown> & { id: string; status: string; attempts: number };
const rows = new Map<string, Row>();

const delivery = vi.hoisted(() => ({
  findFirstOrThrow: vi.fn(),
  update: vi.fn(),
  updateMany: vi.fn(),
  findMany: vi.fn(),
  createMany: vi.fn(),
  groupBy: vi.fn(),
  findFirst: vi.fn(),
}));

vi.mock("../tenant/db", () => ({
  tenantDb: vi.fn(async (_ctx: unknown, fn: (db: { delivery: typeof delivery }) => unknown) => fn({ delivery })),
}));

vi.mock("../tenant/context", () => ({
  listActiveWorkspaceIds: vi.fn(async () => ["ws-default"]),
}));

vi.mock("../mode", () => ({
  getMode: vi.fn(() => "self-hosted"),
}));

const { buildRequest, deliver } = await import("../outbox");
const {
  brevoConfigReport,
  brevoDiagnostics,
  brevoDiagnosticsAll,
  BrevoUnavailableError,
  requeueFailedBrevoDeliveries,
  requeueFailedBrevoDeliveriesAll,
} = await import("./diagnostics");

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

const ctx: TenantContext = { workspaceId: "ws-default", mode: "self-hosted", actor: { type: "system" } };

const ENV = {
  BREVO_API_KEY: "zztest-brevo-api-key-123456789",
  BREVO_ATTRIBUTS: '{"email":"q3_email","PRENOM":"q4_prenom","NOM":"q5_nom"}',
  BREVO_LIST_IDS: "2,5",
};

const schema = {
  display: "form",
  components: [
    { key: "q3_email", type: "email", input: true, label: "E-mail" },
    { key: "q4_prenom", type: "textfield", input: true, label: "Prénom" },
    { key: "q5_nom", type: "textfield", input: true, label: "Nom" },
    { key: "submit", type: "button", input: true, label: "Envoyer" },
  ],
};

const input: ConnectorDeliveryInput = {
  deliveryId: "dlv-brevo-zztest-1",
  submission: {
    id: "sub-brevo-zztest-1",
    idempotencyKey: "idem-brevo-zztest-1",
    createdAt: new Date("2026-12-02T22:00:00.000Z"),
    data: { q3_email: "zztest.camille@example.org", q4_prenom: "Camille", q5_nom: "ZZTEST" },
  },
  form: { id: "form-zztest", slug: "contact-zztest", title: "Contact ZZTEST" },
  formVersion: { version: 3, schema },
};

const inputNoEmail: ConnectorDeliveryInput = {
  ...input,
  deliveryId: "dlv-brevo-zztest-no-email",
  submission: {
    ...input.submission,
    id: "sub-brevo-zztest-no-email",
    idempotencyKey: "idem-brevo-zztest-no-email",
    data: { q4_prenom: "Camille", q5_nom: "ZZTEST" },
  },
};

// Comportements de la base simulée.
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
  delivery.createMany.mockImplementation(async ({ data }: { data: { submissionId: string; targetUrl: string; workspaceId: string }[] }) => {
    for (const item of data) {
      const id = `dlv-zztest-${rows.size + 1}`;
      rows.set(id, { id, ...item, status: "PENDING", attempts: 0 });
    }
    return { count: data.length };
  });
  delivery.groupBy.mockImplementation(async ({ where }: { where: { targetUrl: string } }) =>
    [...rows.values()]
      .filter((row) => row.targetUrl === where.targetUrl)
      .map((row) => ({ status: row.status, _count: { _all: 1 } })),
  );
  delivery.findFirst.mockImplementation(async ({ where }: { where: { targetUrl: string; status: string } }) => {
    const matching = [...rows.values()].filter((row) => row.targetUrl === where.targetUrl && row.status === where.status);
    return matching.length > 0 ? { createdAt: matching[0].createdAt } : null;
  });
}

// Helpers pour les tests de diagnostic.
function installDiagnosticMock() {
  delivery.groupBy.mockImplementation(async ({ where }: { where: { targetUrl: string } }) => {
    const matching = [...rows.values()].filter((row) => row.targetUrl === where.targetUrl);
    const byStatus = new Map<string, number>();
    for (const row of matching) {
      byStatus.set(row.status, (byStatus.get(row.status) ?? 0) + 1);
    }
    return [...byStatus.entries()].map(([status, count]) => ({ status, _count: { _all: count } }));
  });
  delivery.findMany.mockImplementation(async ({ where }: { where: { targetUrl: string; lastError: { not: null }; status: { not: string } } }) => {
    return [...rows.values()]
      .filter((row) => row.targetUrl === where.targetUrl && row.lastError !== null && row.status !== where.status.not)
      .sort((a, b) => (b.createdAt as Date).getTime() - (a.createdAt as Date).getTime())
      .slice(0, 10)
      .map((row) => ({
        id: row.id,
        submissionId: row.submissionId,
        status: row.status,
        attempts: row.attempts,
        responseCode: row.responseCode,
        lastError: row.lastError,
        nextAttemptAt: row.nextAttemptAt,
        createdAt: row.createdAt,
      }));
  });
  delivery.findFirst.mockImplementation(async ({ where }: { where: { targetUrl: string; status: string } }) => {
    const matching = [...rows.values()]
      .filter((row) => row.targetUrl === where.targetUrl && row.status === where.status)
      .sort((a, b) => (a.createdAt as Date).getTime() - (b.createdAt as Date).getTime());
    return matching.length > 0 ? { createdAt: matching[0].createdAt } : null;
  });
}


describe("configuration du connecteur Brevo", () => {
  it("désactivé sans clé ou sans mapping", () => {
    expect(createBrevoConnector({}).isEnabled()).toBe(false);
    expect(createBrevoConnector({ BREVO_API_KEY: "key" }).isEnabled()).toBe(false);
    expect(createBrevoConnector({ BREVO_ATTRIBUTS: '{"email":"x"}' }).isEnabled()).toBe(false);
    expect(createBrevoConnector({ BREVO_API_KEY: "key", BREVO_ATTRIBUTS: '{"email":"x"}' }).isEnabled()).toBe(true);
  });

  it("configuré si clé et mapping valides", () => {
    expect(createBrevoConnector({ BREVO_API_KEY: "key", BREVO_ATTRIBUTS: '{"email":"x"}' }).isConfigured()).toBe(true);
  });

  it("parse BREVO_LIST_IDS comme tableau d'entiers", () => {
    const config = brevoConfig({ BREVO_LIST_IDS: "2,5,7" });
    expect(config.listIds).toEqual([2, 5, 7]);
    expect(brevoConfig({ BREVO_LIST_IDS: "" }).listIds).toBeNull();
    expect(brevoConfig({ BREVO_LIST_IDS: "2,abc" }).listIds).toBeNull();
    expect(brevoConfig({ BREVO_LIST_IDS: "2.5" }).listIds).toBeNull();
    expect(brevoConfig({}).listIds).toBeNull();
  });

  it("parse BREVO_ATTRIBUTS comme objet JSON", () => {
    const config = brevoConfig({ BREVO_ATTRIBUTS: '{"email":"q3_email","PRENOM":"q4_prenom"}' });
    expect(config.attributesMapping).toEqual({ email: "q3_email", PRENOM: "q4_prenom" });
    expect(brevoConfig({ BREVO_ATTRIBUTS: "invalide" }).attributesMapping).toBeNull();
    expect(brevoConfig({ BREVO_ATTRIBUTS: "" }).attributesMapping).toBeNull();
    expect(brevoConfig({}).attributesMapping).toBeNull();
  });
});


describe("requête Brevo", () => {
  it("construit la requête avec les attributs mappés, les listes, et l'en-tête api-key", () => {
    const connector = createBrevoConnector(ENV);
    const request = connector.buildRequest(input);

    expect(request.url).toBe("https://api.brevo.com/v3/contacts");
    expect(request.headers["Content-Type"]).toBe("application/json; charset=utf-8");
    expect(request.headers["api-key"]).toBe(ENV.BREVO_API_KEY);
    expect(request.headers["Idempotency-Key"]).toBe(input.submission.idempotencyKey);

    const body = JSON.parse(request.body);
    expect(body).toEqual({
      attributes: { email: "zztest.camille@example.org", PRENOM: "Camille", NOM: "ZZTEST" },
      listIds: [2, 5],
      updateEnabled: true,
    });
  });

  it("corps identique à chaque tentative, idempotencyKey stable", () => {
    const connector = createBrevoConnector(ENV);
    const first = connector.buildRequest(input, new Date("2026-12-02T22:00:00Z"));
    const retry = connector.buildRequest(input, new Date("2026-12-02T23:00:00Z"));
    expect(retry.body).toBe(first.body);
    expect(retry.headers["Idempotency-Key"]).toBe(first.headers["Idempotency-Key"]);
  });

  it("aucune clé API dans le corps ou l'URL", () => {
    const connector = createBrevoConnector(ENV);
    const request = connector.buildRequest(input);
    // La clé est dans les headers (api-key), mais pas dans le corps ni l'URL.
    expect(request.body).not.toContain(ENV.BREVO_API_KEY);
    expect(request.url).not.toContain(ENV.BREVO_API_KEY);
    // La clé est dans les headers, ce qui est attendu pour Brevo.
    expect(request.headers["api-key"]).toBe(ENV.BREVO_API_KEY);
  });

  it("sans BREVO_LIST_IDS, listIds est un tableau vide", () => {
    const connector = createBrevoConnector({ BREVO_API_KEY: ENV.BREVO_API_KEY, BREVO_ATTRIBUTS: ENV.BREVO_ATTRIBUTS });
    const request = connector.buildRequest(input);
    const body = JSON.parse(request.body);
    expect(body.listIds).toEqual([]);
  });

  it("sans email mappé dans les réponses, la construction échoue", () => {
    const connector = createBrevoConnector(ENV);
    expect(() => connector.buildRequest(inputNoEmail)).toThrow(/aucune adresse email mappée/);
  });

  it("configuration incomplète : échec avec message explicite, sans fuite de secret", () => {
    const connector = createBrevoConnector({ BREVO_API_KEY: "", BREVO_ATTRIBUTS: ENV.BREVO_ATTRIBUTS });
    expect(() => connector.buildRequest(input)).toThrow("Connecteur Brevo : BREVO_API_KEY absente");

    const connector2 = createBrevoConnector({ BREVO_API_KEY: ENV.BREVO_API_KEY, BREVO_ATTRIBUTS: "" });
    expect(() => connector2.buildRequest(input)).toThrow("Connecteur Brevo : BREVO_ATTRIBUTS absent ou invalide");
  });
});


describe("diagnostic Brevo", () => {
  beforeEach(() => {
    for (const fn of Object.values(delivery)) fn.mockReset();
    rows.clear();
    installDiagnosticMock();
  });

  it("rapport de configuration sans secret", () => {
    const report = brevoConfigReport({ BREVO_API_KEY: "key", BREVO_ATTRIBUTS: '{"email":"x"}' });
    expect(report).toEqual({
      enabled: true,
      configured: true,
      attributesConfigured: true,
      listIds: null,
    });
  });

  it("diagnostic d'un espace : compte les livraisons Brevo", async () => {
    rows.set("dlv-1", { id: "dlv-1", targetUrl: BREVO_TARGET, status: "PENDING", attempts: 0, createdAt: new Date("2026-12-02"), lastError: null });
    rows.set("dlv-2", { id: "dlv-2", targetUrl: BREVO_TARGET, status: "DELIVERED", attempts: 1, createdAt: new Date("2026-12-01"), lastError: null });
    rows.set("dlv-3", { id: "dlv-3", targetUrl: BREVO_TARGET, status: "FAILED", attempts: 8, createdAt: new Date("2026-12-03"), lastError: "HTTP 400", responseCode: 400 });
    rows.set("dlv-4", { id: "dlv-4", targetUrl: TWENTY_TARGET, status: "PENDING", attempts: 0, createdAt: new Date("2026-12-02"), lastError: null });

    const report = await brevoDiagnostics({ delivery } as never, ENV);
    expect(report.deliveries).toEqual({ PENDING: 1, DELIVERED: 1, FAILED: 1 });
    expect(report.recentFailures).toHaveLength(1);
    expect(report.recentFailures[0].id).toBe("dlv-3");
  });
});


describe("outbox → connecteur Brevo", () => {
  const fetchMock = vi.fn();
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const fn of Object.values(delivery)) fn.mockReset();
    installDeliveryMock();
    rows.clear();
    rows.set("dlv-brevo-zztest-1", {
      id: "dlv-brevo-zztest-1",
      targetUrl: BREVO_TARGET,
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
  });

  it("livre une fois ; une livraison répétée n'est pas renvoyée", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ id: "contact-123" }), { status: 201 }));
    expect(await deliver(ctx, "dlv-brevo-zztest-1")).toBe("DELIVERED");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("https://api.brevo.com/v3/contacts");
    expect(init.headers["api-key"]).toBe(ENV.BREVO_API_KEY);
    expect(init.headers["Idempotency-Key"]).toBe(input.submission.idempotencyKey);

    expect(await deliver(ctx, "dlv-brevo-zztest-1")).toBe("DELIVERED");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(rows.get("dlv-brevo-zztest-1")).toMatchObject({ status: "DELIVERED", attempts: 1, responseCode: 201, lastError: null });
  });

  it("échec HTTP : reprise programmée, corps de réponse non conservé", async () => {
    fetchMock.mockResolvedValue(new Response("détail ZZTEST confidentiel", { status: 400 }));
    expect(await deliver(ctx, "dlv-brevo-zztest-1")).toBe("PENDING");
    const row = rows.get("dlv-brevo-zztest-1")!;
    expect(row).toMatchObject({ status: "PENDING", attempts: 1, responseCode: 400, lastError: "HTTP 400" });
    expect(String(row.lastError)).not.toContain("confidentiel");
    expect((row.nextAttemptAt as Date).getTime()).toBeGreaterThan(Date.now());
  });

  it("configuration incomplète : échec diagnostiqué sans fuite de secret, rien n'est envoyé", async () => {
    delete process.env.BREVO_API_KEY;
    expect(await deliver(ctx, "dlv-brevo-zztest-1")).toBe("PENDING");
    expect(fetchMock).not.toHaveBeenCalled();
    const row = rows.get("dlv-brevo-zztest-1")!;
    expect(row.lastError).toBe("Connecteur Brevo : BREVO_API_KEY absente");
  });

  it("abandonne après le nombre maximal de tentatives", async () => {
    rows.get("dlv-brevo-zztest-1")!.attempts = 7;
    fetchMock.mockRejectedValue(new Error("connexion refusée"));
    expect(await deliver(ctx, "dlv-brevo-zztest-1")).toBe("FAILED");
    expect(rows.get("dlv-brevo-zztest-1")).toMatchObject({ status: "FAILED", attempts: 8, lastError: "connexion refusée" });
  });

  it("refus Brevo (422) : non acquittée, rejouée, puis remise en file une fois FAILED", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ code: "invalid_attribute", message: "email invalide" }), { status: 422 }));
    expect(await deliver(ctx, "dlv-brevo-zztest-1")).toBe("PENDING");
    rows.get("dlv-brevo-zztest-1")!.attempts = 7;
    rows.get("dlv-brevo-zztest-1")!.nextAttemptAt = new Date(0);
    expect(await deliver(ctx, "dlv-brevo-zztest-1")).toBe("FAILED");
    expect(rows.get("dlv-brevo-zztest-1")).toMatchObject({ status: "FAILED", responseCode: 422, lastError: "HTTP 422" });

    // Configuration corrigée : la reprise relance un cycle complet.
    expect(await requeueFailedBrevoDeliveries({ delivery } as never)).toBe(1);
    expect(rows.get("dlv-brevo-zztest-1")).toMatchObject({ status: "PENDING", attempts: 0 });

    fetchMock.mockResolvedValue(new Response(JSON.stringify({ id: "contact-123" }), { status: 201 }));
    expect(await deliver(ctx, "dlv-brevo-zztest-1")).toBe("DELIVERED");
  });
});


describe("fermeture Brevo en saas (échec fermé)", () => {
  afterEach(() => {
    vi.mocked(getMode).mockReturnValue("self-hosted");
  });

  it("refuse le diagnostic et la requeue en mode saas", async () => {
    vi.mocked(getMode).mockReturnValue("saas");
    await expect(brevoDiagnosticsAll()).rejects.toBeInstanceOf(BrevoUnavailableError);
    await expect(requeueFailedBrevoDeliveriesAll()).rejects.toBeInstanceOf(BrevoUnavailableError);
  });

  it("remet en file sur tous les espaces en self-hosted (inchangé)", async () => {
    for (const fn of Object.values(delivery)) fn.mockReset();
    installDeliveryMock();
    rows.clear();
    rows.set("dlv-1", { id: "dlv-1", targetUrl: BREVO_TARGET, status: "FAILED", attempts: 8 });
    expect(await requeueFailedBrevoDeliveriesAll()).toBe(1);
    expect(rows.get("dlv-1")).toMatchObject({ status: "PENDING", attempts: 0 });
  });
});


describe("outbox : fermeture Brevo en saas (échec fermé, aucune construction ni envoi)", () => {
  const fetchMock = vi.fn();
  const saved: Record<string, string | undefined> = {};

  const brevoDelivery = () => rows.get("dlv-1") as unknown as Parameters<typeof buildRequest>[0];

  beforeEach(() => {
    for (const fn of Object.values(delivery)) fn.mockReset();
    installDeliveryMock();
    rows.clear();
    rows.set("dlv-1", {
      id: "dlv-1",
      targetUrl: BREVO_TARGET,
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
    expect(() => buildRequest(brevoDelivery())).toThrow(BrevoUnavailableError);
  });

  it("deliver en saas n'envoie rien et consigne l'échec explicite", async () => {
    expect(await deliver(ctx, "dlv-1")).toBe("PENDING");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(rows.get("dlv-1")!.lastError).toBe("Connecteur Brevo indisponible en mode saas");
  });

  it("self-hosted inchangé : la requête est construite puis envoyée", async () => {
    vi.mocked(getMode).mockReturnValue("self-hosted");
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ id: "contact-123" }), { status: 201 }));
    expect(buildRequest(brevoDelivery())?.via).toBe("connector");
    expect(await deliver(ctx, "dlv-1")).toBe("DELIVERED");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
