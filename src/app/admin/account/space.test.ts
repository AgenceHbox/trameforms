import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MemberRole, TenantContext } from "@/lib/tenant/types";

const mocks = vi.hoisted(() => ({
  mode: "saas" as "saas" | "self-hosted",
  getSession: vi.fn(),
  tenantDb: vi.fn(),
  planCode: "demo-pro",
  apiKeyFindMany: vi.fn(),
  count: vi.fn(),
}));

vi.mock("@/lib/mode", () => ({ getMode: () => mocks.mode }));
vi.mock("@/lib/admin-dal", () => ({ getSession: mocks.getSession, listMemberships: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/tenant/db", () => ({ tenantDb: mocks.tenantDb }));

const { loadAccountSpace, resolveAccountSpace } = await import("./space");

function membership(slug: string, status: "ACTIVE" | "SUSPENDED" = "ACTIVE") {
  return { role: "OWNER" as const, workspace: { id: `ws-${slug}`, slug, name: slug.toUpperCase(), status } };
}

function session(slug: string, role: MemberRole = "OWNER") {
  return { userId: "user-1", email: "a@x.fr", workspaceId: `ws-${slug}`, workspaceSlug: slug, role };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.mode = "saas";
  mocks.planCode = "demo-pro";
  mocks.apiKeyFindMany.mockResolvedValue([{ id: "key-1", name: "Export" }]);
  mocks.count.mockResolvedValue(1);
  mocks.tenantDb.mockImplementation(async (_ctx: TenantContext, fn: (db: unknown) => unknown) =>
    fn({
      workspace: { findUniqueOrThrow: async () => ({ planCode: mocks.planCode }) },
      apiKey: { findMany: mocks.apiKeyFindMany, count: mocks.count },
      form: { count: mocks.count },
      membership: { count: mocks.count },
      webhookEndpoint: { count: mocks.count },
      usageCounter: { findFirst: async () => null },
    }),
  );
});

describe("resolveAccountSpace", () => {
  it("prend le premier espace actif quand l'URL n'en désigne aucun", async () => {
    mocks.getSession.mockImplementation(async (slug: string) => session(slug));
    const result = await resolveAccountSpace([membership("gele", "SUSPENDED"), membership("b")], undefined);
    expect(result).toEqual({ status: "ok", session: session("b") });
    expect(mocks.getSession).toHaveBeenCalledExactlyOnceWith("b");
  });

  it("refuse un espace dont l'utilisateur n'est pas membre, sans se rabattre sur le sien", async () => {
    // getSession ne rend rien sans appartenance (src/lib/admin-dal.ts).
    mocks.getSession.mockResolvedValue(null);
    await expect(resolveAccountSpace([membership("a")], "espace-d-un-autre")).resolves.toEqual({ status: "forbidden" });
    expect(mocks.getSession).toHaveBeenCalledExactlyOnceWith("espace-d-un-autre");
  });

  it("laisse le compte accessible sans aucun espace utilisable", async () => {
    await expect(resolveAccountSpace([], undefined)).resolves.toEqual({ status: "none" });
    await expect(resolveAccountSpace([membership("gele", "SUSPENDED")], undefined)).resolves.toEqual({ status: "none" });
    expect(mocks.getSession).not.toHaveBeenCalled();
  });

  it("self-hosted : toujours l'espace default, le paramètre d'URL est ignoré", async () => {
    mocks.mode = "self-hosted";
    mocks.getSession.mockResolvedValue(session("default"));
    await expect(resolveAccountSpace([membership("default")], "autre")).resolves.toEqual({ status: "ok", session: session("default") });
    expect(mocks.getSession).toHaveBeenCalledExactlyOnceWith();
  });
});

describe("loadAccountSpace", () => {
  it("lit dans le contexte de l'espace de la session, sans jamais demander l'empreinte des clés", async () => {
    const data = await loadAccountSpace(session("a", "ADMIN"));
    expect(mocks.tenantDb).toHaveBeenCalledOnce();
    expect(mocks.tenantDb.mock.calls[0][0]).toMatchObject({ workspaceId: "ws-a", actor: { type: "user", userId: "user-1", role: "ADMIN" } });
    expect(data.keys).toEqual([{ id: "key-1", name: "Export" }]);
    const query = mocks.apiKeyFindMany.mock.calls[0][0];
    expect(query.where).toEqual({ workspaceId: "ws-a" });
    expect(query.select).not.toHaveProperty("hash");
    expect(data.usage?.gauges).toHaveLength(6);
  });

  it.each(["EDITOR", "VIEWER"] as const)("%s : aucune clé lue, usage réduit à ses droits", async (role) => {
    const data = await loadAccountSpace(session("a", role));
    expect(data.keys).toBeNull();
    expect(mocks.apiKeyFindMany).not.toHaveBeenCalled();
    expect(data.usage?.gauges.map((g) => g.metric)).toEqual(["forms", "submissions", "storage_bytes"]);
  });

  it("plan inconnu : pas d'usage, jamais un repli sur un plan illimité", async () => {
    mocks.planCode = "inconnu";
    await expect(loadAccountSpace(session("a"))).resolves.toMatchObject({ usage: null });
  });
});
