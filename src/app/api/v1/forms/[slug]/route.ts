import type { NextRequest } from "next/server";
import { renameForm } from "@/lib/form-commands";
import { getPublishedForm } from "@/lib/forms";
import { authenticateApiKey } from "@/lib/tenant/api-auth";
import { tenantDb } from "@/lib/tenant/db";
import { apiJson } from "../../lib";
import { managedForm, type PublicFormDetail } from "../../serialize";
import { apiWrite, requiredText, requireFormBySlug } from "../../write";

// Formulaire publié (schéma de la dernière version) de l'espace désigné par la clé.
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, ctx: RouteContext<"/api/v1/forms/[slug]">) {
  const { slug } = await ctx.params;
  const auth = await authenticateApiKey(req.headers, { requiredScope: "forms:read" });
  if (!auth.ok) return apiJson({ error: auth.error }, auth.status);

  const published = await tenantDb(auth.ctx, (db) => getPublishedForm(db, slug));
  if (!published) return apiJson({ error: "Formulaire introuvable." }, 404);

  const data: PublicFormDetail = {
    slug: published.form.slug,
    title: published.form.title,
    version: published.version.version,
    schema: published.version.schema,
    updatedAt: published.form.updatedAt.toISOString(),
  };
  return apiJson({ data });
}

// Renomme le formulaire. Seul le titre change : le lien est définitif, le schéma passe par le
// brouillon (`/draft`), l'état par `/publish`, `/unpublish` et `/restore`.
export async function PATCH(req: NextRequest, ctx: RouteContext<"/api/v1/forms/[slug]">) {
  const { slug } = await ctx.params;
  return apiWrite(req, { scope: "forms:write", fields: ["title"] }, async ({ db, body, audit }) => {
    const title = requiredText(body, "title");
    const form = await renameForm(db, (await requireFormBySlug(db, slug)).id, title);
    await audit("form.rename", form.id);
    return apiJson({ data: managedForm(form) });
  });
}
