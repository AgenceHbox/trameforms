import { describe, expect, it, vi } from "vitest";
import { planFor } from "./plans/demo-plans";
import type { TenantTx } from "./tenant/db";
import { readUsage, USAGE_METRICS, visibleMetrics } from "./usage";

function fakeDb() {
  const mocks = {
    usageCounter: {
      findFirst: vi.fn(async ({ where }: { where: { metric: string } }) =>
        where.metric === "submissions" ? { value: BigInt(42) } : null,
      ),
    },
    form: { count: vi.fn(async () => 3) },
    membership: { count: vi.fn(async () => 2) },
    apiKey: { count: vi.fn(async () => 1) },
    webhookEndpoint: { count: vi.fn(async () => 0) },
  };
  return { mocks, db: mocks as unknown as TenantTx };
}

describe("visibleMetrics", () => {
  it("OWNER et ADMIN voient tous les compteurs", () => {
    expect(visibleMetrics("OWNER")).toEqual([...USAGE_METRICS]);
    expect(visibleMetrics("ADMIN")).toEqual([...USAGE_METRICS]);
  });

  it("EDITOR et VIEWER ne voient ni les membres, ni les clés API, ni les webhooks", () => {
    expect(visibleMetrics("EDITOR")).toEqual(["forms", "submissions", "storage_bytes"]);
    expect(visibleMetrics("VIEWER")).toEqual(["forms", "submissions", "storage_bytes"]);
  });
});

describe("readUsage", () => {
  it("rapporte chaque compteur de l'espace à la limite de son plan", async () => {
    const { db, mocks } = fakeDb();
    const gauges = await readUsage(db, { workspaceId: "ws-a", plan: planFor("demo-free"), now: new Date("2026-12-22T10:00:00Z") });
    expect(gauges).toEqual([
      { metric: "forms", value: 3, limit: 3 },
      { metric: "submissions", value: 42, limit: 100 },
      { metric: "storage_bytes", value: 0, limit: 100 * 1024 * 1024 },
      { metric: "members", value: 2, limit: 2 },
      { metric: "apiKeys", value: 1, limit: 0 },
      { metric: "webhookEndpoints", value: 0, limit: 1 },
    ]);
    // Réponses : mois en cours ; stockage : compteur « à vie ».
    expect(mocks.usageCounter.findFirst).toHaveBeenCalledWith({ where: { workspaceId: "ws-a", metric: "submissions", period: "2026-12" } });
    expect(mocks.usageCounter.findFirst).toHaveBeenCalledWith({ where: { workspaceId: "ws-a", metric: "storage_bytes", period: "lifetime" } });
    for (const model of [mocks.form, mocks.membership, mocks.apiKey, mocks.webhookEndpoint]) {
      expect(model.count).toHaveBeenCalledWith({ where: expect.objectContaining({ workspaceId: "ws-a" }) });
    }
  });

  it("n'interroge pas les compteurs hors des droits du rôle", async () => {
    const { db, mocks } = fakeDb();
    await readUsage(db, { workspaceId: "ws-a", plan: planFor("self-hosted"), metrics: visibleMetrics("VIEWER") });
    expect(mocks.membership.count).not.toHaveBeenCalled();
    expect(mocks.apiKey.count).not.toHaveBeenCalled();
    expect(mocks.webhookEndpoint.count).not.toHaveBeenCalled();
  });
});
