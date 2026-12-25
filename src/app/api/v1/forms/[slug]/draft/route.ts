import type { NextRequest } from "next/server";
import { saveFormDraft } from "@/lib/form-commands";
import { apiJson } from "../../../lib";
import { managedForm } from "../../../serialize";
import { apiError, apiManageRead, apiWrite, requireFormBySlug, textField } from "../../../write";

// Brouillon d'un formulaire, publié ou non. Une version publiée est figée : la modifier, c'est ouvrir
// un brouillon, qui deviendra une nouvelle version à la publication.
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, ctx: RouteContext<"/api/v1/forms/[slug]/draft">) {
  const { slug } = await ctx.params;
  return apiManageRead(req, "forms:write", async (db) => {
    const form = await requireFormBySlug(db, slug);
    const draft = await db.formVersion.findFirst({ where: { formId: form.id, publishedAt: null } });
    const published = await db.formVersion.findFirst({
      where: { formId: form.id, publishedAt: { not: null } },
      orderBy: { version: "desc" },
    });
    return apiJson({
      data: {
        ...managedForm(form),
        draft: draft && { id: draft.id, version: draft.version, schema: draft.schema },
        // Base de travail quand aucun brouillon n'est ouvert.
        published: published && { version: published.version, schema: published.schema },
      },
    });
  });
}

export async function PUT(req: NextRequest, ctx: RouteContext<"/api/v1/forms/[slug]/draft">) {
  const { slug } = await ctx.params;
  return apiWrite(req, { scope: "forms:write", fields: ["schema", "draftId"] }, async ({ auth, db, body, audit }) => {
    if (body.schema === undefined || body.schema === null) return apiError("invalid_field", "« schema » est requis.", 400);
    const draftId = textField(body, "draftId");
    const form = await requireFormBySlug(db, slug);
    const draft = await saveFormDraft(db, auth.ctx, form.id, { schema: body.schema, draftId });
    await audit("form.draft_save", form.id);
    return apiJson({ data: { ...managedForm(form), draft: { id: draft.id, version: draft.version, schema: draft.schema } } });
  });
}
