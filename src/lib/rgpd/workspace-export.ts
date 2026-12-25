// Export complet d'un espace (ADR 0001 §13.2) : formulaires et leurs versions, réponses et pièces
// jointes, au format JSON + fichiers. Partagé par « Données personnelles » (espace actif) et par la page
// de suppression (30 jours de grâce). L'autorisation (OWNER) est vérifiée par l'appelant.

import { tenantDb } from "../tenant/db";
import type { TenantContext } from "../tenant/types";
import { readStoredFile } from "../uploads";
import { attachmentArchiveName } from "./submissions";
import { buildZip } from "./zip";

export type WorkspaceArchive = {
  fileName: string;
  contentBase64: string;
  // Pièces dont le fichier n'a pas pu être lu : listées dans `espace.json`, à signaler à l'utilisateur
  // (après une suppression, il n'y aura pas de second essai).
  missingFiles: number;
};

export async function buildWorkspaceArchive(
  ctx: TenantContext,
  slug: string,
  exportedBy: string,
): Promise<WorkspaceArchive> {
  const forms = await tenantDb(ctx, (db) =>
    db.form.findMany({
      where: { workspaceId: ctx.workspaceId },
      orderBy: { createdAt: "asc" },
      include: {
        versions: { orderBy: { version: "asc" }, select: { version: true, schema: true, publishedAt: true } },
        submissions: {
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            externalId: true,
            createdAt: true,
            data: true,
            attachments: { select: { fieldKey: true, fileName: true, mimeType: true, sizeBytes: true, storageKey: true, storageLayout: true } },
          },
        },
      },
    }),
  );

  const files: { name: string; data: Uint8Array }[] = [];
  const missing: string[] = [];
  for (const attachment of forms.flatMap((form) => form.submissions.flatMap((submission) => submission.attachments))) {
    const name = attachmentArchiveName(attachment);
    const bytes = await readStoredFile(ctx, attachment.storageKey, attachment.storageLayout).catch(() => null);
    if (bytes) files.push({ name, data: new Uint8Array(bytes) });
    else missing.push(name);
  }

  const document = {
    exportedAt: new Date().toISOString(),
    workspace: { id: ctx.workspaceId, slug, exportedBy },
    missingFiles: missing,
    forms: forms.map((form) => ({
      slug: form.slug,
      title: form.title,
      status: form.status,
      versions: form.versions,
      submissions: form.submissions,
    })),
  };
  const json = { name: "espace.json", data: new TextEncoder().encode(JSON.stringify(document, null, 2)) };
  return {
    fileName: `trameforms-espace-${slug}.zip`,
    contentBase64: Buffer.from(buildZip([json, ...files])).toString("base64"),
    missingFiles: missing.length,
  };
}
