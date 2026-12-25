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

const ctx = { workspaceId: "ws-a", mode: "self-hosted", actor: { type: "api_key", keyId: "k1", scopes: ["submissions:read"] } };

function req(url = "https://acme.trameforms.example/api/v1/forms/contact/submissions") {
  return new NextRequest(url);
}
const params = { params: Promise.resolve({ slug: "contact" }) };

type FakeDb = {
  submission: {
    findMany: () => Promise<unknown[]>;
    count: () => Promise<number>;
  };
  attachment: { findMany: () => Promise<unknown[]> };
};

describe("GET /api/v1/forms/[slug]/submissions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("200 : liste paginée triée, pièces jointes en URLs, sans ipHash ni secret", async () => {
    authenticateApiKey.mockResolvedValue({ ok: true, ctx, keyId: "k1", prefix: "p" });
    getPublishedForm.mockResolvedValue({ form: { id: "form-1", slug: "contact", legacyFormId: null }, version: { version: 1 } });
    const submission = {
      id: "sub-1",
      externalId: null,
      createdAt: new Date("2026-01-01T00:00:00Z"),
      data: { q1_nom: "Durand", q2_cv: [{ storage: "url", name: "cv.pdf", url: "https://old/upload", size: 12, type: "application/pdf" }] },
    };
    tenantDb.mockImplementation(async (_c: unknown, fn: (db: FakeDb) => unknown) =>
      fn({
        submission: { findMany: async () => [submission], count: async () => 1 },
        attachment: {
          findMany: async () => [{ submissionId: "sub-1", storageKey: "key123456789", fileName: "cv.pdf", mimeType: "application/pdf", sizeBytes: 12 }],
        },
      }),
    );
    const res = await GET(req(), params);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.pagination).toEqual({ page: 1, limit: 100, total: 1, hasMore: false });
    expect(body.data).toHaveLength(1);
    const item = body.data[0];
    expect(item.id).toBe("sub-1");
    expect(item.createdAt).toBe("2026-01-01T00:00:00.000Z");
    expect(item.data).toEqual(submission.data);
    expect(item.attachments).toEqual([
      { url: "https://acme.trameforms.example/uploads/contact/sub-1/key123456789/cv.pdf", fileName: "cv.pdf", mimeType: "application/pdf", sizeBytes: 12 },
    ]);
    const text = JSON.stringify(body);
    expect(text).not.toContain("ipHash");
    expect(text).not.toContain("userAgent");
    expect(text).not.toContain("idempotencyKey");
    expect(authenticateApiKey).toHaveBeenCalledWith(expect.anything(), { requiredScope: "submissions:read" });
  });

  it("404 : formulaire introuvable", async () => {
    authenticateApiKey.mockResolvedValue({ ok: true, ctx, keyId: "k1", prefix: "p" });
    getPublishedForm.mockResolvedValue(null);
    tenantDb.mockImplementation(async (_c: unknown, fn: (db: FakeDb) => unknown) => fn({ submission: { findMany: async () => [], count: async () => 0 }, attachment: { findMany: async () => [] } }));
    const res = await GET(req(), params);
    expect(res.status).toBe(404);
  });

  it("403 : portée insuffisante", async () => {
    authenticateApiKey.mockResolvedValue({ ok: false, status: 403, error: "Portée insuffisante." });
    const res = await GET(req(), params);
    expect(res.status).toBe(403);
  });

  it("n'expose aucune méthode d'écriture (pas de submissions:write)", () => {
    expect((routeModule as Record<string, unknown>).POST).toBeUndefined();
    expect((routeModule as Record<string, unknown>).PUT).toBeUndefined();
    expect((routeModule as Record<string, unknown>).DELETE).toBeUndefined();
  });
});
