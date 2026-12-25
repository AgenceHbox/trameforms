import type { NextRequest } from "next/server";
import { saveFormMapping } from "@/lib/form-commands";
import { apiJson } from "../../../lib";
import { apiError, apiManageRead, apiWrite, requireFormBySlug } from "../../../write";

// Correspondances entre les questions et les champs du CRM. Réglage du formulaire, pas une version :
// il s'applique aux prochaines réponses, chaque livraison déjà créée garde son instantané.
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, ctx: RouteContext<"/api/v1/forms/[slug]/mapping">) {
  const { slug } = await ctx.params;
  return apiManageRead(req, "forms:write", async (db) => {
    const form = await requireFormBySlug(db, slug);
    return apiJson({ data: { slug: form.slug, mapping: form.crmMapping, revision: form.crmMappingRevision } });
  });
}

// `mapping: null` retire les correspondances ; l'oublier est une erreur, pas un effacement.
export async function PUT(req: NextRequest, ctx: RouteContext<"/api/v1/forms/[slug]/mapping">) {
  const { slug } = await ctx.params;
  return apiWrite(req, { scope: "forms:write", fields: ["mapping"] }, async ({ db, body, audit }) => {
    const { mapping } = body;
    if (mapping === undefined || (mapping !== null && typeof mapping !== "object")) {
      return apiError("invalid_field", "« mapping » doit être un objet, ou null pour retirer les correspondances.", 400);
    }
    const form = await requireFormBySlug(db, slug);
    const saved = await saveFormMapping(db, form.id, mapping === null ? "" : JSON.stringify(mapping));
    await audit("form.mapping", form.id);
    return apiJson({ data: { slug: form.slug, ...saved } });
  });
}
