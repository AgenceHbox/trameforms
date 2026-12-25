import { getPublicTenantContext, requestHost } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";
import { formRef, readStoredFile, STORAGE_KEY_PATTERN, submissionRef } from "@/lib/uploads";

// Lien d'une pièce jointe transmis à n8n : `/uploads/<formID>/<submissionID>/<clé>/<nom>`.
// Seule une pièce rattachée à une soumission est servie, et seulement si chaque segment concorde.
// La clé (192 bits aléatoires) fait office de secret, comme les liens de fichiers Jotform.
// L'espace est résolu par l'hôte PUIS la ligne doit appartenir à cet espace (RLS + clause d'espace) :
// un lien valide de l'espace A demandé sur l'hôte de B répond 404 (ADR 0001 §5).

const notFound = () => new Response("Introuvable", { status: 404 });

function decode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export async function GET(req: Request, ctx: RouteContext<"/uploads/[...path]">) {
  const tenantCtx = await getPublicTenantContext(requestHost(req.headers));
  const segments = (await ctx.params).path.map(decode);
  if (segments.length !== 4) return notFound();
  const [formId, submissionId, storageKey, fileName] = segments;
  if (!STORAGE_KEY_PATTERN.test(storageKey)) return notFound();

  const attachment = await tenantDb(tenantCtx, (db) =>
    db.attachment.findFirst({
      where: { storageKey },
      include: { form: true, submission: true },
    }),
  );
  if (
    !attachment?.submission ||
    formRef(attachment.form) !== formId ||
    submissionRef(attachment.submission) !== submissionId ||
    attachment.fileName !== fileName
  ) {
    return notFound();
  }

  let body: Buffer;
  try {
    // Le chemin est lu dans la ligne (disposition `storageLayout`), jamais dans le mode seul : un
    // même déploiement sert les deux dispositions pendant une transition (ADR 0001 §6.2.1).
    body = await readStoredFile(tenantCtx, storageKey, attachment.storageLayout);
  } catch {
    return notFound();
  }
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": attachment.mimeType,
      "Content-Length": String(body.byteLength),
      // Toujours téléchargé, jamais affiché dans l'origine du site.
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(attachment.fileName)}`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
