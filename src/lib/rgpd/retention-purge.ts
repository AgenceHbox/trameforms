// Purge de conservation (ADR 0001 §13) : applique la logique pure de `src/lib/retention.ts`, **par
// espace** (jamais par balayage global), acteur `system` (aucune dérogation de RLS). Le cron quotidien
// la déclenche depuis `POST /api/outbox/run` (un appel, à côté de `purgeOrphanAttachmentsAll`).
//
// Deux niveaux, comme pour la purge des pièces orphelines :
// - `purgeWorkspaceRetention(db, …)` : le cœur testable, sur un client injecté (une transaction par
//   espace via `tenantDb`), sans accès au disque — il rend les `storageKey` des pièces supprimées pour
//   que les fichiers soient retirés **après le commit** (jamais avant : un rollback laisserait des
//   lignes pointant vers des fichiers déjà effacés).
// - `purgeRetentionAll()` : itère les espaces actifs, lit `retentionDays` du plan, applique la purge
//   par espace puis retire les fichiers ; enfin purge les tables globales (sessions, AltchaReplay).
//
// En self-hosted, aucune durée n'est fixée (`retentionDays` du plan `self-hosted` = « unlimited ») :
// rien n'est purgé, comportement Exemple inchangé.

import type { Prisma } from "@/generated/prisma/client";
import { getMode } from "../mode";
import { planFor } from "../plans/demo-plans";
import {
  AUDIT_LOG_RETENTION_DAYS,
  DELIVERY_DELIVERED_RETENTION_DAYS,
  DELIVERY_FAILED_RETENTION_DAYS,
  INVITATION_RETENTION_DAYS,
  IP_HASH_RETENTION_DAYS,
  retentionCutoff,
  type RetentionDays,
} from "../retention";
import { listActiveWorkspaceIds } from "../tenant/context";
import { tenantDb } from "../tenant/db";
import { defaultContext, systemContext, type TenantContext } from "../tenant/types";
import { removeFile, type StorageLayout } from "../uploads";

// Nombre maximal de soumissions dues traitées par espace et par passage (ADR 0001 §6.3 : un espace en
// retard ne bloque pas les autres ni le passage suivant).
const DUE_SUBMISSIONS_BATCH = 500;

export type WorkspacePurgeSummary = {
  purgedSubmissions: number;
  purgedAttachments: number;
  purgedDeliveries: number;
  anonymizedSubmissions: number;
  purgedInvitations: number;
  purgedAuditLogs: number;
};

export type GlobalPurgeSummary = {
  purgedSessions: number;
  purgedAltchaReplay: number;
  purgedDeletionRecords: number;
};

export type RetentionPurgeSummary = WorkspacePurgeSummary & GlobalPurgeSummary;

function emptyWorkspaceSummary(): WorkspacePurgeSummary {
  return {
    purgedSubmissions: 0,
    purgedAttachments: 0,
    purgedDeliveries: 0,
    anonymizedSubmissions: 0,
    purgedInvitations: 0,
    purgedAuditLogs: 0,
  };
}

// Client minimal nécessaire à la purge d'un espace (déclaré étroit pour rester testable sans base).
export type RetentionDb = {
  submission: Pick<Prisma.TransactionClient["submission"], "findMany" | "updateMany" | "deleteMany">;
  attachment: Pick<Prisma.TransactionClient["attachment"], "findMany" | "deleteMany">;
  delivery: Pick<Prisma.TransactionClient["delivery"], "deleteMany">;
  invitation: Pick<Prisma.TransactionClient["invitation"], "deleteMany">;
  auditLog: Pick<Prisma.TransactionClient["auditLog"], "deleteMany">;
};

// Client minimal pour les tables globales (hors RLS et hors tenant) : sessions, rejeu ALTCHA et preuves
// de suppression d'espace.
export type GlobalDb = {
  session: Pick<Prisma.TransactionClient["session"], "deleteMany">;
  altchaReplay: Pick<Prisma.TransactionClient["altchaReplay"], "deleteMany">;
  workspaceDeletion: Pick<Prisma.TransactionClient["workspaceDeletion"], "deleteMany">;
};

