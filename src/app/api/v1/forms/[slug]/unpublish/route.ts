import type { NextRequest } from "next/server";
import { archiveForm, FormCommandError } from "@/lib/form-commands";
import { apiJson } from "../../../lib";
import { managedForm } from "../../../serialize";
import { apiWrite, requireFormBySlug } from "../../../write";

// Dépublie : même geste que « Archiver » dans l'administration. La page publique répond 404, les
// versions et les réponses sont conservées. Répéter l'appel est sans effet.
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, ctx: RouteContext<"/api/v1/forms/[slug]/unpublish">) {
  const { slug } = await ctx.params;
  return apiWrite(req, { scope: "forms:publish", fields: [] }, async ({ db, audit }) => {
    const form = await requireFormBySlug(db, slug);
    if (form.status === "DRAFT") throw new FormCommandError("not_published", "Ce formulaire n'est pas en ligne.");
    if (form.status === "PUBLISHED") {
      await archiveForm(db, form.id);
      await audit("form.unpublish", form.id);
    }
    return apiJson({ data: managedForm(await requireFormBySlug(db, slug)) });
  });
}
