import type { NextRequest } from "next/server";
import { authenticateApiKey } from "@/lib/tenant/api-auth";
import { tenantDb } from "@/lib/tenant/db";
import { publicBaseUrl } from "@/lib/uploads";
import { apiJson } from "../../lib";
import { publicSubmission } from "../../serialize";

// Une soumission de l'espace désigné par la clé (ADR 0001 §7, lecture seule). L'identifiant provient
// du client, mais la couche à tenant le re-scope par l'espace : une soumission d'un autre espace
// répond 404, jamais une fuite.
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, ctx: RouteContext<"/api/v1/submissions/[id]">) {
  const { id } = await ctx.params;
  const auth = await authenticateApiKey(req.headers, { requiredScope: "submissions:read" });
  if (!auth.ok) return apiJson({ error: auth.error }, auth.status);

  const base = publicBaseUrl(req.nextUrl.origin);

  const result = await tenantDb(auth.ctx, async (db) => {
    const submission = await db.submission.findUnique({
      where: { id },
      select: {
        id: true,
        externalId: true,
        createdAt: true,
        data: true,
        form: { select: { slug: true, legacyFormId: true } },
      },
    });
    if (!submission) return { found: false as const };

    const attachments = await db.attachment.findMany({
      where: { submissionId: id },
      select: { storageKey: true, fileName: true, mimeType: true, sizeBytes: true },
      orderBy: { createdAt: "asc" },
    });

    return { found: true as const, submission, attachments };
  });

  if (!result.found) return apiJson({ error: "Soumission introuvable." }, 404);

  const { form, ...submission } = result.submission;
  return apiJson({ data: publicSubmission(base, form, submission, result.attachments) });
}
