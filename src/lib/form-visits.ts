import { randomUUID } from "node:crypto";
import { getMode } from "./mode";
import { listActiveWorkspaceIds } from "./tenant/context";
import { tenantDb, type TenantTx } from "./tenant/db";
import { systemContext } from "./tenant/types";

// Les visites ne servent qu'au taux de complétion et aux abandons par page : on les garde 90 jours.
export const FORM_VISIT_RETENTION_DAYS = 90;

export function visitPosition(body: unknown) {
  if (!body || typeof body !== "object") return null;
  const { visitorKey, pageIndex, pageCount } = body as Record<string, unknown>;
  if (typeof visitorKey !== "string" || !/^[a-z0-9-]{8,64}$/i.test(visitorKey)
    || typeof pageCount !== "number" || !Number.isInteger(pageCount) || pageCount < 1 || pageCount > 1000
    || typeof pageIndex !== "number" || !Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= pageCount) return null;
  return { visitorKey, pageIndex, pageCount };
}

export async function recordVisit(db: TenantTx, workspaceId: string, formId: string,
  visit: NonNullable<ReturnType<typeof visitPosition>>, submitted: boolean) {
  // Les changements de page peuvent arriver dans le désordre, y compris après l'envoi.
  await db.$executeRaw`
    INSERT INTO "FormVisit" ("id", "workspaceId", "formId", "visitorKey", "maxPage", "pageCount", "submitted", "updatedAt")
    VALUES (${randomUUID()}, ${workspaceId}, ${formId}, ${visit.visitorKey}, ${visit.pageIndex}, ${visit.pageCount}, ${submitted}, NOW())
    ON CONFLICT ("workspaceId", "formId", "visitorKey") DO UPDATE SET
      "maxPage" = GREATEST("FormVisit"."maxPage", EXCLUDED."maxPage"),
      "pageCount" = GREATEST("FormVisit"."pageCount", EXCLUDED."pageCount"),
      "submitted" = "FormVisit"."submitted" OR EXCLUDED."submitted", "updatedAt" = NOW()
  `;
}

export function formVisitCutoff(now: Date = new Date()) {
  return new Date(now.getTime() - FORM_VISIT_RETENTION_DAYS * 24 * 3_600_000);
}

export async function purgeFormVisits(db: TenantTx, now: Date = new Date()) {
  return (await db.$executeRaw`DELETE FROM "FormVisit" WHERE "createdAt" < ${formVisitCutoff(now)}`);
}

// Appelée par le cron (POST /api/outbox/run), par espace, comme la purge des pièces orphelines.
export async function purgeFormVisitsAll(now: Date = new Date()): Promise<number> {
  const mode = getMode();
  let purged = 0;
  for (const workspaceId of await listActiveWorkspaceIds({ includeDeleting: true })) {
    purged += await tenantDb(systemContext(workspaceId, mode), (db) => purgeFormVisits(db, now));
  }
  return purged;
}

// La statistique ne doit jamais faire échouer l'envoi : toute erreur est journalisée puis ignorée.
export async function recordVisitSafely(run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    console.error("Suivi de visite ignoré :", (error as { code?: unknown })?.code ?? "UNKNOWN");
  }
}
