import { requireAction } from "@/lib/admin-dal";
import { getMode } from "@/lib/mode";
import { DEMO_PLANS, planFor } from "@/lib/plans/demo-plans";
import { monthlyPeriod } from "@/lib/quotas";
import { adminTenantContext } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";
import AdminShell from "../../../shell";
import PlanPanel from "./PlanPanel";

export const dynamic = "force-dynamic";

export const metadata = { title: "Plan & usage" };

export default async function PlanPage(props: PageProps<"/admin/w/[slug]/plan">) {
  const { slug } = await props.params;
  const session = await requireAction("plan:manage", slug);
  const ctx = adminTenantContext(session);
  const saas = getMode() === "saas";

  const [workspace, subscription, usage, forms, members, apiKeys, webhookEndpoints] = await tenantDb(ctx, (db) =>
    Promise.all([
      db.workspace.findUniqueOrThrow({ where: { id: ctx.workspaceId }, select: { name: true, planCode: true } }),
      db.subscription.findUnique({ where: { workspaceId: ctx.workspaceId } }),
      db.usageCounter.findMany({ where: { workspaceId: ctx.workspaceId, metric: "submissions", period: monthlyPeriod(new Date()) } }),
      db.form.count({ where: { workspaceId: ctx.workspaceId, status: { not: "ARCHIVED" } } }),
      db.membership.count({ where: { workspaceId: ctx.workspaceId } }),
      db.apiKey.count({ where: { workspaceId: ctx.workspaceId, revokedAt: null } }),
      db.webhookEndpoint.count({ where: { workspaceId: ctx.workspaceId } }),
    ]),
  );

  const plan = planFor(workspace.planCode);
  const submissions = usage[0]?.value ? Number(usage[0].value) : 0;

  return (
    <AdminShell session={session}>
      <div className="tf-page-head">
        <div>
          <h1>Plan & usage</h1>
          <p className="tf-page-sub">Votre formule et ce que l&rsquo;espace consomme ce mois-ci.</p>
        </div>
      </div>
      <PlanPanel
        workspaceSlug={slug}
        saas={saas}
        planCode={workspace.planCode}
        planName={plan.name}
        subscription={subscription ? { status: subscription.status, currentPeriodEnd: subscription.currentPeriodEnd } : null}
        usage={{
          forms: { value: forms, limit: plan.limits.forms },
          submissionsPerMonth: { value: submissions, limit: plan.limits.submissionsPerMonth },
          members: { value: members, limit: plan.limits.members },
          apiKeys: { value: apiKeys, limit: plan.limits.apiKeys },
          webhookEndpoints: { value: webhookEndpoints, limit: plan.limits.webhookEndpoints },
        }}
        demoPlans={Object.values(DEMO_PLANS).filter((p) => p.demo)}
      />
    </AdminShell>
  );
}
