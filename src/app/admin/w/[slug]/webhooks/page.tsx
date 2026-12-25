import { requireAction } from "@/lib/admin-dal";
import { adminTenantContext } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";
import AdminShell from "../../../shell";
import WebhooksPanel from "./WebhooksPanel";

export const dynamic = "force-dynamic";

export const metadata = { title: "Webhooks" };

export default async function WebhooksPage(props: PageProps<"/admin/w/[slug]/webhooks">) {
  const { slug } = await props.params;
  const session = await requireAction("webhooks:manage", slug);
  const endpoints = await tenantDb(adminTenantContext(session), (db) =>
    db.webhookEndpoint.findMany({
      where: { workspaceId: session.workspaceId },
      orderBy: { url: "asc" },
      include: { _count: { select: { deliveries: true } } },
    }),
  );

  return (
    <AdminShell session={session}>
      <div className="tf-page-head">
        <div>
          <h1>Webhooks</h1>
          <p className="tf-page-sub">Adresses de réception qui reçoivent chaque réponse, signée, dès son envoi.</p>
        </div>
      </div>
      <WebhooksPanel
        workspaceSlug={slug}
        endpoints={endpoints.map((e) => ({ id: e.id, url: e.url, enabled: e.enabled, deliveries: e._count.deliveries }))}
      />
    </AdminShell>
  );
}
