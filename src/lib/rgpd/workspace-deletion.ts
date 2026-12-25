// Suppression d'un espace (ADR 0001 §13) : demande par un OWNER, 30 jours de grâce (export et annulation
// possibles), puis purge définitive de cet espace seul.
//
// - Demande : `Workspace.status` passe à DELETING. L'espace se ferme aussitôt (formulaires publics, API,
//   admin et livraisons n'acceptent que ACTIVE) ; seule la page de suppression reste ouverte à l'OWNER.
// - Purge (cron) : fichiers d'abord, puis lignes par lots, chaque lot dans sa transaction. Tout est
//   rejouable : une purge interrompue reprend au passage suivant, sans repère à restaurer.
// - Fin : la ligne `Workspace` et `completedAt` sont écrites dans la même transaction. Un espace n'est
//   donc jamais déclaré effacé alors qu'il en reste quelque chose.
//
// Le journal `AuditLog` de l'espace est effacé avec lui : `WorkspaceDeletion` garde la preuve.

import { getMode } from "../mode";
import { WORKSPACE_DELETION_GRACE_DAYS } from "../retention";
import { tenantDb, type TenantTx } from "../tenant/db";
import { DEFAULT_WORKSPACE_ID, defaultContext, systemContext, type TenantContext } from "../tenant/types";
import { removeFile, removeWorkspaceDirectory, type StorageLayout } from "../uploads";

const DAY_MS = 24 * 3_600_000;
// Lignes supprimées par transaction : reste loin du délai de 5 s des transactions interactives.
export const PURGE_BATCH = 500;

// Demande encore ouverte : ni annulée, ni terminée.
const OPEN = { cancelledAt: null, completedAt: null } as const;

// --- Demande et annulation --------------------------------------------------------------------------

