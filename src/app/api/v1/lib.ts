// Aides partagées des routes `/api/v1` : enveloppe de réponse non cacheable et pagination
// (page 1-indexée, limite plafonnée à 100 par page — ADR 0001 §7).

export const MAX_PAGE_LIMIT = 100;

export function apiJson(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export function parsePage(value: string | null): number {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

export function parseLimit(value: string | null): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) return MAX_PAGE_LIMIT;
  return Math.min(n, MAX_PAGE_LIMIT);
}

export type Pagination = { page: number; limit: number; total: number; hasMore: boolean };
