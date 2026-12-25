import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// La couche d'authentification et la base sont remplacées : on teste le contrat de la route (portée
// exigée, enveloppe `{ data, pagination }` / `{ error }`, absence de méthode d'écriture).
const authenticateApiKey = vi.hoisted(() => vi.fn());
vi.mock("@/lib/tenant/api-auth", () => ({ authenticateApiKey }));
const tenantDb = vi.hoisted(() => vi.fn());
vi.mock("@/lib/tenant/db", () => ({ tenantDb }));

const routeModule = await import("./route");
const { GET } = routeModule;

const ctx = { workspaceId: "ws-a", mode: "self-hosted", actor: { type: "api_key", keyId: "k1", scopes: ["forms:read"] } };

function req(url = "https://acme.trameforms.example/api/v1/forms") {
  return new NextRequest(url);
}

describe("GET /api/v1/forms", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    tenantDb.mockImplementation(async (_c: unknown, fn: (db: Record<string, unknown>) => unknown) =>
      fn({ form: { findMany: async () => [], count: async () => 0 } }),
    );
  });

  it("200 : liste publique des formulaires publiés, pagination, portée forms:read exigée", async () => {
    authenticateApiKey.mockResolvedValue({ ok: true, ctx, keyId: "k1", prefix: "prefix1" });
    tenantDb.mockImplementation(async (_c: unknown, fn: (db: { form: { findMany: () => Promise<unknown[]>; count: () => Promise<number> } }) => unknown) =>
      fn({
        form: {
          findMany: async () => [{ slug: "contact", title: "Contact", updatedAt: new Date("2026-01-01T00:00:00Z") }],
          count: async () => 1,
        },
      }),
    );
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await res.json();
    expect(body.data).toEqual([{ slug: "contact", title: "Contact", updatedAt: "2026-01-01T00:00:00.000Z" }]);
    expect(body.pagination).toEqual({ page: 1, limit: 100, total: 1, hasMore: false });
    expect(authenticateApiKey).toHaveBeenCalledWith(expect.anything(), { requiredScope: "forms:read" });
  });

  it("401 : clé révoquée → { error }", async () => {
    authenticateApiKey.mockResolvedValue({ ok: false, status: 401, error: "Clé API révoquée." });
    const res = await GET(req());
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Clé API révoquée." });
  });

  it("403 : portée insuffisante → { error }", async () => {
    authenticateApiKey.mockResolvedValue({ ok: false, status: 403, error: "Portée insuffisante." });
    const res = await GET(req());
    expect(res.status).toBe(403);
  });

  it("404 : hôte inconnu → { error }", async () => {
    authenticateApiKey.mockResolvedValue({ ok: false, status: 404, error: "Espace introuvable." });
    const res = await GET(req());
    expect(res.status).toBe(404);
  });

  it("n'expose ni remplacement ni suppression (création : write.test.ts)", () => {
    expect((routeModule as Record<string, unknown>).PUT).toBeUndefined();
    expect((routeModule as Record<string, unknown>).DELETE).toBeUndefined();
  });
});
