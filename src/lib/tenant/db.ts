// Couche d'accès obligatoire aux données à tenant (ADR 0001 §6.1) : `tenantDb(ctx, fn)` exécute
// `fn` dans une transaction interactive qui pose `set_config('app.workspace_id', …, true)` — la
// RLS FORCE de M3 ne laisse alors voir que les lignes de l'espace — puis applique la couche
// applicative (`scopedArgs`) sur les modèles à tenant.
//
// Deux couches complémentaires (ADR 0001 §2.4) :
// - applicative : la clause `workspaceId` est ajoutée au `where` (lecture/comptage/suppression) et
//   imposée dans les créations ; les écritures croisées et imbriquées sont refusées. Elle protège
//   aussi quand la RLS est contournée (connexion propriétaire en self-hosted, BYPASSRLS).
// - RLS PostgreSQL (M3) : le rôle applicatif non propriétaire ne voit que `app.workspace_id`, posée
//   ici par transaction interactive. Sans cette variable, `current_setting(…, true)` vaut NULL et
//   aucune ligne n'est visible (échec fermé).
//
// Le client brut `db` n'est plus importé par les routes ni par les modules métier (règle ESLint
// `no-restricted-imports`) ; il reste réservé à `src/lib/tenant/`, aux migrations et au cron.

import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { scopedArgs, TENANT_MODELS } from "./scope";
import type { TenantContext } from "./types";

// Client de transaction tel que reçu par le callback de `tenantDb` : les modèles à tenant sont
// scopés (couche applicative) et la transaction a posé `app.workspace_id` (couche RLS).
export type TenantTx = Prisma.TransactionClient;

// Extension applicative du client pour un contexte donné : chaque opération sur un modèle à tenant
// reçoit l'espace de la requête (voir `scope.ts`). Créée par appel — le contexte varie à chaque
// requête —, l'extension s'applique aussi aux transactions interactives démarrées sur ce client.
function scopedFor(ctx: TenantContext) {
  return db.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (TENANT_MODELS.has(model as string)) {
            scopedArgs(model as string, operation, args as unknown as Record<string, unknown>, ctx);
          }
          return query(args);
        },
      },
    },
  });
}

// Accès à tenant : exécute `fn(db)` dans une transaction interactive où `app.workspace_id` est
// posée (RLS FORCE) et où les modèles à tenant sont scopés (couche applicative). `set_config(…,
// true)` est locale à la transaction : la variable est retirée au COMMIT/ROLLBACK, jamais persistée.
export async function tenantDb<T>(ctx: TenantContext, fn: (db: TenantTx) => Promise<T>): Promise<T> {
  const scoped = scopedFor(ctx);
  return scoped.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.workspace_id', ${ctx.workspaceId}, true)`;
    return fn(tx as unknown as TenantTx);
  });
}

// Sonde de santé (GET /api/health) : une requête brute sans espace ni scope — aucune donnée à
// isoler. Évite d'importer `db` dans la route (règle ESLint).
export async function dbPing(): Promise<void> {
  await db.$queryRaw`SELECT 1`;
}
