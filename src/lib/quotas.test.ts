import { describe, expect, it, vi } from "vitest";
import { DEMO_PLANS } from "./plans/demo-plans";
import {
  assertCanCreate,
  consume,
  crossedThresholds,
  graceCeiling,
  LIFETIME_PERIOD,
  monthlyPeriod,
  planLimitKey,
  quotaAlertLevel,
  QuotaExceededError,
} from "./quotas";

describe("monthlyPeriod", () => {
  it("mois calendaire UTC", () => {
    expect(monthlyPeriod(new Date("2027-01-15T23:00:00Z"))).toBe("2027-01");
    expect(monthlyPeriod(new Date("2027-01-01T00:00:00Z"))).toBe("2027-01");
    expect(monthlyPeriod(new Date("2026-12-31T23:59:59Z"))).toBe("2026-12");
  });
});

describe("compteurs à vie (stockage)", () => {
  it("le stockage est un compteur à vie (jamais remis à zéro par le mois)", () => {
    expect(LIFETIME_PERIOD).toBe("lifetime");
    expect(planLimitKey("storage_bytes")).toBe("storageBytes");
  });

  it("réserve des octets contre storageBytes, refus au-delà de la limite (marge incluse)", async () => {
    const incrementConditional = vi.fn(async () => null);
    const result = await consume(
      { incrementConditional },
      { workspaceId: "ws-a", metric: "storage_bytes", plan: DEMO_PLANS["demo-free"], period: LIFETIME_PERIOD, n: 1234, blocking: true },
    );
    // demo-free : 100 Mo × (1 + 0,10).
    expect(result).toEqual({ ok: false, limit: Math.floor(100 * 1024 * 1024 * 1.1) });
    expect(incrementConditional).toHaveBeenCalledWith(
      expect.objectContaining({ metric: "storage_bytes", period: "lifetime", by: 1234 }),
    );
  });
});

describe("graceCeiling", () => {
  it("limite × (1 + marge), plafond sans marge pour unlimited", () => {
    expect(graceCeiling(100, 0.1)).toBe(110);
    expect(graceCeiling(10, 0.1)).toBe(11);
    expect(graceCeiling("unlimited", 0.1)).toBe(Infinity);
  });
});

describe("consume (compteurs consommables)", () => {
  const free = DEMO_PLANS["demo-free"];

  it("quota atteint : l'incrément conditionnel renvoie null → refus", async () => {
    const incrementConditional = vi.fn(async () => null);
    const result = await consume(
      { incrementConditional },
      { workspaceId: "ws-a", metric: "submissions", plan: free, period: "2027-01", n: 1, blocking: true },
    );
    expect(result).toEqual({ ok: false, limit: 110 });
    expect(incrementConditional).toHaveBeenCalledWith({ workspaceId: "ws-a", metric: "submissions", period: "2027-01", by: 1, limit: 110 });
  });

  it("incrément accepté : renvoie la nouvelle valeur", async () => {
    const incrementConditional = vi.fn(async () => 110);
    const result = await consume(
      { incrementConditional },
      { workspaceId: "ws-a", metric: "submissions", plan: free, period: "2027-01", n: 1, blocking: true },
    );
    expect(result).toEqual({ ok: true, value: 110 });
  });

  it("self-hosted (blocking=false) : jamais bloquant, limite infinie", async () => {
    const incrementConditional = vi.fn(async () => 999);
    const result = await consume(
      { incrementConditional },
      { workspaceId: "ws-a", metric: "submissions", plan: DEMO_PLANS["self-hosted"], period: "2027-01", n: 1, blocking: false },
    );
    expect(result).toEqual({ ok: true, value: 999 });
    expect(incrementConditional).toHaveBeenCalledWith(expect.objectContaining({ limit: Infinity }));
  });

  it("quantité invalide refusée", async () => {
    await expect(consume({ incrementConditional: vi.fn() }, { workspaceId: "w", metric: "submissions", plan: free, period: "p", n: 0, blocking: true })).rejects.toThrow();
  });
});

describe("assertCanCreate (ressources dénombrables)", () => {
  const free = DEMO_PLANS["demo-free"];

  it("bloque à la limite de formulaires (3)", async () => {
    const countUnderLock = vi.fn(async () => 3);
    const result = await assertCanCreate({ countUnderLock }, { workspaceId: "ws-a", metric: "forms", plan: free, blocking: true });
    expect(result).toEqual({ ok: false, limit: 3 });
    expect(countUnderLock).toHaveBeenCalledWith({ workspaceId: "ws-a", metric: "forms" });
  });

  it("autorise sous la limite, et en self-hosted (jamais bloquant)", async () => {
    expect((await assertCanCreate({ countUnderLock: vi.fn(async () => 2) }, { workspaceId: "w", metric: "forms", plan: free, blocking: true })).ok).toBe(true);
    expect((await assertCanCreate({ countUnderLock: vi.fn(async () => 999) }, { workspaceId: "w", metric: "forms", plan: DEMO_PLANS["self-hosted"], blocking: false })).ok).toBe(true);
  });
});

describe("QuotaExceededError", () => {
  it("porte le nom de la limite", () => {
    const error = new QuotaExceededError("submissions", 100);
    expect(error.metric).toBe("submissions");
    expect(error.limit).toBe(100);
  });
});

describe("alertes de seuils 80 % / 100 % (ADR 0001 §8.2)", () => {
  it("quotaAlertLevel : aucune sous 80 %, warning à 80 %, critical à 100 % de la limite brute", () => {
    expect(quotaAlertLevel(79, 100)).toBe("none");
    expect(quotaAlertLevel(80, 100)).toBe("warning");
    expect(quotaAlertLevel(99, 100)).toBe("warning");
    expect(quotaAlertLevel(100, 100)).toBe("critical");
    // Au-delà de la limite (marge de dépassement) : toujours critical.
    expect(quotaAlertLevel(110, 100)).toBe("critical");
    // Petite limite : 80 % de 3 = 2,4 → la valeur 3 est déjà à 100 %.
    expect(quotaAlertLevel(3, 3)).toBe("critical");
    expect(quotaAlertLevel(2, 3)).toBe("none");
    expect(quotaAlertLevel(999, "unlimited")).toBe("none");
    expect(quotaAlertLevel(0, 0)).toBe("none");
  });

  it("crossedThresholds : seuils franchis entre l'ancienne et la nouvelle valeur", () => {
    expect(crossedThresholds(79, 80, 100)).toEqual([80]);
    expect(crossedThresholds(80, 81, 100)).toEqual([]);
    expect(crossedThresholds(99, 100, 100)).toEqual([100]);
    expect(crossedThresholds(79, 100, 100)).toEqual([80, 100]);
    expect(crossedThresholds(2, 3, 3)).toEqual([80, 100]);
    expect(crossedThresholds(0, 1, "unlimited")).toEqual([]);
    expect(crossedThresholds(0, 50, 0)).toEqual([]);
  });

  it("assertCanCreate expose le comptage quand il est effectué (alerte de seuil)", async () => {
    const countUnderLock = vi.fn(async () => 2);
    const result = await assertCanCreate({ countUnderLock }, { workspaceId: "ws-a", metric: "forms", plan: DEMO_PLANS["demo-free"], blocking: true });
    expect(result).toEqual({ ok: true, count: 2 });
    // Sans comptage (illimité ou non bloquant) : pas de count.
    expect(await assertCanCreate({ countUnderLock: vi.fn() }, { workspaceId: "w", metric: "forms", plan: DEMO_PLANS["self-hosted"], blocking: false })).toEqual({ ok: true });
  });
});
