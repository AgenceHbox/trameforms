import type { NextRequest } from "next/server";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin-dal";
import { abandonFunnel, completionByWindow, medianFillSeconds, statsToCsv, wizardPageTitles } from "@/lib/dashboard";
import { FORM_VISIT_RETENTION_DAYS, formVisitCutoff } from "@/lib/form-visits";
import { adminTenantContext } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";

// Export CSV du tableau de bord (V2.4) : statistiques AGRÉGÉES uniquement (fenêtres 7/30/90 j,
// entonnoir par page, temps médian de remplissage) — aucune donnée personnelle : pas de ligne par
// visiteur, pas de visitorKey, pas d'horodatage individuel. Même visibilité que la page du tableau
// de bord (session admin requise), les données exportées restant des compteurs sans PII.

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, ctx: RouteContext<"/admin/forms/[id]/dashboard/export"> & { params: Promise<{ slug?: string }> }) {
  const { id, slug } = await ctx.params;
  const session = await requireAdmin(slug);
  const tenantCtx = adminTenantContext(session);

  const form = await tenantDb(tenantCtx, (db) =>
    db.form.findUnique({
      where: { id },
      select: { id: true, slug: true, title: true, versions: { where: { publishedAt: { not: null } }, orderBy: { version: "desc" }, take: 1, select: { schema: true } } },
    }),
  );
  if (!form) notFound();

  // Toute la rétention des visites (90 j) : les fenêtres 7/30/90 en sont des vues agrégées.
  const { now, visits } = await tenantDb(tenantCtx, async (db) => {
    const now = new Date();
    const visits = await db.formVisit.findMany({
      where: { formId: id, createdAt: { gte: formVisitCutoff(now) } },
      select: { maxPage: true, pageCount: true, submitted: true, createdAt: true, updatedAt: true },
    });
    return { now, visits };
  });

  const schema = (form.versions[0]?.schema ?? { components: [] }) as object;
  const csv = statsToCsv({
    formTitle: form.title,
    generatedAt: now,
    retentionDays: FORM_VISIT_RETENTION_DAYS,
    windows: completionByWindow(visits, now),
    funnel: abandonFunnel(visits, wizardPageTitles(schema)),
    medianFillSeconds: medianFillSeconds(visits),
  });

  return new Response(csv, {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="stats-${form.slug}.csv"`,
    },
  });
}
