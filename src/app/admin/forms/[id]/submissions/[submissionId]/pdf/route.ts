import type { NextRequest } from "next/server";
import { notFound } from "next/navigation";
import { requireAction } from "@/lib/admin-dal";
import { pdfFileName, renderSubmissionPdf, submissionPdfInput } from "@/lib/submission-pdf";
import { adminTenantContext } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";

// PDF récapitulatif d'une réponse (volet 2.3) : téléchargeable depuis la page de la réponse.
// Même contrôle que la lecture de la réponse (`submissions:read`) ; la soumission doit appartenir au
// formulaire de l'URL (pas de consultation croisée). Charte de l'espace (Aurore/Exemple), libellés
// résolus depuis la FormVersion figée, pièces jointes listées par nom. Gotenberg si GOTENBERG_URL
// est défini, sinon générateur interne (aucune dépendance ajoutée).

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, ctx: RouteContext<"/admin/forms/[id]/submissions/[submissionId]/pdf"> & { params: Promise<{ slug?: string }> }) {
  const { id, submissionId, slug } = await ctx.params;
  const session = await requireAction("submissions:read", slug);
  const submission = await tenantDb(adminTenantContext(session), (db) =>
    db.submission.findUnique({
      where: { id: submissionId },
      include: {
        form: { include: { workspace: true } },
        formVersion: { select: { version: true, schema: true } },
        attachments: { orderBy: { createdAt: "asc" } },
      },
    }),
  );
  // La soumission doit appartenir au formulaire de l'URL : pas de consultation croisée.
  if (!submission || submission.formId !== id) notFound();

  const input = submissionPdfInput(submission);
  const pdf = await renderSubmissionPdf(input);

  return new Response(pdf as unknown as BodyInit, {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${pdfFileName(input.formSlug, input.reference)}"`,
    },
  });
}
