// Alertes de quota aux seuils 80 % et 100 % (ADR 0001 §8.2) : une entrée `AuditLog` dédiée par
// seuil franchi (acteur `system`), jamais en double, et un bandeau admin (lecture seule, voir
// `src/app/admin/QuotaAlertBanner.tsx`).
//
// L'écriture a lieu DANS la transaction qui consomme ou crée la ressource : un verrou consultatif
// par espace sérialise le test d'existence + l'insertion (même motif que le
// `pg_advisory_xact_lock` des ressources dénombrables, `src/lib/tenant/quotas-sql.ts`). La cible de
// l'entrée (`targetId`) identifie le triplet métrique/période/seuil : `submissions:2026-12:80`.

import { Prisma } from "@/generated/prisma/client";
import type { Plan } from "./plans/demo-plans";
import {
  assertCanCreate,
  COUNTABLE_METRICS,
  crossedThresholds,
  LIFETIME_PERIOD,
  planLimitKey,
  type AssertResult,
} from "./quotas";
import { sqlQuotaTx, type SqlClient } from "./tenant/quotas-sql";

export const QUOTA_ALERT_ACTION = "quota.threshold";

// Cible d'une entrée d'alerte : `<métrique>:<période>:<seuil en %>`.
export function quotaAlertTargetId(metric: string, period: string, pct: number): string {
  return `${metric}:${period}:${pct}`;
}

// Client de transaction minimal attendu : primitives SQL brutes (verrou) + lecture/écriture
// `AuditLog`. Le client de transaction Prisma (`TenantTx`) le satisfait.
export type QuotaAlertTx = SqlClient & {
  auditLog: {
    findFirst(args: { where: { workspaceId: string; action: string; targetId: string } }): Promise<unknown>;
    create(args: {
      data: { workspaceId: string; actorType: string; actorId: string | null; action: string; targetId: string };
    }): Promise<unknown>;
  };
};

// Écrit une entrée `AuditLog` par seuil franchi entre `previousValue` et `newValue`. Sans doublon :
// si une entrée de même cible existe déjà dans l'espace, elle est ignorée (la période mensuelle fait
// qu'un seuil n'est tracé qu'une fois par mois ; les dénombrables utilisent la période « lifetime »).
// Retourne les seuils effectivement écrits (en %).
export async function recordQuotaThresholdAlerts(
  tx: QuotaAlertTx,
  args: {
    workspaceId: string;
    metric: string;
    period: string;
    previousValue: number;
    newValue: number;
    limit: number | "unlimited";
  },
): Promise<number[]> {
  const crossed = crossedThresholds(args.previousValue, args.newValue, args.limit);
  if (crossed.length === 0) return [];
  // Verrou transactionnel par espace : sérialise le test d'existence + l'insertion (anti-doublon
  // même sous concurrence) ; libéré au COMMIT/ROLLBACK comme celui des ressources dénombrables.
  await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${args.workspaceId} || ':quota-alert'))`);
  const recorded: number[] = [];
  for (const pct of crossed) {
    const targetId = quotaAlertTargetId(args.metric, args.period, pct);
    const existing = await tx.auditLog.findFirst({
      where: { workspaceId: args.workspaceId, action: QUOTA_ALERT_ACTION, targetId },
    });
    if (existing) continue;
    await tx.auditLog.create({
      data: { workspaceId: args.workspaceId, actorType: "system", actorId: null, action: QUOTA_ALERT_ACTION, targetId },
    });
    recorded.push(pct);
  }
  return recorded;
}

// Variante de `assertCanCreate` pour les ressources dénombrables, qui trace aussi les seuils
// franchis : la ressource est créée juste après, donc le comptage courant `count` évolue vers
// `count + 1`. Les dénombrables n'ont pas de période mensuelle : compteur à vie (`lifetime`).
export async function assertCountableWithAlerts(
  tx: QuotaAlertTx,
  args: { workspaceId: string; metric: (typeof COUNTABLE_METRICS)[number]; plan: Plan; blocking: boolean },
): Promise<AssertResult> {
  const check = await assertCanCreate(sqlQuotaTx(tx), args);
  if (check.ok && check.count !== undefined) {
    await recordQuotaThresholdAlerts(tx, {
      workspaceId: args.workspaceId,
      metric: args.metric,
      period: LIFETIME_PERIOD,
      previousValue: check.count,
      newValue: check.count + 1,
      limit: args.plan.limits[planLimitKey(args.metric)],
    });
  }
  return check;
}
