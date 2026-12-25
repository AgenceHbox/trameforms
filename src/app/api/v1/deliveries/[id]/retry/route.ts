import type { NextRequest } from "next/server";
import { retryFailedDelivery } from "@/lib/form-commands";
import { apiJson } from "../../../lib";
import { DELIVERY_SELECT, publicDelivery } from "../../../serialize";
import { apiError, apiWrite } from "../../../write";

// Relance une transmission en échec : elle repart dans la file avec la même clé d'idempotence, le
// prochain passage du cron l'envoie. L'API ne transmet rien elle-même.
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, ctx: RouteContext<"/api/v1/deliveries/[id]/retry">) {
  const { id } = await ctx.params;
  return apiWrite(req, { scope: "deliveries:retry", fields: [] }, async ({ db, audit }) => {
    const retried = await retryFailedDelivery(db, { id });
    const delivery = await db.delivery.findUnique({ where: { id }, select: DELIVERY_SELECT });
    if (!delivery) return apiError("not_found", "Transmission introuvable.", 404);
    if (!retried) return apiError("not_failed", "Cette transmission n'est pas en échec : rien à relancer.", 409);
    await audit("delivery.retry", id);
    return apiJson({ data: publicDelivery(delivery) }, 202);
  });
}
