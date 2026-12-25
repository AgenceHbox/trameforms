// Export et effacement de réponses (ADR 0001 §13.2, demande d'un répondant transmise au client) :
// l'admin (OWNER, ADMIN) recherche des soumissions par valeur de champ, exporte la sélection (JSON +
// pièces jointes) et l'efface. L'effacement est atomique : soumission, pièces (fichiers compris) et
// livraisons dans une transaction, avec une entrée `submission.erase` qui ne recopie **aucune** donnée.
//
// Comme pour la purge de conservation, l'effacement ne retire aucun fichier : il rend les `storageKey`
// des pièces supprimées, que l'appelant efface après le commit (un rollback ne laisserait pas de ligne
// pointant vers un fichier disparu). Les données déjà transmises à n8n / au CRM restent hors de portée.

import type { Prisma } from "@/generated/prisma/client";
import type { StorageLayout } from "../uploads";

// Client minimal nécessaire à l'effacement (testable sans base).
export type EraseDb = {
  attachment: Pick<Prisma.TransactionClient["attachment"], "findMany" | "deleteMany">;
  delivery: Pick<Prisma.TransactionClient["delivery"], "deleteMany">;
  submission: Pick<Prisma.TransactionClient["submission"], "deleteMany">;
  auditLog: Pick<Prisma.TransactionClient["auditLog"], "create">;
};

// Efface une sélection de soumissions d'un espace, en une transaction : pièces, livraisons, soumission,
// puis une entrée d'audit par soumission (`submission.erase`, sans recopie des données). Rend les
// `storageKey` des pièces à retirer du disque après le commit.
export async function eraseSubmissions(
  db: EraseDb,
  workspaceId: string,
  submissionIds: string[],
  actorId: string,
): Promise<{ erased: number; removedStorageKeys: { storageKey: string; storageLayout: StorageLayout }[] }> {
  if (submissionIds.length === 0) return { erased: 0, removedStorageKeys: [] };

  const attachments = await db.attachment.findMany({
    where: { submissionId: { in: submissionIds } },
    select: { storageKey: true, storageLayout: true },
  });
  const removedStorageKeys = attachments.map((attachment) => ({
    storageKey: attachment.storageKey,
    storageLayout: attachment.storageLayout,
  }));

  await db.attachment.deleteMany({ where: { submissionId: { in: submissionIds } } });
  await db.delivery.deleteMany({ where: { submissionId: { in: submissionIds } } });
  const erased = (await db.submission.deleteMany({ where: { id: { in: submissionIds } } })).count;

  for (const submissionId of submissionIds) {
    await db.auditLog.create({
      data: { workspaceId, actorType: "user", actorId, action: "submission.erase", targetId: submissionId },
    });
  }
  return { erased, removedStorageKeys };
}

// Ligne d'export d'une soumission (déjà chargée par l'appelant, scopée à l'espace).
export type SubmissionExportEntry = {
  formTitle: string;
  formSlug: string;
  submissionId: string;
  externalId: string | null;
  createdAt: Date;
  data: unknown;
  attachments: { fieldKey: string; fileName: string; mimeType: string; sizeBytes: number; storageKey: string }[];
};

// Document JSON de l'export de réponses : les données de la soumission et les métadonnées des pièces
// (jamais les octets, qui sont versés en entrées séparées de l'archive).
export function submissionsExportJson(entries: SubmissionExportEntry[], exportedAt: Date = new Date()): string {
  return JSON.stringify(
    { exportedAt: exportedAt.toISOString(), count: entries.length, submissions: entries },
    null,
    2,
  );
}

// Nom d'entrée d'archive d'une pièce : `storageKey` (base64url, sûr) et `fileName` déjà nettoyé à
// l'upload (`sanitizeFileName`). Aucun séparateur de chemin inversé n'est introduit.
export function attachmentArchiveName(attachment: { storageKey: string; fileName: string }): string {
  return `pieces/${attachment.storageKey}/${attachment.fileName}`;
}
