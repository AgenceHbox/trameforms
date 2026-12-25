import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  revalidatePath: vi.fn(),
  replayTwentySubmissions: vi.fn(),
  requeueFailedTwentyDeliveriesAll: vi.fn(),
  testTwentyConnection: vi.fn(),
}));

vi.mock("@/lib/admin-dal", () => ({ requireAdmin: mocks.requireAdmin }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/connectors/diagnostics", () => ({
  TwentyUnavailableError: class TwentyUnavailableError extends Error {},
  parseReplayBody(raw: { submissionIds?: unknown }) {
    const ids = raw.submissionIds;
    return Array.isArray(ids) && ids.length > 0
      ? { ok: true, submissionIds: ids }
      : { ok: false, error: "submissionIds doit être une liste non vide d'identifiants." };
  },
  replayTwentySubmissions: mocks.replayTwentySubmissions,
  requeueFailedTwentyDeliveriesAll: mocks.requeueFailedTwentyDeliveriesAll,
  testTwentyConnection: mocks.testTwentyConnection,
}));

const { replaySubmissions, requeueAbandoned, runConnectionTest } = await import("./actions");

describe("actions administrateur Twenty", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireAdmin.mockResolvedValue({ userId: "user-zztest" });
  });

  it("revérifie la session et remet les livraisons abandonnées en attente", async () => {
    mocks.requeueFailedTwentyDeliveriesAll.mockResolvedValue(2);
    await expect(requeueAbandoned()).resolves.toEqual({ ok: true, message: "2 livraisons remises en attente." });
    expect(mocks.requireAdmin).toHaveBeenCalledOnce();
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/connexions");
  });

  it("valide la sélection puis rend les raisons du rejeu", async () => {
    mocks.replayTwentySubmissions.mockResolvedValue({
      replayed: ["sub-zztest-1"],
      skipped: [{ submissionId: "sub-zztest-2", reason: "pending" }],
    });
    await expect(replaySubmissions(["sub-zztest-1", "sub-zztest-2"])).resolves.toEqual({
      ok: true,
      message: "1 rejouée ; 1 ignorée ; raison : 1 déjà en attente.",
    });
    await expect(replaySubmissions([])).resolves.toMatchObject({ ok: false });
  });

  it("rend un diagnostic lisible du test de connexion", async () => {
    mocks.testTwentyConnection.mockResolvedValue({ ok: true, status: 405, latencyMs: 12 });
    await expect(runConnectionTest()).resolves.toEqual({
      ok: true,
      message: "Adresse Twenty joignable : réponse HTTP 405 en 12 ms.",
    });
  });
});
