import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const authenticateApiKey = vi.hoisted(() => vi.fn());
vi.mock("@/lib/tenant/api-auth", () => ({ authenticateApiKey }));
const tenantDb = vi.hoisted(() => vi.fn());
vi.mock("@/lib/tenant/db", () => ({ tenantDb }));
const getPublishedForm = vi.hoisted(() => vi.fn());
vi.mock("@/lib/forms", () => ({ getPublishedForm }));

const routeModule = await import("./route");
const { GET } = routeModule;

const ctx = { workspaceId: "ws-a", mode: "self-hosted", actor: { type: "api_key", keyId: "k1", scopes: ["forms:read"] } };

function req() {
  return new NextRequest("https://acme.trameforms.example/api/v1/forms/contact");
}
const params = { params: Promise.resolve({ slug: "contact" }) };

describe("GET /api/v1/forms/[slug]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    tenantDb.mockImplementation(async (_c: unknown, fn: (db: unknown) => unknown) => fn({}));
  });

  it("200 : détails publics du formulaire (slug, titre, version, schéma)", async () => {
    authenticateApiKey.mockResolvedValue({ ok: true, ctx, keyId: "k1", prefix: "p" });
    getPublishedForm.mockResolvedValue({
      form: { slug: "contact", title: "Contact", updatedAt: new Date("2026-01-01T00:00:00Z") },
      version: { version: 3, schema: { components: [] } },
    });
    const res = await GET(req(), params);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toEqual({
      slug: "contact",
      title: "Contact",
      version: 3,
      schema: { components: [] },
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    expect(authenticateApiKey).toHaveBeenCalledWith(expect.anything(), { requiredScope: "forms:read" });
  });

  it("404 : formulaire introuvable", async () => {
    authenticateApiKey.mockResolvedValue({ ok: true, ctx, keyId: "k1", prefix: "p" });
    getPublishedForm.mockResolvedValue(null);
    const res = await GET(req(), params);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Formulaire introuvable." });
  });

  it("401 : clé révoquée", async () => {
    authenticateApiKey.mockResolvedValue({ ok: false, status: 401, error: "Clé API révoquée." });
    const res = await GET(req(), params);
    expect(res.status).toBe(401);
  });

  it("n'expose aucune méthode d'écriture", () => {
    expect((routeModule as Record<string, unknown>).POST).toBeUndefined();
    expect((routeModule as Record<string, unknown>).PUT).toBeUndefined();
    expect((routeModule as Record<string, unknown>).DELETE).toBeUndefined();
  });
});
