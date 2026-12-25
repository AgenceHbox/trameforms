import { describe, expect, it } from "vitest";
import { DEMO_PLANS, isDemoPlan, limitOf, planFor, planForOrNull } from "./demo-plans";

describe("DEMO_PLANS (démonstration, ADR 0001 §8.1)", () => {
  it("plans de démonstration marqués demo:true, sans prix", () => {
    for (const plan of Object.values(DEMO_PLANS)) {
      expect(plan.simulatedMonthlyPrice).toBeNull();
      expect(plan.demo).toBe(plan.code !== "self-hosted");
    }
  });

  it("valeurs de test conformes au tableau de l'ADR", () => {
    expect(limitOf(DEMO_PLANS["demo-free"], "forms")).toBe(3);
    expect(limitOf(DEMO_PLANS["demo-free"], "submissionsPerMonth")).toBe(100);
    expect(limitOf(DEMO_PLANS["demo-pro"], "submissionsPerMonth")).toBe(5000);
    expect(limitOf(DEMO_PLANS["self-hosted"], "forms")).toBe("unlimited");
  });
});

describe("planFor (échec fermé, ADR 0001 §8.1)", () => {
  it("code connu → plan correspondant", () => {
    expect(planFor("demo-free")).toBe(DEMO_PLANS["demo-free"]);
    expect(planFor("self-hosted")).toBe(DEMO_PLANS["self-hosted"]);
  });

  it("code inconnu → lève, jamais de repli vers self-hosted illimité", () => {
    expect(() => planFor("inexistant")).toThrow(/Plan inconnu/);
    expect(() => planFor("demo-Free")).toThrow(/Plan inconnu/);
  });

  it("planForOrNull : null pour l'affichage, sans substitution illimitée", () => {
    expect(planForOrNull("demo-pro")).toBe(DEMO_PLANS["demo-pro"]);
    expect(planForOrNull("inexistant")).toBeNull();
  });
});

describe("isDemoPlan", () => {
  it("seuls les plans de démonstration sont souscriptibles", () => {
    expect(isDemoPlan("demo-free")).toBe(true);
    expect(isDemoPlan("demo-pro")).toBe(true);
    expect(isDemoPlan("self-hosted")).toBe(false);
    expect(isDemoPlan("inexistant")).toBe(false);
  });
});
