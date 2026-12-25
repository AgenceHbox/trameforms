// Usage d'un espace rapporté aux limites de son plan (ADR 0001 §8) : lecture commune au bandeau
// d'alerte de quota et à « Mon compte ». Les compteurs sont lus dans la transaction de l'appelant,
// déjà bornée à l'espace (`tenantDb`).

import { can, type AuthzAction } from "./auth/authz";
import type { Plan } from "./plans/demo-plans";
import { LIFETIME_PERIOD, monthlyPeriod, planLimitKey, type Metric } from "./quotas";
import type { TenantTx } from "./tenant/db";
import type { MemberRole } from "./tenant/types";

export type UsageGauge = { metric: Metric; value: number; limit: number | "unlimited" };

export const USAGE_METRICS = ["forms", "submissions", "storage_bytes", "members", "apiKeys", "webhookEndpoints"] as const satisfies readonly Metric[];

// Droit exigé pour voir chaque compteur : celui qui donne déjà accès aux objets comptés. « Mon compte »
// n'apprend donc rien à un rôle qu'il ne puisse lire ailleurs dans l'espace.
const METRIC_ACTION: Record<Metric, AuthzAction> = {
  forms: "forms:read",
  submissions: "submissions:read",
  storage_bytes: "submissions:read",
  members: "members:manage",
  apiKeys: "api_keys:manage",
  webhookEndpoints: "webhooks:manage",
};

export function visibleMetrics(role: MemberRole): Metric[] {
  return USAGE_METRICS.filter((metric) => can(role, METRIC_ACTION[metric]));
}

async function readMetric(db: TenantTx, workspaceId: string, metric: Metric, now: Date): Promise<number> {
  switch (metric) {
    case "submissions":
    case "storage_bytes": {
      const period = metric === "submissions" ? monthlyPeriod(now) : LIFETIME_PERIOD;
      const row = await db.usageCounter.findFirst({ where: { workspaceId, metric, period } });
      return row ? Number(row.value) : 0;
    }
    case "forms":
      return db.form.count({ where: { workspaceId, status: { not: "ARCHIVED" } } });
    case "members":
      return db.membership.count({ where: { workspaceId } });
    case "apiKeys":
      return db.apiKey.count({ where: { workspaceId, revokedAt: null } });
    case "webhookEndpoints":
      return db.webhookEndpoint.count({ where: { workspaceId } });
  }
}

// Ne lit que les compteurs demandés : un compteur hors des droits du rôle n'est jamais interrogé.
export async function readUsage(
  db: TenantTx,
  args: { workspaceId: string; plan: Plan; metrics?: readonly Metric[]; now?: Date },
): Promise<UsageGauge[]> {
  const { workspaceId, plan, metrics = USAGE_METRICS, now = new Date() } = args;
  return Promise.all(
    metrics.map(async (metric) => ({
      metric,
      value: await readMetric(db, workspaceId, metric, now),
      limit: plan.limits[planLimitKey(metric)],
    })),
  );
}
