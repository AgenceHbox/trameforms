import type { NextRequest } from "next/server";
import { apiJson, parseLimit, parsePage, type Pagination } from "../lib";
import { DELIVERY_SELECT, publicDelivery } from "../serialize";
import { apiError, apiManageRead } from "../write";

// Transmissions des réponses (webhook, CRM, e-mails), pour retrouver celles à relancer.
export const dynamic = "force-dynamic";

const STATUSES = { failed: "FAILED", pending: "PENDING", delivered: "DELIVERED" } as const;

export async function GET(req: NextRequest) {
  return apiManageRead(req, "deliveries:retry", async (db) => {
    const params = req.nextUrl.searchParams;
    const status = params.get("status") ?? "failed";
    if (!Object.hasOwn(STATUSES, status)) {
      return apiError("invalid_field", `« status » doit valoir ${Object.keys(STATUSES).join(", ")}.`, 400);
    }
    const slug = params.get("form");
    const page = parsePage(params.get("page"));
    const limit = parseLimit(params.get("limit"));
    const where = {
      status: STATUSES[status as keyof typeof STATUSES],
      ...(slug ? { submission: { form: { slug } } } : {}),
    };
    const deliveries = await db.delivery.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
      select: DELIVERY_SELECT,
    });
    const total = await db.delivery.count({ where });
    const pagination: Pagination = { page, limit, total, hasMore: page * limit < total };
    return apiJson({ data: deliveries.map(publicDelivery), pagination });
  });
}
