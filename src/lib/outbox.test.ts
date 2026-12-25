import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TenantContext } from "./tenant/types";

// La couche `tenantDb(ctx, fn)` est simulée : elle exécute `fn` avec un client `delivery` injecté
// (les opérations d'espace et le set_config RLS sont prouvés sur base réelle, pas ici).
const delivery = vi.hoisted(() => ({
  updateMany: vi.fn(),
  update: vi.fn(),
  findFirstOrThrow: vi.fn(),
  findMany: vi.fn(),
}));
vi.mock("./tenant/db", () => ({
  tenantDb: vi.fn(async (_ctx: unknown, fn: (db: { delivery: typeof delivery }) => unknown) => fn({ delivery })),
}));
vi.mock("./tenant/context", () => ({
  listActiveWorkspaceIds: vi.fn(async () => ["ws-a"]),
}));
vi.mock("./mode", () => ({
  getMode: vi.fn(() => "self-hosted"),
}));

import { CLAIM_LEASE_MS, TIMEOUT_MS, buildRequest, deliver, runDueDeliveries } from "./outbox";
import { verifySignatureHeader } from "./connectors/signature";
import { encryptSecret } from "./webhooks/crypto";

const ctx: TenantContext = { workspaceId: "ws-a", mode: "self-hosted", actor: { type: "system" } };

// Livraison ZZTEST au format natif, sans donnée réelle.
function zztestDelivery(id: string) {
  return {
    id,
    status: "PENDING",
    attempts: 0,
    targetUrl: "https://n8n.zztest.invalid/webhook/zztest",
    submission: {
      id: "sub-zztest",
      idempotencyKey: "idem-zztest",
      externalId: null,
      createdAt: new Date("2026-12-01T00:00:00Z"),
      data: { nom: "ZZTEST" },
      form: { slug: "zztest", title: "ZZTEST", payloadFormat: "NATIVE", legacyFormId: null },
      formVersion: { version: 1, schema: { components: [] } },
    },
  };
}

