// Implémentation SQL réelle des primitives de quotas (ADR 0001 §8.2), injectées dans la logique
// pure de `src/lib/quotas.ts`. Elles s'exécutent DANS la transaction qui crée la ressource (le
// paramètre `tx` est le client de transaction) : un incrément conditionnel annulé par un échec
// ultérieur est annulé avec elle (pas de compteur fantôme).
//
// - « Consommables » (`submissions`, `storage_bytes`) : INSERT … ON CONFLICT DO UPDATE … WHERE
//   value + n <= limite RETURNING value. La branche INSERT ne vérifie pas la limite (la logique pure
//   refuse d'abord une limite consommable < 1) ; aucune ligne retournée → quota atteint.
// - « Dénombrables » (`forms`, `members`, `apiKeys`, `webhookEndpoints`) : pg_advisory_xact_lock
//   (verrou libéré au COMMIT/ROLLBACK), puis comptage dans la même transaction.

import { Prisma } from "@/generated/prisma/client";
import type { QuotaTx } from "../quotas";

// Interface minimale du client de transaction (ou du client `db`) : les deux exposent $queryRaw et
// $executeRaw. Évite une dépendance au type exact de Prisma.TransactionClient.
export type SqlClient = {
  $queryRaw(query: TemplateStringsArray | Prisma.Sql, ...values: unknown[]): Promise<unknown>;
  $executeRaw(query: TemplateStringsArray | Prisma.Sql, ...values: unknown[]): Promise<number>;
};

// Adapte un client SQL (transaction Prisma, y compris celle de `tenantDb`) aux primitives attendues
// par `src/lib/quotas.ts` (`QuotaTx`). Les deux implémentations (`incrementConditional`,
// `countUnderLock`) partagent la MÊME transaction : le verrou et l'incrément sont annulés ensemble
// au ROLLBACK de l'appelant.
export function sqlQuotaTx(tx: SqlClient): QuotaTx {
  return {
    incrementConditional: (args) => incrementConditional(tx, args),
    countUnderLock: (args) => countUnderLock(tx, args),
    release: (args) => releaseConditional(tx, args),
  };
}

// Incrément conditionnel atomique. `limit` = plafond effectif (marge de dépassement incluse) ; en
// self-hosted (non bloquant) la logique pure passe `Infinity`, ce qui désactive la clause WHERE.
// Retourne la nouvelle valeur, ou `null` si la limite serait dépassée.
export async function incrementConditional(
  tx: SqlClient,
  args: { workspaceId: string; metric: string; period: string; by: number; limit: number },
): Promise<number | null> {
  const { workspaceId, metric, period, by, limit } = args;
  const rows = (await tx.$queryRaw(
    Prisma.sql`
    INSERT INTO "UsageCounter" ("workspaceId", "metric", "period", "value")
    VALUES (${workspaceId}, ${metric}, ${period}, ${by})
    ON CONFLICT ("workspaceId", "metric", "period")
    DO UPDATE SET "value" = "UsageCounter"."value" + ${by}
    WHERE "UsageCounter"."value" + ${by} <= ${limit}
    RETURNING "value"
  `,
  )) as { value: bigint }[];
  return rows.length > 0 ? Number(rows[0].value) : null;
}

// Libération d'un compteur consommable, jamais en dessous de zéro : `GREATEST(value - by, 0)`.
// La branche INSERT crée le compteur à 0 (aucune libération ne peut rendre un compteur négatif) ;
// l'incrément et la libération partagent la MÊME transaction que l'écriture qui les motive.
export async function releaseConditional(
  tx: SqlClient,
  args: { workspaceId: string; metric: string; period: string; by: number },
): Promise<number> {
  const { workspaceId, metric, period, by } = args;
  const rows = (await tx.$queryRaw(
    Prisma.sql`
    INSERT INTO "UsageCounter" ("workspaceId", "metric", "period", "value")
    VALUES (${workspaceId}, ${metric}, ${period}, 0)
    ON CONFLICT ("workspaceId", "metric", "period")
    DO UPDATE SET "value" = GREATEST("UsageCounter"."value" - ${by}, 0)
    RETURNING "value"
  `,
  )) as { value: bigint }[];
  return Number(rows[0].value);
}

// Requêtes de comptage par métrique dénombrable. `forms` compte les formulaires non archivés
// (ADR 0001 §8.1) ; les clés et points de terminaison comptent les actifs (révoqués exclus).
const COUNT_SQL: Record<string, (workspaceId: string) => Prisma.Sql> = {
  forms: (w) => Prisma.sql`SELECT count(*)::int AS n FROM "Form" WHERE "workspaceId" = ${w} AND "status" <> 'ARCHIVED'`,
  members: (w) => Prisma.sql`SELECT count(*)::int AS n FROM "Membership" WHERE "workspaceId" = ${w}`,
  apiKeys: (w) => Prisma.sql`SELECT count(*)::int AS n FROM "ApiKey" WHERE "workspaceId" = ${w} AND "revokedAt" IS NULL`,
  webhookEndpoints: (w) => Prisma.sql`SELECT count(*)::int AS n FROM "WebhookEndpoint" WHERE "workspaceId" = ${w}`,
};

// Verrou consultatif + comptage (dénombrable). Le verrou est transactionnel : libéré au commit.
export async function countUnderLock(tx: SqlClient, args: { workspaceId: string; metric: string }): Promise<number> {
  const { workspaceId, metric } = args;
  const countSql = COUNT_SQL[metric];
  if (!countSql) throw new Error(`Métrique dénombrable inconnue : ${metric}`);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${workspaceId} || ':' || ${metric}))`;
  const rows = (await tx.$queryRaw(countSql(workspaceId))) as { n: number }[];
  return rows[0]?.n ?? 0;
}
