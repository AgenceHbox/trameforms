import { describe, expect, it, vi } from "vitest";
import { generateApiKey } from "@/lib/api-keys";
import { authenticateApiKey, bearerToken, type ApiKeyRecord, type ApiKeyResolver } from "@/lib/tenant/api-auth";
import type { WorkspaceLookup } from "@/lib/tenant/resolve";

// Le client brut et la couche à tenant sont remplacés : on teste la décision d'authentification, pas
// l'accès en base (prouvé sur PostgreSQL réel par la fonction SECURITY DEFINER `resolve_api_key`).
const tenantDb = vi.hoisted(() => vi.fn());
vi.mock("@/lib/tenant/db", () => ({ tenantDb }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

const DEFAULT_WORKSPACE_ID = "00000000-0000-4000-8000-000000000001";

function headers(authorization?: string, host = "acme.trameforms.example") {
  return {
    get: (name: string) => {
      if (name === "authorization") return authorization ?? null;
      if (name === "host") return host;
      return null;
    },
  };
}

function makeKey(overrides: Partial<ApiKeyRecord> = {}): { key: ApiKeyRecord; token: string } {
  const generated = generateApiKey();
  const key: ApiKeyRecord = {
    id: "key-a",
    workspaceId: "ws-a",
    prefix: generated.prefix,
    hash: generated.hash,
    scopes: ["forms:read", "submissions:read"],
    revokedAt: null,
    expiresAt: null,
    lastUsedAt: null,
    ...overrides,
  };
  return { key, token: generated.secret };
}

function resolverFor(record: ApiKeyRecord): ApiKeyResolver {
  return async (prefix) => (prefix === record.prefix ? record : null);
}

const lookup: WorkspaceLookup = {
  findBySlug: async (slug) => {
    if (slug === "acme") return { workspaceId: "ws-a", slug: "acme", status: "ACTIVE" };
    if (slug === "beta") return { workspaceId: "ws-b", slug: "beta", status: "ACTIVE" };
    return null;
  },
  findDomainByHostname: async () => null,
};

const saas = { mode: "saas" as const, rootDomain: "trameforms.example", lookup };

type SideEffects = { creates: unknown[]; updates: unknown[] };
function wireSideEffects(): SideEffects {
  const effects: SideEffects = { creates: [], updates: [] };
  tenantDb.mockImplementation(async (_ctx: unknown, fn: (db: unknown) => unknown) =>
    fn({
      auditLog: { create: async (args: unknown) => (effects.creates.push(args), {}) },
      apiKey: { update: async (args: unknown) => (effects.updates.push(args), {}) },
    }),
  );
  return effects;
}

describe("bearerToken", () => {
  it("lit Authorization: Bearer uniquement", () => {
    expect(bearerToken(headers("Bearer tfk_abc12345_xyz"))).toBe("tfk_abc12345_xyz");
    expect(bearerToken(headers("bearer tfk_ABC_DEF"))).toBe("tfk_ABC_DEF"); // schéma insensible à la casse
    expect(bearerToken(headers("Basic abc"))).toBeNull();
    expect(bearerToken(headers())).toBeNull();
  });
});

describe("authenticateApiKey", () => {

  it("clé valide + bonne portée → ok, acteur api_key, espace de la clé", async () => {
    const { key, token } = makeKey();
    wireSideEffects();
    const result = await authenticateApiKey(headers(`Bearer ${token}`), {
      ...saas,
      resolver: resolverFor(key),
      requiredScope: "forms:read",
      now: () => new Date("2026-01-01T00:00:00Z"),
    });
    expect(result).toMatchObject({ ok: true, keyId: "key-a", prefix: key.prefix });
    if (result.ok) {
      expect(result.ctx.workspaceId).toBe("ws-a");
      expect(result.ctx.actor).toEqual({ type: "api_key", keyId: "key-a", scopes: key.scopes });
    }
  });

  it("clé absente ou mal formée → 401", async () => {
    const { key } = makeKey();
    expect(await authenticateApiKey(headers(), { ...saas, resolver: resolverFor(key) })).toMatchObject({ ok: false, status: 401 });
    expect(await authenticateApiKey(headers("Bearer pasuneclé"), { ...saas, resolver: resolverFor(key) })).toMatchObject({ ok: false, status: 401 });
  });

  it("clé inconnue (préfixe introuvable) → 401", async () => {
    const { key } = makeKey();
    const other = generateApiKey();
    expect(await authenticateApiKey(headers(`Bearer ${other.secret}`), { ...saas, resolver: resolverFor(key) })).toMatchObject({
      ok: false,
      status: 401,
    });
  });

  it("secret faux malgré un préfixe connu → 401 (comparaison de l'empreinte)", async () => {
    const { key } = makeKey();
    // Même préfixe, secret différent : le résolveur trouve la clé, la vérification de l'empreinte refuse.
    const forged = `tfk_${key.prefix}_${"0".repeat(32)}`;
    const result = await authenticateApiKey(headers(`Bearer ${forged}`), { ...saas, resolver: resolverFor(key) });
    expect(result).toMatchObject({ ok: false, status: 401 });
  });

  it("clé révoquée → 401 + trace d'audit (préfixe seulement)", async () => {
    const { key, token } = makeKey({ revokedAt: new Date("2026-01-01T00:00:00Z") });
    const effects = wireSideEffects();
    const result = await authenticateApiKey(headers(`Bearer ${token}`), {
      ...saas,
      resolver: resolverFor(key),
      now: () => new Date("2026-06-01T00:00:00Z"),
    });
    expect(result).toMatchObject({ ok: false, status: 401 });
    expect(effects.creates).toHaveLength(1);
    expect(effects.creates[0]).toMatchObject({
      data: { actorType: "api_key", actorId: key.prefix, action: "api_key.auth_denied", targetId: "revoked" },
    });
    expect(JSON.stringify(effects.creates)).not.toContain(token);
  });

  it("clé expirée → 401 + trace d'audit", async () => {
    const { key, token } = makeKey({ expiresAt: new Date("2025-12-31T23:59:59Z") });
    const effects = wireSideEffects();
    const result = await authenticateApiKey(headers(`Bearer ${token}`), {
      ...saas,
      resolver: resolverFor(key),
      now: () => new Date("2026-01-01T00:00:00Z"),
    });
    expect(result).toMatchObject({ ok: false, status: 401 });
    expect(effects.creates[0]).toMatchObject({ data: { targetId: "expired", actorId: key.prefix } });
  });

  it("portée insuffisante → 403 + trace d'audit", async () => {
    const { key, token } = makeKey({ scopes: ["forms:read"] });
    const effects = wireSideEffects();
    const result = await authenticateApiKey(headers(`Bearer ${token}`), {
      ...saas,
      resolver: resolverFor(key),
      requiredScope: "submissions:read",
      now: () => new Date("2026-01-01T00:00:00Z"),
    });
    expect(result).toMatchObject({ ok: false, status: 403 });
    expect(effects.creates[0]).toMatchObject({ data: { targetId: "scope", actorId: key.prefix } });
  });

  it("clé de A sur l'hôte de B → 403 + trace d'audit", async () => {
    const { key, token } = makeKey(); // workspaceId ws-a
    const effects = wireSideEffects();
    const result = await authenticateApiKey(headers(`Bearer ${token}`, "beta.trameforms.example"), {
      ...saas,
      resolver: resolverFor(key),
      now: () => new Date("2026-01-01T00:00:00Z"),
    });
    expect(result).toMatchObject({ ok: false, status: 403 });
    expect(effects.creates[0]).toMatchObject({ data: { targetId: "workspace", actorId: key.prefix } });
  });

  it("hôte inconnu en saas → 404", async () => {
    const { key, token } = makeKey();
    const result = await authenticateApiKey(headers(`Bearer ${token}`, "inconnu.trameforms.example"), { ...saas, resolver: resolverFor(key) });
    expect(result).toMatchObject({ ok: false, status: 404 });
  });

  it("self-hosted : espace default, hôte ignoré", async () => {
    const { key, token } = makeKey({ workspaceId: DEFAULT_WORKSPACE_ID });
    wireSideEffects();
    const result = await authenticateApiKey(headers(`Bearer ${token}`, "nimporte.quoi"), {
      mode: "self-hosted",
      resolver: resolverFor(key),
      now: () => new Date("2026-01-01T00:00:00Z"),
    });
    expect(result).toMatchObject({ ok: true });
    if (result.ok) expect(result.ctx.workspaceId).toBe(DEFAULT_WORKSPACE_ID);
  });

  it("clé passée en paramètre d'URL sans en-tête → refusée (401)", async () => {
    const { key } = makeKey();
    const result = await authenticateApiKey(headers(), { ...saas, resolver: resolverFor(key) });
    expect(result).toMatchObject({ ok: false, status: 401 });
  });

  it("lastUsedAt non réécrit dans la même minute", async () => {
    const now = new Date("2026-01-01T00:00:00Z");
    const { key, token } = makeKey({ lastUsedAt: new Date("2026-01-01T00:00:30Z") });
    const effects = wireSideEffects();
    const result = await authenticateApiKey(headers(`Bearer ${token}`), { ...saas, resolver: resolverFor(key), now: () => now });
    expect(result).toMatchObject({ ok: true });
    expect(effects.updates).toHaveLength(0);
  });

  it("lastUsedAt réécrit après une minute", async () => {
    const now = new Date("2026-01-01T00:02:00Z");
    const { key, token } = makeKey({ lastUsedAt: new Date("2026-01-01T00:00:00Z") });
    const effects = wireSideEffects();
    const result = await authenticateApiKey(headers(`Bearer ${token}`), { ...saas, resolver: resolverFor(key), now: () => now });
    expect(result).toMatchObject({ ok: true });
    expect(effects.updates).toHaveLength(1);
    expect(effects.updates[0]).toMatchObject({ data: { lastUsedAt: now } });
  });
});