describe("outbox : prise atomique et lot unique", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    for (const fn of Object.values(delivery)) fn.mockReset();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("WEBHOOK_ALLOWED_HOSTS", "n8n.zztest.invalid");
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("le bail de prise dépasse l'expiration d'un envoi", () => {
    expect(CLAIM_LEASE_MS).toBeGreaterThan(TIMEOUT_MS);
  });

  it("n'envoie rien quand la livraison est déjà prise ailleurs", async () => {
    delivery.updateMany.mockResolvedValue({ count: 0 });
    delivery.findFirstOrThrow.mockResolvedValue({ status: "PENDING" });
    expect(await deliver(ctx, "d1")).toBe("PENDING");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(delivery.update).not.toHaveBeenCalled();
  });

  it("ne renvoie pas une livraison déjà livrée", async () => {
    delivery.updateMany.mockResolvedValue({ count: 0 });
    delivery.findFirstOrThrow.mockResolvedValue({ status: "DELIVERED" });
    expect(await deliver(ctx, "d1")).toBe("DELIVERED");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("prend la livraison sous bail (PENDING et échue seulement) puis l'envoie", async () => {
    delivery.updateMany.mockResolvedValue({ count: 1 });
    delivery.findFirstOrThrow.mockResolvedValue(zztestDelivery("d1"));
    delivery.update.mockResolvedValue({});
    fetchMock.mockResolvedValue(new Response(null, { status: 200 }));

    const before = Date.now();
    expect(await deliver(ctx, "d1")).toBe("DELIVERED");
    const { where, data } = delivery.updateMany.mock.calls[0][0];
    expect(where).toMatchObject({ id: "d1", status: "PENDING" });
    expect(where.nextAttemptAt.lte.getTime()).toBeLessThan(before + 60_000);
    expect(data.nextAttemptAt.getTime()).toBeGreaterThanOrEqual(before + CLAIM_LEASE_MS);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("deux envois concurrents de la même livraison ne partent qu'une fois", async () => {
    let claimed = false;
    delivery.updateMany.mockImplementation(async () => {
      const count = claimed ? 0 : 1;
      claimed = true;
      return { count };
    });
    delivery.findFirstOrThrow.mockImplementation(async (args: { select?: unknown }) =>
      args.select ? { status: "PENDING" } : zztestDelivery("d1"),
    );
    delivery.update.mockResolvedValue({});
    fetchMock.mockResolvedValue(new Response(null, { status: 200 }));

    await Promise.all([deliver(ctx, "d1"), deliver(ctx, "d1")]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("un second lot lancé pendant le premier est ignoré", async () => {
    let release!: () => void;
    delivery.findMany.mockImplementation(
      () => new Promise((resolve) => (release = () => resolve([]))),
    );
    const first = runDueDeliveries();
    expect(await runDueDeliveries()).toEqual([]);
    expect(delivery.findMany).toHaveBeenCalledTimes(1);
    release();
    await first;

    delivery.findMany.mockResolvedValue([]);
    await runDueDeliveries();
    expect(delivery.findMany).toHaveBeenCalledTimes(2);
  });
});

describe("outbox : destination par point de terminaison (ADR 0001 §4/§6.3)", () => {
  const KEY = Buffer.alloc(32, 7).toString("base64");
  const endpointSecret = "secret-de-point-zztest";

  // La livraison ZZTEST est un objet partiel (les champs complets sont prouvés sur base réelle) ;
  // on le cale sur le type attendu par buildRequest.
  type Built = Parameters<typeof buildRequest>[0];
  const endpointDelivery = (webhookEndpoint: unknown): Built =>
    ({ ...zztestDelivery("d1"), webhookEndpointId: "e1", webhookEndpoint }) as unknown as Built;

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("signe avec le secret déchiffré du point, jamais avec le secret partagé", () => {
    vi.stubEnv("TRAMEFORMS_ENCRYPTION_KEY", KEY);
    vi.stubEnv("WEBHOOK_SIGNING_SECRET", "secret-partage");
    const endpoint = {
      id: "e1",
      workspaceId: "ws-a",
      url: "https://hook.zztest.invalid/x",
      enabled: true,
      secretCiphertext: encryptSecret(endpointSecret, KEY),
      previousCiphertext: null,
      previousExpiresAt: null,
    };
    const now = new Date("2026-12-03T00:00:00Z");
    const built = buildRequest(endpointDelivery(endpoint), now);
    expect(built).not.toBeNull();
    if (!built || built.via !== "endpoint") throw new Error("livraison endpoint attendue");
    // Signature horodatée vérifiable avec le secret du point uniquement.
    const verified = verifySignatureHeader({ header: built.request.headers["X-Trameforms-Signature"], rawBody: built.request.body, secrets: [endpointSecret], now });
    expect(verified.ok).toBe(true);
    expect(built.request.headers["X-Trameforms-Timestamp"]).toBeDefined();
    // Le secret partagé (Exemple) n'intervient jamais pour un point de terminaison.
    expect(built.request.headers["X-HBox-Signature"]).toBeUndefined();
    expect(built.request.url).toBe("https://hook.zztest.invalid/x");
  });

  it("un point désactivé ou introuvable ne produit aucune livraison (PENDING)", () => {
    vi.stubEnv("TRAMEFORMS_ENCRYPTION_KEY", KEY);
    const endpoint = { id: "e1", workspaceId: "ws-a", url: "https://hook.zztest.invalid/x", enabled: false, secretCiphertext: encryptSecret(endpointSecret, KEY), previousCiphertext: null, previousExpiresAt: null };
    expect(buildRequest(endpointDelivery(endpoint))).toBeNull();
    expect(buildRequest(endpointDelivery(null))).toBeNull();
    expect(buildRequest(endpointDelivery({ ...endpoint, id: "autre" }))).toBeNull();
  });
});
