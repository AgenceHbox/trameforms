import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const authenticateApiKey = vi.hoisted(() => vi.fn());
vi.mock("@/lib/tenant/api-auth", () => ({ authenticateApiKey }));
const tenantDb = vi.hoisted(() => vi.fn());
vi.mock("@/lib/tenant/db", () => ({ tenantDb }));

const routeModule = await import("./route");
const { GET } = routeModule;

const ctx = { workspaceId: "ws-a", mode: "self-hosted", actor: { type: "api_key", keyId: "k1", scopes: ["submissions:read"] } };

function req() {
  return new NextRequest("https://acme.trameforms.example/api/v1/submissions/sub-1");
}
const params = { params: Promise.resolve({ id: "sub-1" }) };

type FakeDb = {
  submission: { findUnique: () => Promise<unknown> };
  attachment: { findMany: () => Promise<unknown[]> };
};

describe("GET /api/v1/submissions/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("200 : une soumission, pièces jointes en URLs, sans ipHash ni secret", async () => {
    authenticateApiKey.mockResolvedValue({ ok: true, ctx, keyId: "k1", prefix: "p" });
    tenantDb.mockImplementation(async (_c: unknown, fn: (db: FakeDb) => unknown) =>
      fn({
        submission: {
          findUnique: async () => ({
            id: "sub-1",
            externalId: "1234567890123456789",
            createdAt: new Date("2026-01-01T00:00:00Z"),
            data: { q1_nom: "Durand" },
            form: { slug: "contact", legacyFormId: "9988776655443322110" },
          }),
        },
        attachment: { findMany: async () => [{ storageKey: "key123456789", fileName: "cv.pdf", mimeType: "application/pdf", sizeBytes: 12 }] },
      }),
    );
    const res = await GET(req(), params);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toEqual({
      id: "sub-1",
      createdAt: "2026-01-01T00:00:00.000Z",
      data: { q1_nom: "Durand" },
      attachments: [
        { url: "https://acme.trameforms.example/uploads/9988776655443322110/1234567890123456789/key123456789/cv.pdf", fileName: "cv.pdf", mimeType: "application/pdf", sizeBytes: 12 },
      ],
    });
    const text = JSON.stringify(body);
    expect(text).not.toContain("ipHash");
    expect(text).not.toContain("userAgent");
    expect(text).not.toContain("idempotencyKey");
    expect(text).not.toContain("workspaceId");
    expect(authenticateApiKey).toHaveBeenCalledWith(expect.anything(), { requiredScope: "submissions:read" });
  });

  it("404 : soumission introuvable (ou d'un autre espace)", async () => {
    authenticateApiKey.mockResolvedValue({ ok: true, ctx, keyId: "k1", prefix: "p" });
    tenantDb.mockImplementation(async (_c: unknown, fn: (db: FakeDb) => unknown) =>
      fn({ submission: { findUnique: async () => null }, attachment: { findMany: async () => [] } }),
    );
    const res = await GET(req(), params);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Soumission introuvable." });
  });

  it("401 : clé expirée", async () => {
    authenticateApiKey.mockResolvedValue({ ok: false, status: 401, error: "Clé API expirée." });
    const res = await GET(req(), params);
    expect(res.status).toBe(401);
  });

  it("n'expose aucune méthode d'écriture", () => {
    expect((routeModule as Record<string, unknown>).POST).toBeUndefined();
    expect((routeModule as Record<string, unknown>).PUT).toBeUndefined();
    expect((routeModule as Record<string, unknown>).DELETE).toBeUndefined();
  });
});
