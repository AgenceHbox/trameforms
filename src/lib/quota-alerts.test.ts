import { describe, expect, it, vi } from "vitest";
import { DEMO_PLANS } from "./plans/demo-plans";
import {
  assertCountableWithAlerts,
  QUOTA_ALERT_ACTION,
  quotaAlertTargetId,
  recordQuotaThresholdAlerts,
  type QuotaAlertTx,
} from "./quota-alerts";

// Fausse transaction : primitives SQL brutes + délégué auditLog en mémoire.
type CreateArgs = { data: { workspaceId: string; actorType: string; actorId: string | null; action: string; targetId: string } };
function fakeTx(existing: unknown = null) {
  const auditLog = {
    findFirst: vi.fn(async () => existing),
    create: vi.fn(async (args: CreateArgs) => ({ created: args.data.targetId })),
  };
  const tx = {
    $queryRaw: vi.fn(async () => []),
    $executeRaw: vi.fn(async () => 1),
    auditLog,
  };
  return { tx: tx as unknown as QuotaAlertTx, raw: tx, auditLog };
}

describe("quotaAlertTargetId", () => {
  it("identifie le triplet métrique/période/seuil", () => {
    expect(quotaAlertTargetId("submissions", "2026-12", 80)).toBe("submissions:2026-12:80");
    expect(quotaAlertTargetId("forms", "lifetime", 100)).toBe("forms:lifetime:100");
  });
});

describe("recordQuotaThresholdAlerts", () => {
  it("aucun seuil franchi → aucune écriture, aucun verrou", async () => {
    const { tx, raw, auditLog } = fakeTx();
    const recorded = await recordQuotaThresholdAlerts(tx, {
      workspaceId: "ws-a",
      metric: "submissions",
      period: "2026-12",
      previousValue: 80,
      newValue: 81,
      limit: 100,
    });
    expect(recorded).toEqual([]);
    expect(raw.$executeRaw).not.toHaveBeenCalled();
    expect(auditLog.create).not.toHaveBeenCalled();
  });

  it("seuil 80 % franchi → une entrée AuditLog acteur system, cible submissions:2026-12:80", async () => {
    const { tx, raw, auditLog } = fakeTx();
    const recorded = await recordQuotaThresholdAlerts(tx, {
      workspaceId: "ws-a",
      metric: "submissions",
      period: "2026-12",
      previousValue: 79,
      newValue: 80,
      limit: 100,
    });
    expect(recorded).toEqual([80]);
    expect(raw.$executeRaw).toHaveBeenCalledTimes(1); // verrou par espace
    expect(auditLog.findFirst).toHaveBeenCalledWith({
      where: { workspaceId: "ws-a", action: QUOTA_ALERT_ACTION, targetId: "submissions:2026-12:80" },
    });
    expect(auditLog.create).toHaveBeenCalledWith({
      data: { workspaceId: "ws-a", actorType: "system", actorId: null, action: QUOTA_ALERT_ACTION, targetId: "submissions:2026-12:80" },
    });
  });

  it("seuils 80 % et 100 % franchis d'un coup → deux entrées", async () => {
    const { tx, auditLog } = fakeTx();
    const recorded = await recordQuotaThresholdAlerts(tx, {
      workspaceId: "ws-a",
      metric: "submissions",
      period: "2026-12",
      previousValue: 79,
      newValue: 100,
      limit: 100,
    });
    expect(recorded).toEqual([80, 100]);
    expect(auditLog.create).toHaveBeenCalledTimes(2);
  });

  it("sans doublon : une entrée de même cible existe déjà → aucune écriture", async () => {
    const { tx, auditLog } = fakeTx({ id: "deja-la" });
    const recorded = await recordQuotaThresholdAlerts(tx, {
      workspaceId: "ws-a",
      metric: "submissions",
      period: "2026-12",
      previousValue: 79,
      newValue: 80,
      limit: 100,
    });
    expect(recorded).toEqual([]);
    expect(auditLog.create).not.toHaveBeenCalled();
  });

  it("limite illimitée → aucune alerte", async () => {
    const { tx, raw, auditLog } = fakeTx();
    const recorded = await recordQuotaThresholdAlerts(tx, {
      workspaceId: "ws-a",
      metric: "submissions",
      period: "2026-12",
      previousValue: 9999,
      newValue: 10000,
      limit: "unlimited",
    });
    expect(recorded).toEqual([]);
    expect(raw.$executeRaw).not.toHaveBeenCalled();
    expect(auditLog.create).not.toHaveBeenCalled();
  });
});

describe("assertCountableWithAlerts", () => {
  const free = DEMO_PLANS["demo-free"];

  it("bloque à la limite et ne trace rien", async () => {
    const { tx, auditLog } = fakeTx();
    tx.$queryRaw = vi.fn(async () => [{ n: 3 }]) as never; // countUnderLock : 3 formulaires
    const result = await assertCountableWithAlerts(tx, { workspaceId: "ws-a", metric: "forms", plan: free, blocking: true });
    expect(result).toEqual({ ok: false, limit: 3 });
    expect(auditLog.create).not.toHaveBeenCalled();
  });

  it("sous la limite : ok + comptage, et seuil 80 %/100 % tracé (limite forms = 3, count 2 → 3)", async () => {
    const { tx, auditLog } = fakeTx();
    tx.$queryRaw = vi.fn(async () => [{ n: 2 }]) as never;
    const result = await assertCountableWithAlerts(tx, { workspaceId: "ws-a", metric: "forms", plan: free, blocking: true });
    expect(result).toEqual({ ok: true, count: 2 });
    const targets = auditLog.create.mock.calls.map((c) => c[0].data.targetId);
    expect(targets).toEqual(["forms:lifetime:80", "forms:lifetime:100"]);
  });

  it("self-hosted (blocking=false) : jamais bloquant, aucun comptage ni alerte", async () => {
    const { tx, auditLog } = fakeTx();
    const result = await assertCountableWithAlerts(tx, { workspaceId: "ws-a", metric: "forms", plan: DEMO_PLANS["self-hosted"], blocking: false });
    expect(result).toEqual({ ok: true });
    expect(tx.$queryRaw).not.toHaveBeenCalled();
    expect(auditLog.create).not.toHaveBeenCalled();
  });
});
