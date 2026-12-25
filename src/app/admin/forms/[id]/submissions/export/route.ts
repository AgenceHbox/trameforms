import type { NextRequest } from "next/server";
import { notFound } from "next/navigation";
import { requireAction } from "@/lib/admin-dal";
import { buildSubmissionFilter, cellValue, displayData, displayRules, failedWebhookDeliveriesFilter, responseQuestions, selectedColumns, parseDateRange, submissionsToCsv, responseTransmission } from "@/lib/submissions-view";
import { adminTenantContext } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";

// Export CSV de l'écran des réponses (G6) : toutes les réponses qui correspondent à la recherche et
// au filtre de dates courants, sans pagination. Réservé aux rôles « submissions:export » (la liste des
// réponses est, elle, visible de tout rôle « submissions:read »).

export const dynamic = "force-dynamic";

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export async function GET(req: NextRequest, ctx: RouteContext<"/admin/forms/[id]/submissions/export"> & { params: Promise<{ slug?: string }> }) {
  const { id, slug } = await ctx.params;
  const session = await requireAction("submissions:export", slug);
  const tenantCtx = adminTenantContext(session);
  const sp = req.nextUrl.searchParams;
  const q = first(sp.get("q") ?? undefined);
  const du = first(sp.get("du") ?? undefined);
  const au = first(sp.get("au") ?? undefined);

  const form = await tenantDb(tenantCtx, (db) =>
    db.form.findUnique({
      where: { id },
      select: { id: true, slug: true, versions: { where: { publishedAt: { not: null } }, orderBy: { version: "desc" }, select: { id: true, schema: true } } },
    }),
  );
  if (!form) notFound();

  const questions = responseQuestions(form.versions);
  // Champs exclus et libellés des choix : ceux de la version à laquelle on a répondu.
  const rules = new Map(form.versions.map((version) => [version.id, displayRules(version.schema)]));
  const columns = selectedColumns(questions, sp.getAll("col"));

  const range = parseDateRange(du, au);
  if (!range.ok) return new Response(range.error, { status: 400 });
  const filter = buildSubmissionFilter(questions, q, range.range, rules);
  const failedOnly = sp.get("transmission") === "failed";
  if (failedOnly) filter.deliveries = failedWebhookDeliveriesFilter();

  const submissions = await tenantDb(tenantCtx, (db) =>
    db.submission.findMany({
      where: { ...filter, formId: id },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      // `kind` est sélectionné : responseTransmission distingue webhooks et e-mails (V2.1).
      include: { deliveries: { select: { kind: true, status: true, attempts: true } } },
    }),
  );

  const csv = submissionsToCsv(
    submissions.map((submission) => {
      // Un fichier de données : la réponse d'un widget y reste telle qu'elle a été envoyée.
      const data = displayData(submission.data, rules.get(submission.formVersionId), "raw");
      return {
        receivedAt: submission.createdAt,
        transmission: responseTransmission(submission.deliveries).label,
        values: Object.fromEntries(columns.map((c) => [c.key, cellValue(data, c.key)])),
      };
    }),
    columns,
  );

  return new Response(csv, {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="reponses-${form.slug}.csv"`,
    },
  });
}
