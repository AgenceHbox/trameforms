import type { NextRequest } from "next/server";
import { reactivateForm } from "@/lib/form-commands";
import { apiJson } from "../../../lib";
import { managedForm } from "../../../serialize";
import { apiWrite, requireFormBySlug } from "../../../write";

// Annule une dépublication : même geste que « Réactiver » dans l'administration. La dernière version
// publiée revient en ligne telle quelle, sans nouvelle version. Répéter l'appel est sans effet.
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, ctx: RouteContext<"/api/v1/forms/[slug]/restore">) {
  const { slug } = await ctx.params;
  return apiWrite(req, { scope: "forms:publish", fields: [] }, async ({ auth, db, audit }) => {
    const form = await requireFormBySlug(db, slug);
    if (form.status === "ARCHIVED") {
      await reactivateForm(db, auth.ctx, form.id);
      await audit("form.restore", form.id);
    }
    return apiJson({ data: managedForm(await requireFormBySlug(db, slug)) });
  });
}
