// Pièces jointes en base : purge des dépôts jamais rattachés à une soumission.
//
// La réclamation d'un orphelin doit être atomique avec son rattachement par une soumission :
// on supprime d'abord la ligne (conditionnée sur id + submissionId null + création expirée),
// puis le fichier seulement si la suppression a bien eu lieu (count === 1). Si le rattachement
// a gagné entre-temps, la suppression renvoie 0 et on ne touche pas au fichier ; si la
// suppression DB a gagné, le updateMany de la soumission (conditionné sur submissionId null)
// renverra 0 et sa transaction sera annulée.
//
// Fichier impossible à supprimer : sa ligne est recréée et la purge revient au passage suivant.
// Ligne impossible à recréer aussi : plus rien ne permettrait de retrouver ce fichier. Il n'est
// pas compté comme purgé, une trace « restauration requise » est journalisée (JSON : de quoi
// recréer la ligne) et la passe échoue explicitement (StrandedAttachmentError). Reprise :
// restoreAttachment(trace.attachment), puis rejouer la purge.
//
// Le client est injecté (un `TenantTx` scopé de `tenantDb`) : la clause `workspaceId` et la RLS
// ne laissent voir que les pièces de l'espace de la passe — la purge de A ne touche jamais B.

import type { Prisma } from "@/generated/prisma/client";
import { getMode } from "./mode";
import { LIFETIME_PERIOD, type Release } from "./quotas";
import { listActiveWorkspaceIds } from "./tenant/context";
import { tenantDb } from "./tenant/db";
import { sqlQuotaTx } from "./tenant/quotas-sql";
import { systemContext, type TenantContext } from "./tenant/types";
import { PENDING_TTL_MS, removeFile } from "./uploads";
import type { StoredAttachment } from "./uploads";

// Une pièce jointe citée a été rattachée entre-temps par une autre soumission ou purgée.
export class AttachmentTaken extends Error {}

// Client minimal nécessaire à la purge (déclaré étroit pour rester testable sans PostgreSQL).
export type AttachmentDb = {
  attachment: Pick<Prisma.TransactionClient["attachment"], "findMany" | "deleteMany" | "create">;
};

type AttachmentLinkTransaction = {
  attachment: {
    updateMany(args: {
      where: { id: { in: string[] }; submissionId: null };
      data: { submissionId: string };
    }): Promise<{ count: number }>;
  };
};

// Rattachement dans la transaction de soumission : le lien est conditionné sur « pas encore
// rattachée », la même condition que la purge pose pour supprimer la ligne. Une pièce manquante
// ou déjà rattachée annule donc toute la transaction.
export async function linkAttachmentsToSubmission(
  tx: AttachmentLinkTransaction,
  attachmentIds: string[],
  submissionId: string,
): Promise<void> {
  if (attachmentIds.length === 0) return;
  const linked = await tx.attachment.updateMany({
    where: { id: { in: attachmentIds }, submissionId: null },
    data: { submissionId },
  });
  if (linked.count !== attachmentIds.length) throw new AttachmentTaken();
}

// Ce qu'il faut connaître d'une pièce pour recréer sa ligne.
export type AttachmentRecord = Omit<StoredAttachment, "submissionId">;

// Recrée la ligne d'une pièce : à la purge quand le fichier n'a pas pu être supprimé, ou depuis
// une trace « restauration requise » (JSON, où la date est une chaîne ISO). L'espace est celui de la
// passe (validé par la couche à tenant) — jamais déduit d'une valeur du client.
export function restoreAttachment(
  db: AttachmentDb,
  workspaceId: string,
  record: Omit<AttachmentRecord, "createdAt"> & { createdAt: Date | string },
) {
  return db.attachment.create({
    data: { ...record, workspaceId, createdAt: new Date(record.createdAt) },
  });
}

// Une pièce restée sur disque alors que sa ligne n'a pas pu être recréée.
export type StrandedAttachment = {
  attachment: AttachmentRecord;
  removeError: unknown;
  recreateError: unknown;
};

