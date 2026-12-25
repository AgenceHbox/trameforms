import type { NextRequest } from "next/server";
import { closedMessage, formClosure, getPublishedForm } from "@/lib/forms";
import { getPublicTenantContext, requestHost } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";

// Schéma public du formulaire, lu par le moteur de rendu Formio du navigateur.
// Formulaire fermé (date passée ou quota de réponses atteint) : le schéma est remplacé par l'état
// fermé (message, sans renderer ni widget ALTCHA côté client).
export async function GET(req: NextRequest, ctx: RouteContext<"/api/forms/[slug]">) {
  const { slug } = await ctx.params;
  const tenantCtx = await getPublicTenantContext(requestHost(req.headers));
  const published = await tenantDb(tenantCtx, (db) => getPublishedForm(db, slug));
  if (!published) return Response.json({ error: "Formulaire introuvable" }, { status: 404 });

  const closure = formClosure(published.form, published.form._count.submissions);
  if (closure.closed) {
    return Response.json({ closed: true, reason: closure.reason, message: closedMessage(published.form) });
  }

  return Response.json({
    title: published.form.title,
    version: published.version.version,
    schema: published.version.schema,
    closed: false,
  });
}
