// Filtres du journal d'audit (ADR 0001 §12) : transforme les paramètres d'URL en filtre Prisma,
// TOUJOURS borné à l'espace courant (`workspaceId` fixé côté serveur, jamais lu de l'URL).

import type { Prisma } from "@/generated/prisma/client";

export const AUDIT_PAGE_SIZE = 100;
// Borne haute de la pagination : `?page=99999999999999999999` ne doit pas produire un `skip`
// démesuré (erreur 500 côté Prisma). 100 000 pages × 100 lignes = 10 M d'entrées, au-delà du
// volume plausible d'un journal d'audit d'espace.
export const MAX_AUDIT_PAGE = 100_000;

export type RawSearchParams = Record<string, string | string[] | undefined>;

export interface AuditFilters {
  action: string;
  actorType: string;
  targetId: string;
  // Dates au format AAAA-MM-JJ (vide si absente ou invalide).
  startDate: string;
  endDate: string;
  page: number;
  // Présent si le filtre est inutilisable (la page l'affiche, sans rediriger).
  error?: "date_invalid";
  where: Prisma.AuditLogWhereInput;
}

// Une valeur d'URL répétée (`?a=1&a=2`) donne un tableau : on retient la première.
function first(value: string | string[] | undefined): string {
  const v = Array.isArray(value) ? value[0] : value;
  return (v ?? "").trim();
}

// AAAA-MM-JJ strict et date réelle ; sinon chaîne vide.
function parseDay(value: string): { text: string; start: Date; end: Date } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const start = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(start.getTime()) || start.toISOString().slice(0, 10) !== value) return null;
  // Borne de fin incluse : toute la journée UTC.
  const end = new Date(`${value}T23:59:59.999Z`);
  return { text: value, start, end };
}

export function parseAuditFilters(workspaceId: string, params: RawSearchParams): AuditFilters {
  const action = first(params.action);
  const actorType = first(params.actorType);
  const targetId = first(params.targetId);
  const start = parseDay(first(params.startDate));
  const end = parseDay(first(params.endDate));
  const pageNumber = Number.parseInt(first(params.page), 10);
  const page = Number.isFinite(pageNumber) && pageNumber >= 1 ? Math.min(pageNumber, MAX_AUDIT_PAGE) : 1;

  const where: Prisma.AuditLogWhereInput = { workspaceId };
  if (action) where.action = { contains: action, mode: "insensitive" };
  if (actorType) where.actorType = actorType;
  if (targetId) where.targetId = { contains: targetId, mode: "insensitive" };

  let error: AuditFilters["error"];
  if (start && end && start.start.getTime() > end.start.getTime()) {
    error = "date_invalid";
  } else if (start || end) {
    where.createdAt = { ...(start ? { gte: start.start } : {}), ...(end ? { lte: end.end } : {}) };
  }

  return {
    action,
    actorType,
    targetId,
    startDate: start?.text ?? "",
    endDate: end?.text ?? "",
    page,
    error,
    where,
  };
}