// La purge n'a pas pu se débarrasser de tout : `purged` ne compte que les fichiers réellement
// supprimés, `stranded` porte de quoi restaurer la ligne de chaque pièce échouée. Sans ce
// échec explicite, la fuite de stockage serait définitive et invisible.
export class StrandedAttachmentError extends Error {
  constructor(readonly purged: number, readonly stranded: StrandedAttachment[]) {
    super(
      `Purge incomplète : ${stranded.length} pièce(s) jointe(s) restée(s) sur disque sans ligne` +
        ` (${stranded.map(({ attachment }) => attachment.storageKey).join(", ")}) ; ` +
        "restaurer chaque ligne depuis la trace « restauration requise » (restoreAttachment), puis rejouer la purge.",
    );
    this.name = "StrandedAttachmentError";
  }
}

// Une erreur telle qu'elle survit à JSON.stringify (un Error nu y devient `{}`).
function errorDetails(error: unknown) {
  if (!(error instanceof Error)) return { value: String(error) };
  const { name, message, stack, ...details } = error;
  return { ...details, name, message, stack };
}

export async function purgeOrphanAttachments(
  db: AttachmentDb,
  ctx: TenantContext,
  now = new Date(),
  release?: Release,
): Promise<number> {
  const cutoff = new Date(now.getTime() - PENDING_TTL_MS);
  const orphans = await db.attachment.findMany({
    where: { submissionId: null, createdAt: { lt: cutoff } },
    select: {
      id: true,
      storageKey: true,
      storageLayout: true,
      formId: true,
      fieldKey: true,
      fileName: true,
      mimeType: true,
      sizeBytes: true,
      createdAt: true,
    },
    take: 500,
  });
  let purged = 0;
  const stranded: StrandedAttachment[] = [];
  for (const orphan of orphans) {
    // 1. Réclamation atomique côté DB : suppression conditionnelle d'abord.
    const deleted = await db.attachment.deleteMany({
      where: { id: orphan.id, submissionId: null, createdAt: { lt: cutoff } },
    });
    if (deleted.count !== 1) {
      // Le rattachement (ou une autre purge) a gagné : ne pas toucher au fichier.
      continue;
    }
    // 2. Suppression du fichier uniquement si la ligne a bien été supprimée, dans SA disposition.
    try {
      await removeFile(ctx, orphan.storageKey, orphan.storageLayout);
    } catch (error) {
      console.error(`Purge des pièces jointes : échec de suppression du fichier ${orphan.storageKey} :`, error);
      try {
        // Ligne restaurée : la pièce n'est pas purgée, on réessaiera au passage suivant.
        await restoreAttachment(db, ctx.workspaceId, orphan);
        continue;
      } catch (recreateError) {
        // Le fichier est toujours sur disque et sa ligne n'existe plus : la purge ne pourrait
        // plus le retrouver. Rien n'est compté comme purgé ; cette trace suffit à restaurer la
        // ligne, et la passe échoue explicitement en fin de boucle.
        console.error(
          `Purge des pièces jointes : restauration requise : ${JSON.stringify({
            attachment: orphan,
            removeError: errorDetails(error),
            recreateError: errorDetails(recreateError),
          })}`,
        );
        stranded.push({ attachment: orphan, removeError: error, recreateError });
        continue;
      }
    }
    // 3. Fichier réellement supprimé : les octets réservés sont libérés (jamais en dessous de zéro).
    // Dans la transaction de la purge, le compteur suit le sort de la suppression de la ligne.
    if (release) {
      await release({ workspaceId: ctx.workspaceId, metric: "storage_bytes", period: LIFETIME_PERIOD, by: orphan.sizeBytes });
    }
    purged++;
  }
  if (stranded.length > 0) throw new StrandedAttachmentError(purged, stranded);
  return purged;
}

// Purge des orphelins à tour de rôle par espace (acteur `system`, aucune dérogation de RLS) :
// chaque espace est purgé dans SA transaction. La purge de A ne voit jamais les pièces de B.
export async function purgeOrphanAttachmentsAll(): Promise<number> {
  const workspaceIds = await listActiveWorkspaceIds({ includeDeleting: true });
  const mode = getMode();
  let purged = 0;
  for (const workspaceId of workspaceIds) {
    const ctx = systemContext(workspaceId, mode);
    purged += await tenantDb(ctx, (db) => purgeOrphanAttachments(db, ctx, undefined, sqlQuotaTx(db).release));
  }
  return purged;
}
