import { frenchDateFormat } from "@/lib/date-format";
import { requireAction } from "@/lib/admin-dal";
import { planFor } from "@/lib/plans/demo-plans";
import {
  AUDIT_LOG_RETENTION_DAYS,
  DELIVERY_DELIVERED_RETENTION_DAYS,
  DELIVERY_FAILED_RETENTION_DAYS,
  INVITATION_RETENTION_DAYS,
  IP_HASH_RETENTION_DAYS,
} from "@/lib/retention";
import { adminTenantContext } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";
import AdminShell from "../../../shell";
import DataPanel from "./DataPanel";

export const dynamic = "force-dynamic";

export const metadata = { title: "Données personnelles" };

const SEARCH_LIMIT = 100;
const dateFormat = frenchDateFormat({ dateStyle: "short", timeStyle: "short" });

export default async function WorkspaceDataPage(props: PageProps<"/admin/w/[slug]/data">) {
  const { slug } = await props.params;
  // OWNER/ADMIN uniquement (matrice can() : `submissions:export` est hors VIEWER/EDITOR).
  const session = await requireAction("submissions:export", slug);
  const ctx = adminTenantContext(session);
  const { q: queryParam } = await props.searchParams;
  const query = typeof queryParam === "string" ? queryParam.trim() : "";

  const workspace = await tenantDb(ctx, (db) =>
    db.workspace.findUniqueOrThrow({ where: { id: ctx.workspaceId }, select: { planCode: true, name: true } }),
  );
  const retentionDays = planFor(workspace.planCode).limits.retentionDays;

  // Recherche de réponses par valeur de champ (sous-chaîne dans le JSON de la réponse).
  const results = query
    ? await tenantDb(ctx, (db) =>
        db.submission.findMany({
          where: { data: { string_contains: query } },
          orderBy: { createdAt: "desc" },
          take: SEARCH_LIMIT,
          include: { form: { select: { title: true } } },
        }),
      )
    : [];

  const retention = {
    retentionDays,
    ipHash: IP_HASH_RETENTION_DAYS,
    delivered: DELIVERY_DELIVERED_RETENTION_DAYS,
    failed: DELIVERY_FAILED_RETENTION_DAYS,
    invitations: INVITATION_RETENTION_DAYS,
    audit: AUDIT_LOG_RETENTION_DAYS,
  };

  return (
    <AdminShell session={session}>
      <div className="tf-page-head">
        <div>
          <h1>Données personnelles</h1>
          <p className="tf-page-sub">Durées de conservation, export et effacement à la demande d&rsquo;un répondant.</p>
        </div>
      </div>
      <DataPanel
        workspaceSlug={slug}
        isOwner={session.role === "OWNER"}
        retention={retention}
        query={query}
        results={results.map((submission) => ({
          id: submission.id,
          formTitle: submission.form.title,
          externalId: submission.externalId,
          createdAt: dateFormat.format(submission.createdAt),
        }))}
      />
    </AdminShell>
  );
}
