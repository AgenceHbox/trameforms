import type { NextRequest } from "next/server";
import { formClosure, getPublishedForm } from "@/lib/forms";
import { hashIp } from "@/lib/ip";
import type { FormioSchema } from "@/lib/jotform/import";
import { sanitizeDraftData } from "@/lib/prefill";
import { createDraft, DraftExpiredError, findValidDraft } from "@/lib/respondent-drafts";
import { createRateLimiter } from "@/lib/rate-limit";
import { getPublicTenantContext, requestHost } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";

// Brouillons répondants « Reprendre plus tard » (V2.2) :
// - POST : enregistre la saisie en cours, renvoie le jeton du lien de reprise (`?draft=<jeton>`) ;
// - GET ?token=… : renvoie la saisie enregistrée, UNIQUEMENT pour le formulaire de l'URL et
//   l'espace de l'hôte (le jeton d'un autre formulaire ou espace ne correspond à aucune ligne).
// Les données sont filtrées sur les champs autorisés du schéma publié (jamais de champ
// fichier/caché/mot de passe/signature). Le jeton est signé à TTL court ; les brouillons expirés
// sont purgés par le cron POST /api/outbox/run.

const MAX_BODY_BYTES = 256_000;
// 30 brouillons par IP et par 10 minutes : une sauvegarde par clic « Reprendre plus tard », pas un robot.
const allowSave = createRateLimiter({ limit: 30, windowMs: 10 * 60_000 });
// 120 lectures par IP et par minute : la reprise à l'ouverture de la page.
const allowRead = createRateLimiter({ limit: 120, windowMs: 60_000 });

export async function POST(req: NextRequest, ctx: RouteContext<"/api/forms/[slug]/drafts">) {
  const { slug } = await ctx.params;
  if (!allowSave(hashIp(req.headers) ?? "inconnue")) {
    return Response.json({ error: "Trop de sauvegardes, réessayez dans quelques minutes." }, { status: 429 });
  }

  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) return Response.json({ error: "Brouillon trop volumineux" }, { status: 413 });
  let body: { data?: unknown };
  try {
    body = JSON.parse(text);
  } catch {
    return Response.json({ error: "Corps JSON invalide" }, { status: 400 });
  }

  const tenantCtx = await getPublicTenantContext(requestHost(req.headers));
  const published = await tenantDb(tenantCtx, (db) => getPublishedForm(db, slug));
  if (!published) return Response.json({ error: "Formulaire introuvable" }, { status: 404 });
  const { form, version } = published;

  // Un formulaire fermé n'accepte plus de saisie à sauvegarder.
  const closure = formClosure(form, form._count.submissions);
  if (closure.closed) return Response.json({ error: "Ce formulaire est fermé." }, { status: 410 });

  // Filtre serveur : seules les clés autorisées du schéma publié partent en base.
  const schema = version.schema as FormioSchema;
  const data = sanitizeDraftData(schema, body.data);

  const draft = await tenantDb(tenantCtx, (db) =>
    createDraft(db, { formId: form.id, workspaceId: tenantCtx.workspaceId, data }),
  );
  return Response.json({ token: draft.token, expiresAt: draft.expiresAt }, { status: 201 });
}

export async function GET(req: NextRequest, ctx: RouteContext<"/api/forms/[slug]/drafts">) {
  const { slug } = await ctx.params;
  if (!allowRead(hashIp(req.headers) ?? "inconnue")) {
    return Response.json({ error: "Trop de requêtes, réessayez dans un instant." }, { status: 429 });
  }
  const token = req.nextUrl.searchParams.get("token");
  if (!token || token.length > 4_096) return Response.json({ error: "Jeton manquant" }, { status: 400 });

  const tenantCtx = await getPublicTenantContext(requestHost(req.headers));
  const published = await tenantDb(tenantCtx, (db) => getPublishedForm(db, slug));
  if (!published) return Response.json({ error: "Formulaire introuvable" }, { status: 404 });

  try {
    const draft = await tenantDb(tenantCtx, (db) => findValidDraft(db, { formId: published.form.id, token }));
    if (!draft) return Response.json({ error: "Brouillon introuvable" }, { status: 404 });
    return Response.json({ data: draft.data, expiresAt: draft.expiresAt }, { status: 200 });
  } catch (error) {
    if (error instanceof DraftExpiredError) {
      return Response.json({ error: "Ce brouillon a expiré, recommencez le formulaire." }, { status: 410 });
    }
    throw error;
  }
}