async function isOwner(db: TenantTx, workspaceId: string, userId: string): Promise<boolean> {
  // Même verrou que les changements de membres (src/app/admin/w/actions.ts) : le rôle lu ici ne peut
  // pas être retiré entre la vérification et l'écriture.
  await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${workspaceId} || ':membership'))`;
  const membership = await db.membership.findUnique({ where: { workspaceId_userId: { workspaceId, userId } } });
  return membership?.role === "OWNER";
}

export type DeletionRequestResult =
  | { ok: true; purgeAfter: Date }
  | { ok: false; reason: "default_workspace" | "not_owner" | "not_active" };

export async function requestWorkspaceDeletion(
  db: TenantTx,
  args: { workspaceId: string; userId: string; now?: Date },
): Promise<DeletionRequestResult> {
  const { workspaceId, userId, now = new Date() } = args;
  // L'espace « default » porte l'instance elle-même (résolution self-hosted, liens déjà émis).
  if (workspaceId === DEFAULT_WORKSPACE_ID) return { ok: false, reason: "default_workspace" };
  if (!(await isOwner(db, workspaceId, userId))) return { ok: false, reason: "not_owner" };

  // Écriture conditionnelle : deux demandes simultanées, une seule passe.
  const { count } = await db.workspace.updateMany({
    where: { id: workspaceId, status: "ACTIVE" },
    data: { status: "DELETING" },
  });
  if (count !== 1) return { ok: false, reason: "not_active" };

  const { slug } = await db.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { slug: true } });
  const purgeAfter = new Date(now.getTime() + WORKSPACE_DELETION_GRACE_DAYS * DAY_MS);
  const deletion = await db.workspaceDeletion.create({
    data: { workspaceId, workspaceSlug: slug, requestedById: userId, requestedAt: now, purgeAfter },
    select: { id: true },
  });
  await db.auditLog.create({
    data: { workspaceId, actorType: "user", actorId: userId, action: "workspace.delete_request", targetId: deletion.id },
  });
  return { ok: true, purgeAfter };
}

export type DeletionCancelResult = { ok: true } | { ok: false; reason: "not_owner" | "too_late" };

// Annulation : possible tant que la purge n'a pas commencé. La même ligne est revendiquée par la purge
// (`claimPurge`) : PostgreSQL sérialise les deux écritures, une seule l'emporte.
export async function cancelWorkspaceDeletion(
  db: TenantTx,
  args: { workspaceId: string; userId: string; now?: Date },
): Promise<DeletionCancelResult> {
  const { workspaceId, userId, now = new Date() } = args;
  if (!(await isOwner(db, workspaceId, userId))) return { ok: false, reason: "not_owner" };
  const { count } = await db.workspaceDeletion.updateMany({
    where: { workspaceId, ...OPEN, purgeStartedAt: null },
    data: { cancelledAt: now },
  });
  if (count !== 1) return { ok: false, reason: "too_late" };
  await db.workspace.updateMany({ where: { id: workspaceId, status: "DELETING" }, data: { status: "ACTIVE" } });
  await db.auditLog.create({
    data: { workspaceId, actorType: "user", actorId: userId, action: "workspace.delete_cancel" },
  });
  return { ok: true };
}

export function findOpenDeletion(db: TenantTx, workspaceId: string) {
  return db.workspaceDeletion.findFirst({
    where: { workspaceId, ...OPEN },
    select: { requestedAt: true, purgeAfter: true, purgeStartedAt: true },
  });
}

// --- Purge ------------------------------------------------------------------------------------------

// Tables à identifiant simple, dans l'ordre des clés étrangères (enfants avant parents). Une nouvelle
// table portant `workspaceId` doit être ajoutée ici : workspace-deletion.test.ts compare avec le schéma.
export const PURGE_ORDER = [
  "delivery",
  "attachment",
  "submission",
  "formVisit",
  "formDraft",
  "formVersion",
  "form",
  "webhookEndpoint",
  "apiKey",
  "invitation",
  "workspaceDomain",
  "widgetVersion",
  "widget",
  "auditLog",
] as const;
type PurgedModel = (typeof PURGE_ORDER)[number];

// Tables petites et sans `id`, supprimées avec la ligne `Workspace` dans la transaction finale.
export const PURGED_WITH_WORKSPACE = ["usageCounter", "subscription", "membership"] as const;

// Forme commune des délégués Prisma ci-dessus. `workspaceId` y est obligatoire : la clause d'espace
// n'est ajoutée par la couche à tenant que sur certains modèles, elle est donc toujours écrite ici.
type BatchDelegate = {
  findMany(args: {
    where: { workspaceId: string };
    select: Record<string, true>;
    take: number;
  }): Promise<{ id: string; storageKey?: string; storageLayout?: StorageLayout }[]>;
  deleteMany(args: { where: { workspaceId: string; id: { in: string[] } } }): Promise<{ count: number }>;
};

// Revendique la purge d'un espace échu, ou la reprend si elle a déjà commencé. Rend l'identifiant de la
// demande, ou null s'il n'y a rien à purger (annulée, terminée, encore en grâce).
async function claimPurge(db: TenantTx, workspaceId: string, now: Date): Promise<string | null> {
  const due = { workspaceId, ...OPEN, purgeAfter: { lte: now } };
  await db.workspaceDeletion.updateMany({ where: { ...due, purgeStartedAt: null }, data: { purgeStartedAt: now } });
  const deletion = await db.workspaceDeletion.findFirst({ where: due, select: { id: true } });
  if (!deletion) return null;
  const workspace = await db.workspace.findUnique({ where: { id: workspaceId }, select: { status: true } });
  if (workspace?.status !== "DELETING" || workspaceId === DEFAULT_WORKSPACE_ID) {
    throw new Error("purge refusée : l'espace n'est pas en cours de suppression");
  }
  return deletion.id;
}

// Supprime un lot d'une table. Rend true s'il peut en rester. Le nombre de réponses et de pièces est
// ajouté à la preuve dans la même transaction : il reste exact après une reprise.
async function purgeBatch(db: TenantTx, ctx: TenantContext, deletionId: string, model: PurgedModel): Promise<boolean> {
  const { workspaceId } = ctx;
  const delegate = db[model] as unknown as BatchDelegate;
  const rows = await delegate.findMany({
    where: { workspaceId },
    select: model === "attachment" ? { id: true, storageKey: true, storageLayout: true } : { id: true },
    take: PURGE_BATCH,
  });
  if (rows.length === 0) return false;
  // Pièce restée à plat : hors du dossier de l'espace, elle se retire une par une, avant sa ligne.
  for (const { storageKey, storageLayout } of rows) {
    if (storageKey && storageLayout === "FLAT") await removeFile(ctx, storageKey, storageLayout);
  }
  const { count } = await delegate.deleteMany({ where: { workspaceId, id: { in: rows.map((row) => row.id) } } });
  if (model === "submission" || model === "attachment") {
    const counter = model === "submission" ? "purgedSubmissions" : "purgedAttachments";
    await db.workspaceDeletion.update({ where: { id: deletionId }, data: { [counter]: { increment: count } } });
  }
  return rows.length === PURGE_BATCH;
}

// Purge définitive d'un espace échu. Rend false s'il n'y avait rien à purger. Toute erreur remonte : la
// demande reste ouverte et le passage suivant reprend. Les comptes des membres ne sont pas supprimés.
export async function purgeDeletedWorkspace(workspaceId: string, now: Date = new Date()): Promise<boolean> {
  const ctx = systemContext(workspaceId, "saas");
  const deletionId = await tenantDb(ctx, (db) => claimPurge(db, workspaceId, now));
  if (!deletionId) return false;

  // Fichiers avant les lignes : l'inverse laisserait, en cas d'arrêt, des fichiers que rien ne cite.
  await removeWorkspaceDirectory(workspaceId);
  for (const model of PURGE_ORDER) {
    while (await tenantDb(ctx, (db) => purgeBatch(db, ctx, deletionId, model)));
  }

  await tenantDb(ctx, async (db) => {
    await db.usageCounter.deleteMany({ where: { workspaceId } });
    await db.subscription.deleteMany({ where: { workspaceId } });
    await db.membership.deleteMany({ where: { workspaceId } });
    const { count } = await db.workspace.deleteMany({ where: { id: workspaceId, status: "DELETING" } });
    // Zéro ligne : soit une purge concurrente a déjà fini, soit le statut a changé — alors rien n'est validé.
    if (count === 0 && (await db.workspace.findUnique({ where: { id: workspaceId }, select: { id: true } }))) {
      throw new Error("purge refusée : l'espace n'est plus en cours de suppression");
    }
    await db.workspaceDeletion.updateMany({ where: { id: deletionId, completedAt: null }, data: { completedAt: new Date() } });
  });
  return true;
}

export type WorkspaceDeletionSummary = { purgedWorkspaces: number; failedWorkspaces: number };

// Cron (POST /api/outbox/run) : purge les espaces dont la grâce est échue. Un espace en échec est
// journalisé et n'empêche pas les autres ; il sera repris au passage suivant.
export async function purgeDeletedWorkspacesAll(now: Date = new Date()): Promise<WorkspaceDeletionSummary> {
  const summary: WorkspaceDeletionSummary = { purgedWorkspaces: 0, failedWorkspaces: 0 };
  if (getMode() !== "saas") return summary;
  const due = await tenantDb(defaultContext(), (db) =>
    db.workspaceDeletion.findMany({
      where: { ...OPEN, purgeAfter: { lte: now } },
      select: { workspaceId: true },
      orderBy: { purgeAfter: "asc" },
    }),
  );
  for (const { workspaceId } of due) {
    try {
      if (await purgeDeletedWorkspace(workspaceId, now)) summary.purgedWorkspaces++;
    } catch (error) {
      summary.failedWorkspaces++;
      console.error(`Suppression de l'espace ${workspaceId} interrompue, reprise au prochain passage :`, error);
    }
  }
  return summary;
}
