import type { NextRequest } from "next/server";
import { publishFormDraft } from "@/lib/form-commands";
import { apiJson } from "../../../lib";
import { managedForm } from "../../../serialize";
import { apiWrite, requiredText, requireFormBySlug } from "../../../write";

// Publie le brouillon désigné : nouvelle version figée, formulaire en ligne. `draftId` est exigé pour
// ne jamais publier un autre brouillon que celui que l'appelant a lu ou écrit.
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, ctx: RouteContext<"/api/v1/forms/[slug]/publish">) {
  const { slug } = await ctx.params;
  return apiWrite(req, { scope: "forms:publish", fields: ["draftId"] }, async ({ auth, db, body, audit }) => {
    const draftId = requiredText(body, "draftId");
    const form = await requireFormBySlug(db, slug);
    const version = await publishFormDraft(db, auth.ctx, form.id, draftId);
    await audit("form.publish", form.id);
    return apiJson({ data: { ...managedForm(await requireFormBySlug(db, slug)), version: version.version } });
  });
}
