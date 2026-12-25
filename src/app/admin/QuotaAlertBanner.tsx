import Link from "next/link";
import { adminPath } from "@/lib/admin-path";
import { getMode } from "@/lib/mode";
import { planFor } from "@/lib/plans/demo-plans";
import { quotaAlertLevel } from "@/lib/quotas";
import { adminTenantContext, type AdminSession } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";
import { readUsage } from "@/lib/usage";

// Bandeau d'alerte de quota (ADR 0001 §8.2) : affiché dans l'enveloppe admin dès qu'un métrique
// atteint 80 % de sa limite (avertissement) ou 100 % (critique). Saas uniquement — en self-hosted
// le plan est illimité, aucun bandeau. Les seuils franchis sont aussi tracés dans le journal
// d'audit (`quota.threshold`, voir `src/lib/quota-alerts.ts`).

const METRIC_LABELS: Record<string, string> = {
  forms: "formulaires",
  submissions: "soumissions (mois en cours)",
  storage_bytes: "stockage",
  members: "membres",
  apiKeys: "clés API",
  webhookEndpoints: "points de terminaison webhook",
};

function formatUsage(metric: string, value: number, limit: number | "unlimited"): string {
  if (limit === "unlimited") return `${value} (illimité)`;
  if (metric === "storage_bytes") {
    const mo = (n: number) => `${Math.round(n / (1024 * 1024))} Mo`;
    return `${mo(value)} / ${mo(limit)}`;
  }
  return `${value} / ${limit}`;
}

export default async function QuotaAlertBanner({ session }: { session: AdminSession }) {
  if (getMode() !== "saas") return null;
  const ctx = adminTenantContext(session);

  const alerts = await tenantDb(ctx, async (db) => {
    const workspace = await db.workspace.findUniqueOrThrow({ where: { id: ctx.workspaceId }, select: { planCode: true } });
    const usage = await readUsage(db, { workspaceId: ctx.workspaceId, plan: planFor(workspace.planCode) });
    return usage.filter((u) => quotaAlertLevel(u.value, u.limit) !== "none").map((u) => ({ ...u, level: quotaAlertLevel(u.value, u.limit) }));
  });

  if (alerts.length === 0) return null;
  const critical = alerts.some((a) => a.level === "critical");
  const details = alerts.map((a) => `${METRIC_LABELS[a.metric] ?? a.metric} : ${formatUsage(a.metric, a.value, a.limit)}`).join(", ");

  return (
    <div className={critical ? "tf-quota-banner tf-quota-banner-critical" : "tf-quota-banner tf-quota-banner-warning"} role="alert">
      <p>
        {critical ? "Quota atteint à 100 %" : "Quota atteint à 80 %"} — {details}.{" "}
        <Link href={adminPath(session.workspaceSlug, "/plan")}>Voir le plan &amp; l&rsquo;usage</Link>
      </p>
    </div>
  );
}
