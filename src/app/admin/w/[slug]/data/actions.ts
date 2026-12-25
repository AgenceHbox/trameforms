"use server";

// Actions serveur de « Données personnelles » (ADR 0001 §13.2) : export et effacement de réponses par
// l'admin (OWNER/ADMIN via la matrice `can()`), et export complet de l'espace (OWNER). L'archive est
// renvoyée au navigateur (jamais envoyée par e-mail) ; l'effacement est atomique et trace
// `submission.erase` sans recopie des données. Les fichiers sont retirés après le commit.

import { notFound } from "next/navigation";
import { requireAction } from "@/lib/admin-dal";
import { removeFilesBestEffort } from "@/lib/rgpd/retention-purge";
import {
  attachmentArchiveName,
  eraseSubmissions,
  submissionsExportJson,
  type SubmissionExportEntry,
} from "@/lib/rgpd/submissions";
import { buildWorkspaceArchive } from "@/lib/rgpd/workspace-export";
import { buildZip } from "@/lib/rgpd/zip";
import { adminTenantContext } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";
import { readStoredFile } from "@/lib/uploads";

export type ExportResult = { ok: true; fileName: string; contentBase64: string } | { ok: false; error: string };
export type EraseResult = { ok: true; message: string } | { ok: false; error: string };

const encoder = new TextEncoder();

// Sélection de réponses : JSON + pièces jointes dans une archive ZIP (stored, sans compression),
// téléchargée dans le navigateur.
export async function exportSelection(slug: string, ids: string[]): Promise<ExportResult> {
  const session = await requireAction("submissions:export", slug);
  const ctx = adminTenantContext(session);
  if (ids.length === 0) return { ok: false, error: "Aucune réponse sélectionnée." };

  const submissions = await tenantDb(ctx, (db) =>
    db.submission.findMany({
      where: { id: { in: ids } },
      include: {
        form: { select: { title: true, slug: true } },
        attachments: { select: { fieldKey: true, fileName: true, mimeType: true, sizeBytes: true, storageKey: true, storageLayout: true } },
      },
    }),
  );

  const entries: SubmissionExportEntry[] = [];
  const archive: { name: string; data: Uint8Array }[] = [];

  for (const submission of submissions) {
    entries.push({
      formTitle: submission.form.title,
      formSlug: submission.form.slug,
      submissionId: submission.id,
      externalId: submission.externalId,
      createdAt: submission.createdAt,
      data: submission.data,
      attachments: submission.attachments.map((a) => ({
        fieldKey: a.fieldKey,
        fileName: a.fileName,
        mimeType: a.mimeType,
        sizeBytes: a.sizeBytes,
        storageKey: a.storageKey,
      })),
    });
    for (const attachment of submission.attachments) {
      const bytes = await readStoredFile(ctx, attachment.storageKey, attachment.storageLayout).catch(() => null);
      if (bytes) archive.push({ name: attachmentArchiveName(attachment), data: new Uint8Array(bytes) });
    }
  }

  archive.unshift({ name: "reponses.json", data: encoder.encode(submissionsExportJson(entries)) });
  return { ok: true, fileName: "trameforms-reponses.zip", contentBase64: Buffer.from(buildZip(archive)).toString("base64") };
}

// Efface une sélection de réponses : soumissions, pièces (fichiers compris) et livraisons en une
// transaction, avec une entrée `submission.erase` par soumission.
export async function eraseSelection(slug: string, ids: string[]): Promise<EraseResult> {
  const session = await requireAction("submissions:erase", slug);
  const ctx = adminTenantContext(session);
  if (ids.length === 0) return { ok: false, error: "Aucune réponse sélectionnée." };

  const { erased, removedStorageKeys } = await tenantDb(ctx, (db) =>
    eraseSubmissions(db, ctx.workspaceId, ids, session.userId),
  );
  await removeFilesBestEffort(ctx, removedStorageKeys);
  return {
    ok: true,
    message: `${erased} réponse(s) effacée(s). Les données déjà transmises à n8n ou au CRM restent sous la responsabilité du client.`,
  };
}

// Export complet de l'espace (OWNER uniquement) : formulaires et leurs versions, réponses et pièces
// jointes, au format JSON + fichiers.
export async function exportWorkspace(slug: string): Promise<ExportResult> {
  const session = await requireAction("submissions:export", slug);
  if (session.role !== "OWNER") notFound();
  return { ok: true, ...(await buildWorkspaceArchive(adminTenantContext(session), session.workspaceSlug, session.email)) };
}
