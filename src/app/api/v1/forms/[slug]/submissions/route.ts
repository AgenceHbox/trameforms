import type { NextRequest } from "next/server";
import { getPublishedForm } from "@/lib/forms";
import { authenticateApiKey } from "@/lib/tenant/api-auth";
import { tenantDb } from "@/lib/tenant/db";
import { publicBaseUrl } from "@/lib/uploads";
import { apiJson, parseLimit, parsePage, type Pagination } from "../../../lib";
import { publicSubmission } from "../../../serialize";

// Soumissions d'un formulaire, liste paginée triée par date décroissante (ADR 0001 §7, lecture seule).
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, ctx: RouteContext<"/api/v1/forms/[slug]/submissions">) {
  const { slug } = await ctx.params;
  const auth = await authenticateApiKey(req.headers, { requiredScope: "submissions:read" });
  if (!auth.ok) return apiJson({ error: auth.error }, auth.status);

  const page = parsePage(req.nextUrl.searchParams.get("page"));
  const limit = parseLimit(req.nextUrl.searchParams.get("limit"));
  const base = publicBaseUrl(req.nextUrl.origin);

  const result = await tenantDb(auth.ctx, async (db) => {
    const published = await getPublishedForm(db, slug);
    if (!published) return { found: false as const };

    const [submissions, total] = await Promise.all([
      db.submission.findMany({
        where: { formId: published.form.id },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        select: { id: true, externalId: true, createdAt: true, data: true },
      }),
      db.submission.count({ where: { formId: published.form.id } }),
    ]);

    const ids = submissions.map((submission) => submission.id);
    const attachmentRows = ids.length
      ? await db.attachment.findMany({
          where: { submissionId: { in: ids } },
          select: { submissionId: true, storageKey: true, fileName: true, mimeType: true, sizeBytes: true },
          orderBy: { createdAt: "asc" },
        })
      : [];
    const bySubmission = new Map<string, typeof attachmentRows>();
    for (const row of attachmentRows) {
      if (row.submissionId == null) continue;
      const list = bySubmission.get(row.submissionId);
      if (list) list.push(row);
      else bySubmission.set(row.submissionId, [row]);
    }

    return {
      found: true as const,
      items: submissions.map((submission) => publicSubmission(base, published.form, submission, bySubmission.get(submission.id) ?? [])),
      total,
    };
  });

  if (!result.found) return apiJson({ error: "Formulaire introuvable." }, 404);

  const pagination: Pagination = { page, limit, total: result.total, hasMore: page * limit < result.total };
  return apiJson({ data: result.items, pagination });
}
