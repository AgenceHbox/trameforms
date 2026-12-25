import { beforeEach, describe, expect, it, vi } from "vitest";

const dbPing = vi.hoisted(() => vi.fn());
vi.mock("@/lib/tenant/db", () => ({ dbPing }));

import { GET } from "./route";

describe("GET /api/health", () => {
  beforeEach(() => {
    dbPing.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("répond 200 quand la base répond", async () => {
    dbPing.mockResolvedValue(undefined);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("répond 503 sans détail quand la base est injoignable", async () => {
    dbPing.mockRejectedValue(new Error("connect ECONNREFUSED postgres://u:secret@db"));
    const res = await GET();
    expect(res.status).toBe(503);
    const text = JSON.stringify(await res.json());
    expect(text).toBe('{"status":"unavailable"}');
    expect(text).not.toContain("secret");
  });

  it("ne journalise ni le mot de passe ni l'URL de connexion", async () => {
    const error = Object.assign(new Error("connect ECONNREFUSED postgresql://u:s3cr3t@db:5432/forms"), {
      code: "ECONNREFUSED",
    });
    dbPing.mockRejectedValue(error);
    await GET();
    const logged = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(logged).toContain("ECONNREFUSED");
    expect(logged).not.toContain("s3cr3t");
    expect(logged).not.toContain("postgresql://");
    expect(logged).not.toContain("db:5432");
  });

  it("remplace un code d'erreur inattendu par UNKNOWN", async () => {
    dbPing.mockRejectedValue(Object.assign(new Error("x"), { code: "postgresql://u:pw@db" }));
    await GET();
    const logged = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(logged).toContain("UNKNOWN");
    expect(logged).not.toContain("pw@db");
  });
});
