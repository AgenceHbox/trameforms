import type { NextRequest } from "next/server";
import { requireAction } from "@/lib/admin-dal";
import { adminTenantContext } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";
import { widgetFrameResponse } from "@/lib/widgets/frame";
import { widgetVersionForFrame } from "@/lib/widgets/library-store";

// Cadre isolé pour les aperçus de l'administration (ADR 0003) : même isolation que la route publique,
// mais réservé aux membres de l'espace, brouillons compris, et jamais mis en cache.

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, ctx: RouteContext<"/admin/widget-frame/[versionId]"> & { params: Promise<{ slug?: string }> }) {
  const { versionId, slug } = await ctx.params;
  const session = await requireAction("widgets:read", slug);
  const tenantCtx = adminTenantContext(session);
  const version = await tenantDb(tenantCtx, (db) => widgetVersionForFrame(db, tenantCtx.workspaceId, versionId, true));
  return widgetFrameResponse(version, { frameAncestors: "'self'", cacheControl: "no-store" });
}
