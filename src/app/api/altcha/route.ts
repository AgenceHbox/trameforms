import type { NextRequest } from "next/server";
import { newChallenge } from "@/lib/altcha";
import { getPublicTenantContext, requestHost } from "@/lib/tenant/context";

// ?purpose=upload : défi léger exigé par POST /api/uploads (un par fichier).
// L'espace est résolu par l'hôte comme dans les autres routes publiques (ADR 0001 §5) et signé dans
// le défi : en saas, un défi obtenu sur l'hôte de A est refusé sur celui de B.
export async function GET(req: NextRequest) {
  const purpose = req.nextUrl.searchParams.get("purpose") === "upload" ? "upload" : "submit";
  const ctx = await getPublicTenantContext(requestHost(req.headers));
  return Response.json(await newChallenge(ctx, purpose), { headers: { "Cache-Control": "no-store" } });
}
