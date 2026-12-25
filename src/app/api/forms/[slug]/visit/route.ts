import type { NextRequest } from "next/server";
import { recordVisit, visitPosition } from "@/lib/form-visits";
import { hashIp } from "@/lib/ip";
import { createRateLimiter } from "@/lib/rate-limit";
import { getPublicTenantContext, requestHost } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";

// Suivi des visites d'un formulaire public (tableau de bord, I6) : un « démarrage » par visiteur
// (clé opaque générée par le navigateur, aucune donnée personnelle), la page la plus loin atteinte et
// l'envoi éventuel. Route publique et idempotente (204) : jamais d'erreur remontée au visiteur,
// limitation par empreinte d'IP pour ne pas devenir un vecteur de charge.

const limiter = createRateLimiter({ limit: 120, windowMs: 60_000 });

export async function POST(req: NextRequest, ctx: RouteContext<"/api/forms/[slug]/visit">) {
  const { slug } = await ctx.params;
  if (!limiter(hashIp(req.headers) ?? "inconnue")) return new Response(null, { status: 429 });
  const visit = visitPosition(await req.json().catch(() => null));
  if (!visit) return new Response(null, { status: 400 });

  const tenant = await getPublicTenantContext(requestHost(req.headers));
  const found = await tenantDb(tenant, async (db) => {
    const form = await db.form.findFirst({ where: { slug, status: "PUBLISHED" }, select: { id: true } });
    if (!form) return false;
    await recordVisit(db, tenant.workspaceId, form.id, visit, false);
    return true;
  });
  return new Response(null, { status: found ? 204 : 404 });
}
