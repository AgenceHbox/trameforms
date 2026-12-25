import type { NextRequest } from "next/server";
import { getPublicTenantContext, requestHost } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";
import { publicFrameAncestors, widgetFrameResponse } from "@/lib/widgets/frame";
import { widgetVersionForFrame } from "@/lib/widgets/library-store";

// Cadre isolé d'un widget de bibliothèque sur les pages publiques (ADR 0003). Ne sert qu'une version
// activée, de l'espace désigné par l'hôte : un brouillon ou le widget d'un autre espace répond 404.
// Une version activée ne change plus : cinq minutes de cache, dans le navigateur du visiteur seulement.

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, ctx: RouteContext<"/widget-frame/[versionId]">) {
  const { versionId } = await ctx.params;
  const tenantCtx = await getPublicTenantContext(requestHost(req.headers));
  const version = await tenantDb(tenantCtx, (db) => widgetVersionForFrame(db, tenantCtx.workspaceId, versionId, false));
  return widgetFrameResponse(version, {
    frameAncestors: publicFrameAncestors(process.env.EMBED_ALLOWED_ORIGINS),
    cacheControl: "private, max-age=300",
  });
}