// Purge d'un espace. Ne retire aucun fichier : rend les `storageKey` des pièces supprimées, à effacer
// par l'appelant après le commit de la transaction (voir `removeFilesBestEffort`). `retentionDays`
// `null`/« unlimited » → rien n'est purgé (self-hosted sans durée fixée).
export async function purgeWorkspaceRetention(
  db: RetentionDb,
  workspaceId: string,
  retentionDays: RetentionDays,
  now: Date = new Date(),
): Promise<{ summary: WorkspacePurgeSummary; removedStorageKeys: { storageKey: string; storageLayout: StorageLayout }[] }> {
  const cutoff = retentionCutoff(now, retentionDays);
  const summary = emptyWorkspaceSummary();
  if (cutoff === null) return { summary, removedStorageKeys: [] };

  // 1. Anonymisation anti-abus (30 jours) : ipHash/userAgent mis à NULL, indépendamment de la purge.
  const anonymizeCutoff = retentionCutoff(now, IP_HASH_RETENTION_DAYS)!;
  summary.anonymizedSubmissions = (
    await db.submission.updateMany({
      where: { createdAt: { lt: anonymizeCutoff }, OR: [{ ipHash: { not: null } }, { userAgent: { not: null } }] },
      data: { ipHash: null, userAgent: null },
    })
  ).count;

  // 2. Soumissions dues, avec leurs pièces (fichiers compris) et leurs livraisons, dans la transaction.
  const due = await db.submission.findMany({
    where: { createdAt: { lt: cutoff } },
    select: { id: true },
    take: DUE_SUBMISSIONS_BATCH,
  });
  const dueIds = due.map((submission) => submission.id);
  let removedStorageKeys: { storageKey: string; storageLayout: StorageLayout }[] = [];
  if (dueIds.length > 0) {
    const attachments = await db.attachment.findMany({
      where: { submissionId: { in: dueIds } },
      select: { storageKey: true, storageLayout: true },
    });
    removedStorageKeys = attachments.map((attachment) => ({
      storageKey: attachment.storageKey,
      storageLayout: attachment.storageLayout,
    }));
    summary.purgedAttachments = (await db.attachment.deleteMany({ where: { submissionId: { in: dueIds } } })).count;
    await db.delivery.deleteMany({ where: { submissionId: { in: dueIds } } });
    summary.purgedSubmissions = (await db.submission.deleteMany({ where: { id: { in: dueIds } } })).count;
  }

  // 3. Livraisons par statut (jamais plus longtemps que la soumission : les livraisons des soumissions
  // dues ont déjà été supprimées ci-dessus ; ne restent que celles de soumissions conservées).
  const deliveredCutoff = retentionCutoff(now, DELIVERY_DELIVERED_RETENTION_DAYS)!;
  const failedCutoff = retentionCutoff(now, DELIVERY_FAILED_RETENTION_DAYS)!;
  summary.purgedDeliveries =
    (await db.delivery.deleteMany({ where: { status: "DELIVERED", createdAt: { lt: deliveredCutoff } } })).count +
    (await db.delivery.deleteMany({ where: { status: "FAILED", createdAt: { lt: failedCutoff } } })).count;

  // 4. Invitations expirées ou acceptées depuis plus de 7 jours.
  const invitationCutoff = retentionCutoff(now, INVITATION_RETENTION_DAYS)!;
  summary.purgedInvitations = (
    await db.invitation.deleteMany({
      where: {
        OR: [{ acceptedAt: { lt: invitationCutoff } }, { acceptedAt: null, expiresAt: { lt: invitationCutoff } }],
      },
    })
  ).count;

  // 5. Journal d'audit au-delà de 12 mois, en épargnant une entrée `workspace.notice` dont l'empreinte
  // est encore citée par une soumission (§13.1).
  const citedRows = await db.submission.findMany({
    where: { privacyNoticeHash: { not: null } },
    select: { privacyNoticeHash: true },
  });
  const citedHashes = [...new Set(citedRows.map((row) => row.privacyNoticeHash).filter((hash): hash is string => hash !== null))];
  const auditCutoff = retentionCutoff(now, AUDIT_LOG_RETENTION_DAYS)!;
  const auditWhere = citedHashes.length
    ? { createdAt: { lt: auditCutoff }, NOT: { action: "workspace.notice", targetId: { in: citedHashes } } }
    : { createdAt: { lt: auditCutoff } };
  summary.purgedAuditLogs = (await db.auditLog.deleteMany({ where: auditWhere })).count;

  return { summary, removedStorageKeys };
}

