import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  mode: "saas" as "saas" | "self-hosted",
  requireAction: vi.fn(),
  getDeletingWorkspaceSession: vi.fn(),
  requestWorkspaceDeletion: vi.fn(),
  cancelWorkspaceDeletion: vi.fn(),
  findOpenDeletion: vi.fn(),
  buildWorkspaceArchive: vi.fn(),
  auditCreate: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  },
}));
vi.mock("@/lib/mode", () => ({ getMode: () => mocks.mode }));
vi.mock("@/lib/admin-dal", () => ({
  requireAction: mocks.requireAction,
  getDeletingWorkspaceSession: mocks.getDeletingWorkspaceSession,
}));
vi.mock("@/lib/rgpd/workspace-deletion", () => ({
  requestWorkspaceDeletion: mocks.requestWorkspaceDeletion,
  cancelWorkspaceDeletion: mocks.cancelWorkspaceDeletion,
  findOpenDeletion: mocks.findOpenDeletion,
}));
vi.mock("@/lib/rgpd/workspace-export", () => ({ buildWorkspaceArchive: mocks.buildWorkspaceArchive }));
vi.mock("@/lib/tenant/context", () => ({ adminTenantContext: (session: unknown) => session }));
vi.mock("@/lib/tenant/db", () => ({
  tenantDb: async (_ctx: unknown, fn: (db: unknown) => unknown) => fn({ auditLog: { create: mocks.auditCreate } }),
}));

const { cancelDeletion, exportBeforeDeletion, requestDeletion } = await import("./actions");

const SESSION = { userId: "user-1", email: "a@zztest.invalid", workspaceId: "ws-a", workspaceSlug: "zztest-a", role: "OWNER" };

function form(confirmation: string): FormData {
  const data = new FormData();
  data.set("confirmation", confirmation);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.mode = "saas";
  mocks.requireAction.mockResolvedValue(SESSION);
  mocks.getDeletingWorkspaceSession.mockResolvedValue(SESSION);
  mocks.findOpenDeletion.mockResolvedValue({ purgeStartedAt: null });
  mocks.buildWorkspaceArchive.mockResolvedValue({ fileName: "z.zip", contentBase64: "", missingFiles: 0 });
});

describe("requestDeletion", () => {
  it("exige le droit OWNER et l'identifiant exact", async () => {
    await expect(requestDeletion("zztest-a", undefined, form("zztest-b"))).resolves.toHaveProperty("error");
    await expect(requestDeletion("zztest-a", undefined, new FormData())).resolves.toHaveProperty("error");
    expect(mocks.requireAction).toHaveBeenCalledWith("workspace:delete", "zztest-a");
    expect(mocks.requestWorkspaceDeletion).not.toHaveBeenCalled();
  });

  it("confirmée : demande sur l'espace de la session, puis page de suivi", async () => {
    mocks.requestWorkspaceDeletion.mockResolvedValue({ ok: true, purgeAfter: new Date() });
    await expect(requestDeletion("zztest-a", undefined, form(" zztest-a "))).rejects.toThrow("NEXT_REDIRECT /admin/w/zztest-a/deletion");
    expect(mocks.requestWorkspaceDeletion).toHaveBeenCalledWith(expect.anything(), { workspaceId: "ws-a", userId: "user-1" });
  });

  it("n'existe pas en self-hosted", async () => {
    mocks.mode = "self-hosted";
    await expect(requestDeletion("default", undefined, form("default"))).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mocks.requestWorkspaceDeletion).not.toHaveBeenCalled();
  });
});

describe("export et annulation pendant la grâce", () => {
  it("refusés sans session de propriétaire sur un espace en cours de suppression", async () => {
    mocks.getDeletingWorkspaceSession.mockResolvedValue(null);
    await expect(exportBeforeDeletion("zztest-a")).resolves.toMatchObject({ ok: false });
    await expect(cancelDeletion("zztest-a", undefined, new FormData())).resolves.toHaveProperty("error");
    expect(mocks.buildWorkspaceArchive).not.toHaveBeenCalled();
    expect(mocks.cancelWorkspaceDeletion).not.toHaveBeenCalled();
  });

  it("export : archive rendue et tracée ; refusé dès que la purge a commencé", async () => {
    await expect(exportBeforeDeletion("zztest-a")).resolves.toMatchObject({ ok: true, fileName: "z.zip" });
    expect(mocks.auditCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ action: "workspace.delete_export", actorId: "user-1" }) });

    mocks.buildWorkspaceArchive.mockClear();
    mocks.findOpenDeletion.mockResolvedValue({ purgeStartedAt: new Date() });
    await expect(exportBeforeDeletion("zztest-a")).resolves.toMatchObject({ ok: false });
    expect(mocks.buildWorkspaceArchive).not.toHaveBeenCalled();
  });

  it("annulation : retour à l'espace, ou message si la purge a commencé", async () => {
    mocks.cancelWorkspaceDeletion.mockResolvedValueOnce({ ok: true });
    await expect(cancelDeletion("zztest-a", undefined, new FormData())).rejects.toThrow("NEXT_REDIRECT /admin/w/zztest-a");
    mocks.cancelWorkspaceDeletion.mockResolvedValueOnce({ ok: false, reason: "too_late" });
    await expect(cancelDeletion("zztest-a", undefined, new FormData())).resolves.toMatchObject({ error: expect.stringContaining("commencé") });
  });
});
