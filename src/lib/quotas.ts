// Quotas par espace (ADR 0001 §8) : compteurs consommables atomiques et ressources dénombrables.
//
// - « Consommables » (`submissions`, `storage_bytes`) : incrément conditionnel dans la transaction qui
//   crée la ressource, avec une clause `WHERE value + n <= limite` (la limite inclut la marge de
//   dépassement `graceRatio`). Aucune ligne retournée → quota atteint, la transaction est annulée.
// - « Dénombrables » (`forms`, `members`, `apiKeys`, `webhookEndpoints`) : verrou consultatif puis
//   comptage et création dans la même transaction.
//
// Ce module porte la logique pure et injecte les primitives de base (incrément conditionnel, verrou
// et comptage) : l'implémentation SQL réelle (raw query + `pg_advisory_xact_lock`) vit dans la couche
// d'accès, documentée dans l'ADR 0001 §8.2. En self-hosted, les compteurs sont tenus mais la clause
// de limite est omise (aucun blocage).

import type { Plan, PlanLimitKey } from "./plans/demo-plans";

export class QuotaExceededError extends Error {
  constructor(readonly metric: string, readonly limit: number) {
    super(`Quota atteint : ${metric} (limite ${limit})`);
    this.name = "QuotaExceededError";
  }
}

// Période de comptage : mois calendaire UTC (ADR 0001 §8.2).
export function monthlyPeriod(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

// Période des compteurs « à vie » (stockage) : un seul compteur par espace, incrémenté au dépôt et
// décrémenté à la libération, jamais remis à zéro par le passage d'un mois (ADR 0001 §8.2).
export const LIFETIME_PERIOD = "lifetime";

// Plafond effectif d'une limite consommable, marge de dépassement incluse. `unlimited` → `Infinity`.
export function graceCeiling(limit: number | "unlimited", graceRatio: number): number {
  if (limit === "unlimited") return Infinity;
  return Math.floor(limit * (1 + graceRatio));
}

// --- Alertes de seuils 80 % / 100 % (ADR 0001 §8.2) ----------------------------------------------

// Seuils d'alerte admin, en pourcentage de la limite brute du plan (hors marge de dépassement).
export const QUOTA_ALERT_THRESHOLDS = [80, 100] as const;

export type QuotaAlertLevel = "none" | "warning" | "critical";

// Niveau d'alerte courant d'un métrique : « warning » à 80 % de la limite, « critical » à 100 %
// (limite brute, pas le plafond avec marge — le blocage intervient au-delà). `unlimited` ou
// limite nulle → aucune alerte.
export function quotaAlertLevel(value: number, limit: number | "unlimited"): QuotaAlertLevel {
  if (limit === "unlimited" || !Number.isFinite(limit) || limit <= 0) return "none";
  if (value >= limit) return "critical";
  if (value >= (limit * QUOTA_ALERT_THRESHOLDS[0]) / 100) return "warning";
  return "none";
}

// Seuils franchis entre une valeur précédente et une nouvelle (avant/après un incrément ou une
// création) : un seuil est franchi si `previous < seuil <= next`. Sert à n'écrire qu'une seule
// entrée `AuditLog` par seuil et par période (voir `src/lib/quota-alerts.ts`).
export function crossedThresholds(previousValue: number, newValue: number, limit: number | "unlimited"): number[] {
  if (limit === "unlimited" || !Number.isFinite(limit) || limit <= 0) return [];
  return QUOTA_ALERT_THRESHOLDS.filter((pct) => {
    const threshold = (limit * pct) / 100;
    return previousValue < threshold && newValue >= threshold;
  });
}

// Clés consommables (incrément conditionnel) et dénombrables (verrou + comptage).
export const CONSUMABLE_METRICS = ["submissions", "storage_bytes"] as const;
export const COUNTABLE_METRICS = ["forms", "members", "apiKeys", "webhookEndpoints"] as const;
export type Metric = (typeof CONSUMABLE_METRICS)[number] | (typeof COUNTABLE_METRICS)[number];

export function planLimitKey(metric: Metric): PlanLimitKey {
  switch (metric) {
    case "submissions":
      return "submissionsPerMonth";
    case "storage_bytes":
      return "storageBytes";
    default:
      return metric as PlanLimitKey;
  }
}

// Incrément conditionnel atomique (raw SQL dans la couche d'accès) : renvoie la nouvelle valeur, ou
// `null` si la limite serait dépassée.
export type ConditionalIncrement = (args: {
  workspaceId: string;
  metric: string;
  period: string;
  by: number;
  limit: number;
}) => Promise<number | null>;

// Verrou consultatif + comptage (raw SQL dans la couche d'accès).
export type CountGuard = (args: { workspaceId: string; metric: string }) => Promise<number>;

// Libération de `by` unités d'un compteur consommable, jamais en dessous de zéro (plancher appliqué
// en SQL). Utilisée pour restituer les octets `storage_bytes` à la purge d'une pièce (ADR 0001 §6.2).
export type Release = (args: { workspaceId: string; metric: string; period: string; by: number }) => Promise<number>;

export type QuotaTx = {
  incrementConditional: ConditionalIncrement;
  countUnderLock: CountGuard;
  release: Release;
};

export type ConsumeResult = { ok: true; value: number } | { ok: false; limit: number };

// Consomme `n` unités d'un métrique consommable. `blocking` = false (self-hosted) tient le compteur
// sans jamais bloquer.
export async function consume(
  tx: Pick<QuotaTx, "incrementConditional">,
  args: {
    workspaceId: string;
    metric: (typeof CONSUMABLE_METRICS)[number];
    plan: Plan;
    period: string;
    n: number;
    blocking: boolean;
  },
): Promise<ConsumeResult> {
  const { workspaceId, metric, plan, period, n, blocking } = args;
  if (!Number.isInteger(n) || n < 1) throw new Error("consume() : quantité invalide");
  const rawLimit = plan.limits[planLimitKey(metric)];
  if (rawLimit === "unlimited" || !blocking) {
    // Self-hosted : compteur tenu, jamais bloquant (clause WHERE omise → limite infinie).
    const value = await tx.incrementConditional({ workspaceId, metric, period, by: n, limit: Infinity });
    return { ok: true, value: value ?? n };
  }
  const ceiling = graceCeiling(rawLimit, plan.limits.graceRatio as number);
  const value = await tx.incrementConditional({ workspaceId, metric, period, by: n, limit: ceiling });
  if (value === null) return { ok: false, limit: ceiling };
  return { ok: true, value };
}

export type AssertResult = { ok: true; count?: number } | { ok: false; limit: number };

// Vérifie qu'une ressource dénombrable peut être créée (verrou + comptage dans la même transaction).
// Quand le comptage a lieu (saas, limite finie), il est exposé (`count`) pour détecter le
// franchissement des seuils d'alerte 80 % / 100 % (ADR 0001 §8.2).
export async function assertCanCreate(
  tx: Pick<QuotaTx, "countUnderLock">,
  args: {
    workspaceId: string;
    metric: (typeof COUNTABLE_METRICS)[number];
    plan: Plan;
    blocking: boolean;
  },
): Promise<AssertResult> {
  const { workspaceId, metric, plan, blocking } = args;
  const rawLimit = plan.limits[planLimitKey(metric)];
  if (rawLimit === "unlimited" || !blocking) return { ok: true };
  const count = await tx.countUnderLock({ workspaceId, metric });
  if (count >= rawLimit) return { ok: false, limit: rawLimit };
  return { ok: true, count };
}