// Purge des tables globales (hors RLS, hors tenant) : sessions expirées, rejeux ALTCHA expirés, et
// demandes de suppression d'espace closes (terminées ou annulées) depuis 12 mois, comme le journal d'audit.
export async function purgeGlobalRetention(db: GlobalDb, now: Date = new Date()): Promise<GlobalPurgeSummary> {
  const purgedSessions = (await db.session.deleteMany({ where: { expiresAt: { lt: now } } })).count;
  const purgedAltchaReplay = (await db.altchaReplay.deleteMany({ where: { expiresAt: { lt: now } } })).count;
  const cutoff = retentionCutoff(now, AUDIT_LOG_RETENTION_DAYS)!;
  const purgedDeletionRecords = (
    await db.workspaceDeletion.deleteMany({ where: { OR: [{ completedAt: { lt: cutoff } }, { cancelledAt: { lt: cutoff } }] } })
  ).count;
  return { purgedSessions, purgedAltchaReplay, purgedDeletionRecords };
}

// Retire les fichiers dont les lignes ont été supprimées et committées. Best effort : un échec de
// suppression est journalisé (fuite de stockage bornée), jamais fatal — le cron ne s'arrête pas sur
// un fichier verrouillé.
export async function removeFilesBestEffort(
  ctx: TenantContext,
  files: { storageKey: string; storageLayout: StorageLayout }[],
  removeFileImpl: (ctx: TenantContext, storageKey: string, layout: StorageLayout) => Promise<void> = removeFile,
): Promise<void> {
  for (const { storageKey, storageLayout } of files) {
    await removeFileImpl(ctx, storageKey, storageLayout).catch((error) => {
      console.error(`Purge de conservation : échec de suppression du fichier ${storageKey} :`, error);
    });
  }
}

// Cron quotidien : itère les espaces actifs et applique la purge par espace, puis les tables globales.
// En self-hosted, aucune durée n'étant fixée, rien n'est purgé (comportement Exemple inchangé). Une erreur
// sur un espace est isolée : elle ne bloque ni les autres espaces ni les tables globales.
export async function purgeRetentionAll(now: Date = new Date()): Promise<RetentionPurgeSummary> {
  const total: RetentionPurgeSummary = { ...emptyWorkspaceSummary(), purgedSessions: 0, purgedAltchaReplay: 0, purgedDeletionRecords: 0 };
  if (getMode() !== "saas") return total;

  const workspaceIds = await listActiveWorkspaceIds({ includeDeleting: true });
  for (const workspaceId of workspaceIds) {
    try {
      const ctx = systemContext(workspaceId, "saas");
      const { summary, removedStorageKeys } = await tenantDb(ctx, async (db) => {
        const planCode = (await db.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { planCode: true } })).planCode;
        const retentionDays = planFor(planCode).limits.retentionDays;
        return purgeWorkspaceRetention(db, workspaceId, retentionDays, now);
      });
      await removeFilesBestEffort(ctx, removedStorageKeys);
      total.purgedSubmissions += summary.purgedSubmissions;
      total.purgedAttachments += summary.purgedAttachments;
      total.purgedDeliveries += summary.purgedDeliveries;
      total.anonymizedSubmissions += summary.anonymizedSubmissions;
      total.purgedInvitations += summary.purgedInvitations;
      total.purgedAuditLogs += summary.purgedAuditLogs;
    } catch (error) {
      console.error(`Purge de conservation : espace ${workspaceId} en échec :`, error);
    }
  }

  const global = await tenantDb(defaultContext(), (db) => purgeGlobalRetention(db, now)).catch((error) => {
    console.error("Purge de conservation : tables globales en échec :", error);
    return { purgedSessions: 0, purgedAltchaReplay: 0, purgedDeletionRecords: 0 };
  });
  total.purgedSessions = global.purgedSessions;
  total.purgedAltchaReplay = global.purgedAltchaReplay;
  total.purgedDeletionRecords = global.purgedDeletionRecords;

  return total;
}
