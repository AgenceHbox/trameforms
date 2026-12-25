import { requireAction } from "@/lib/admin-dal";
import { adminTenantContext } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";
import AdminShell from "../../../shell";
import DomainsPanel from "./DomainsPanel";

export const dynamic = "force-dynamic";

export const metadata = { title: "Domaines" };

export default async function DomainsPage(props: PageProps<"/admin/w/[slug]/domains">) {
  const { slug } = await props.params;
  const session = await requireAction("domains:manage", slug);
  const domains = await tenantDb(adminTenantContext(session), (db) =>
    db.workspaceDomain.findMany({ where: { workspaceId: session.workspaceId }, orderBy: { hostname: "asc" } }),
  );

  return (
    <AdminShell session={session}>
      <div className="tf-page-head">
        <div>
          <h1>Domaines</h1>
          <p className="tf-page-sub">Publiez vos formulaires sous votre propre nom de domaine.</p>
        </div>
      </div>
      <DomainsPanel
        workspaceSlug={slug}
        domains={domains.map((d) => ({ id: d.id, hostname: d.hostname, verifiedAt: d.verifiedAt, verifyToken: d.verifyToken }))}
      />
    </AdminShell>
  );
}
