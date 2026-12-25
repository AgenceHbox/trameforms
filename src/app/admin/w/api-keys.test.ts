import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthzAction } from "@/lib/auth/authz";
import { scopedArgs } from "@/lib/tenant/scope";
import type { MemberRole, TenantContext } from "@/lib/tenant/types";

// Clés API depuis « Mon compte » et depuis l'écran de l'espace : mêmes actions, donc mêmes gardes. Le
// client simulé applique le vrai scoping d'espace (`scopedArgs`), comme `tenantDb`.
const mocks = vi.hoisted(() => ({
  role: "OWNER" as string,
  requireAction: vi.fn(),
  revalidatePath: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  audit: vi.fn(),
  assertCountable: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/admin-dal", () => ({ requireAction: mocks.requireAction }));
vi.mock("@/lib/quota-alerts", () => ({ assertCountableWithAlerts: mocks.assertCountable }));
vi.mock("@/lib/tenant/db", () => ({
  tenantDb: async (ctx: TenantContext, fn: (db: unknown) => unknown) => {
    const scoped = (operation: string, run: (args: Record<string, unknown>) => unknown) => async (args: Record<string, unknown>) => {
      scopedArgs("ApiKey", operation, args, ctx);
      return run(args);
    };
    return fn({
      workspace: { findUniqueOrThrow: async () => ({ planCode: "demo-pro" }) },
      apiKey: { create: scoped("create", mocks.create), update: scoped("update", mocks.update) },
      auditLog: { create: mocks.audit },
    });
  },
}));

const { can } = await import("@/lib/auth/authz");
const { createApiKey, revokeApiKey } = await import("./actions");

function keyForm(): FormData {
  const data = new FormData();
  data.set("name", "Export");
  data.set("scope:forms:read", "on");
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.role = "OWNER";
  mocks.assertCountable.mockResolvedValue({ ok: true });
  mocks.requireAction.mockImplementation(async (action: AuthzAction, slug: string) => {
    if (!can(mocks.role as MemberRole, action)) throw new Error("NEXT_NOT_FOUND");
    return { userId: "user-1", email: "a@x.fr", workspaceId: `ws-${slug}`, workspaceSlug: slug, role: mocks.role };
  });
});

describe("clés API d'un espace", () => {
  it("crée la clé dans l'espace de la session et rafraîchit « Mon compte »", async () => {
    const result = await createApiKey("a", undefined, keyForm());
    expect(result?.secret).toMatch(/^tfk_/);
    const { data } = mocks.create.mock.calls[0][0];
    expect(data).toMatchObject({ workspaceId: "ws-a", createdById: "user-1", scopes: ["forms:read"] });
    expect(JSON.stringify(data)).not.toContain(result?.secret);
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/account");
    expect(mocks.audit).toHaveBeenCalledWith({
      data: { workspaceId: "ws-a", actorType: "user", actorId: "user-1", action: "api_key.create", targetId: data.prefix },
    });
  });

  it("un droit d'écriture n'est accordé que si sa case est cochée ; une portée inconnue est ignorée", async () => {
    const form = keyForm();
    form.set("scope:submissions:write", "on");
    await createApiKey("a", undefined, form);
    expect(mocks.create.mock.calls[0][0].data.scopes).toEqual(["forms:read"]);
    form.set("scope:forms:write", "on");
    await createApiKey("a", undefined, form);
    expect(mocks.create.mock.calls[1][0].data.scopes).toEqual(["forms:read", "forms:write"]);
  });

  it("limite du plan atteinte : aucune clé créée", async () => {
    mocks.assertCountable.mockResolvedValue({ ok: false, limit: 5 });
    await expect(createApiKey("a", undefined, keyForm())).resolves.toEqual({ error: "Limite de clés API atteinte (5)." });
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("révoque dans l'espace de la session uniquement : la clé d'un autre espace reste hors d'atteinte", async () => {
    mocks.update.mockResolvedValue({ prefix: "zztest01" });
    await revokeApiKey("a", "cle-de-b");
    expect(mocks.update.mock.calls[0][0].where).toEqual({ id: "cle-de-b", workspaceId: "ws-a" });
    expect(mocks.audit.mock.calls[0][0].data).toMatchObject({ workspaceId: "ws-a", action: "api_key.revoke", targetId: "zztest01" });
  });

  it.each(["EDITOR", "VIEWER"])("%s : création et révocation refusées", async (role) => {
    mocks.role = role;
    await expect(createApiKey("a", undefined, keyForm())).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(revokeApiKey("a", "cle")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
