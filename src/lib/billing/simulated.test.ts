import { describe, expect, it, vi } from "vitest";
import { SimulatedBillingProvider, type BillingTx, type SubscriptionRow } from "./simulated";

function tx(): BillingTx & { audit: ReturnType<typeof vi.fn>; updateWorkspacePlan: ReturnType<typeof vi.fn> } {
  const audit = vi.fn(async () => undefined);
  const updateWorkspacePlan = vi.fn(async () => undefined);
  return {
    audit,
    updateWorkspacePlan,
    upsertSubscription: vi.fn(async (workspaceId, data): Promise<SubscriptionRow> => ({
      workspaceId,
      provider: "SIMULATED",
      planCode: data.planCode ?? "demo-free",
      status: data.status ?? "ACTIVE",
      currentPeriodStart: data.currentPeriodStart ?? new Date(),
      currentPeriodEnd: data.currentPeriodEnd ?? new Date(),
    })),
  };
}

describe("facturation simulée (ADR 0001 §8.3)", () => {
  it("changePlan écrit l'abonnement, le plan de l'espace (source de vérité) et un audit, sans réseau", async () => {
    const t = tx();
    const provider = new SimulatedBillingProvider(t);
    const row = await provider.changePlan("ws-a", "demo-pro");
    expect(row).toMatchObject({ workspaceId: "ws-a", planCode: "demo-pro", status: "ACTIVE" });
    expect(t.upsertSubscription).toHaveBeenCalledTimes(1);
    expect(t.updateWorkspacePlan).toHaveBeenCalledWith("ws-a", "demo-pro");
    expect(t.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "subscription.plan_change" }));
  });

  it("changePlan refuse un code inconnu, self-hosted ou non démo (échec fermé)", async () => {
    const t = tx();
    const provider = new SimulatedBillingProvider(t);
    await expect(provider.changePlan("ws-a", "inexistant")).rejects.toThrow(/non souscriptible/);
    await expect(provider.changePlan("ws-a", "self-hosted")).rejects.toThrow(/non souscriptible/);
    await expect(provider.changePlan("ws-a", "demo-free")).resolves.toMatchObject({ planCode: "demo-free" });
    expect(t.upsertSubscription).toHaveBeenCalledTimes(1);
  });

  it("cancel et renew tracent l'action", async () => {
    const t = tx();
    const provider = new SimulatedBillingProvider(t);
    expect((await provider.cancel("ws-a")).status).toBe("CANCELED");
    expect((await provider.renew("ws-a")).status).toBe("ACTIVE");
    expect(t.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "subscription.cancel" }));
    expect(t.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "subscription.renew" }));
  });
});
