import type { NextRequest } from "next/server";
import { verifyAltcha } from "@/lib/altcha";
import { getPublishedForm } from "@/lib/forms";
import { hashIp } from "@/lib/ip";
import type { FormioSchema } from "@/lib/jotform/import";
import { planFor } from "@/lib/plans/demo-plans";
import { recordQuotaThresholdAlerts } from "@/lib/quota-alerts";
import { consume, LIFETIME_PERIOD, QuotaExceededError } from "@/lib/quotas";
import { createRateLimiter } from "@/lib/rate-limit";
import { getPublicTenantContext, requestHost } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";
import { sqlQuotaTx } from "@/lib/tenant/quotas-sql";
import {
  ACCEPTED_TYPES_LABEL,
  acceptsFile,
  detectFileType,
  extensionOf,
  fieldMaxBytes,
  fileComponents,
  formatSize,
  maxUploadBytes,
  newStorageKey,
  pendingUrl,
  publicBaseUrl,
  readBodyCapped,
  removeFile,
  sanitizeFileName,
  saveFile,
  storageLayoutForMode,
} from "@/lib/uploads";

// Dépôt d'une pièce jointe pendant le remplissage : `POST /api/uploads?form=<slug>&field=<clé>`,
// multipart (champ `file`), en-tête `X-Altcha` (défi `GET /api/altcha?purpose=upload` résolu).
// La pièce n'est rattachée qu'à l'envoi du formulaire (voir la route des soumissions).

// Enveloppe multipart tolérée au-delà du plafond de fichier.
const MULTIPART_OVERHEAD = 64 * 1024;
// 30 fichiers par IP et par 10 minutes : un dossier candidat complet passe, un robot non.
const allowUpload = createRateLimiter({ limit: 30, windowMs: 10 * 60_000 });

const error = (message: string, status: number) => Response.json({ error: message }, { status });

export async function POST(req: NextRequest) {
  const tenantCtx = await getPublicTenantContext(requestHost(req.headers));

  if (!allowUpload(hashIp(req.headers) ?? "inconnue")) {
    return error("Trop de fichiers envoyés, réessayez dans quelques minutes.", 429);
  }

  // Plafond effectif : le plan de l'espace peut abaisser `uploadMaxBytes` (ADR 0001 §8.1) ; le
  // plafond global UPLOAD_MAX_BYTES reste la borne supérieure. En self-hosted (plan self-hosted),
  // `uploadMaxBytes` est illimité et seul le plafond global s'applique (comportement inchangé).
  const plan = await tenantDb(tenantCtx, (db) =>
    db.workspace.findUniqueOrThrow({ where: { id: tenantCtx.workspaceId }, select: { planCode: true } }),
  );
  const workspacePlan = planFor(plan.planCode);
  const planUploadMax = workspacePlan.limits.uploadMaxBytes;
  const globalMax = maxUploadBytes();
  const effectiveMax = planUploadMax === "unlimited" ? globalMax : Math.min(globalMax, planUploadMax);

  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > effectiveMax + MULTIPART_OVERHEAD) {
    return error(`Fichier trop volumineux (maximum ${formatSize(effectiveMax)}).`, 413);
  }

  if (!(await verifyAltcha(req.headers.get("x-altcha"), tenantCtx, "upload"))) {
    return error("Vérification anti-spam échouée, rechargez la page.", 403);
  }

  const slug = req.nextUrl.searchParams.get("form");
  const field = req.nextUrl.searchParams.get("field");
  if (!slug || !field) return error("Formulaire ou champ manquant", 400);

  const published = await tenantDb(tenantCtx, (db) => getPublishedForm(db, slug));
  if (!published) return error("Formulaire introuvable", 404);
  const component = fileComponents(published.version.schema as FormioSchema).find((c) => c.key === field);
  if (!component) return error("Ce champ n'accepte pas de fichier", 400);

  // Corps lu sous plafond avant tout décodage multipart : `req.formData()` tamponnerait le corps
  // entier, sans borne quand `Content-Length` manque (chunked) ou ment.
  let formData: FormData;
  try {
    const raw = await readBodyCapped(req.body, effectiveMax + MULTIPART_OVERHEAD);
    if (!raw) return error(`Fichier trop volumineux (maximum ${formatSize(effectiveMax)}).`, 413);
    const contentType = req.headers.get("content-type") ?? "";
    formData = await new Response(raw, { headers: { "content-type": contentType } }).formData();
  } catch {
    return error("Envoi de fichier invalide", 400);
  }
  const file = formData.get(typeof component.fileKey === "string" && component.fileKey ? component.fileKey : "file");
  if (!(file instanceof File)) return error("Fichier manquant", 400);
  if (file.size === 0) return error("Fichier vide", 400);
  const limit = fieldMaxBytes(component, effectiveMax);
  if (file.size > limit) return error(`Fichier trop volumineux (maximum ${formatSize(limit)}).`, 413);

  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = detectFileType(bytes);
  let fileName = sanitizeFileName(file.name);
  // Fichier sans extension (photo prise depuis un mobile) : celle du type détecté.
  if (kind && !extensionOf(fileName)) fileName = `${fileName}.${kind.extensions[0]}`;
  // Extension qui contredit le contenu (exécutable renommé en .pdf…) : refus.
  if (!kind || !kind.extensions.includes(extensionOf(fileName)) || !acceptsFile(component, fileName, kind.mime)) {
    return error(`Type de fichier non accepté. Formats admis : ${ACCEPTED_TYPES_LABEL}.`, 415);
  }

  // Disposition de la nouvelle pièce (ADR 0001 §6.2.1) : FLAT en self-hosted, WORKSPACE en saas.
  const layout = storageLayoutForMode(tenantCtx.mode);
  const storageKey = newStorageKey();
  await saveFile(tenantCtx, storageKey, layout, bytes);
  try {
    await tenantDb(tenantCtx, async (db) => {
      // Réservation atomique du stockage (ADR 0001 §8.2) : l'incrément conditionnel est dans la MÊME
      // transaction que la création de la ligne — une pièce refusée plus loin ne réserve rien. En
      // self-hosted, le compteur est tenu sans jamais bloquer (limite infinie).
      const quota = await consume(sqlQuotaTx(db), {
        workspaceId: tenantCtx.workspaceId,
        metric: "storage_bytes",
        plan: workspacePlan,
        period: LIFETIME_PERIOD,
        n: bytes.byteLength,
        blocking: tenantCtx.mode === "saas",
      });
      if (!quota.ok) throw new QuotaExceededError("storage_bytes", quota.limit);

      // Alertes de seuils 80 % / 100 % (ADR 0001 §8.2) : entrée AuditLog par seuil franchi, sans
      // doublon, dans la même transaction (plan self-hosted illimité → aucune écriture).
      await recordQuotaThresholdAlerts(db, {
        workspaceId: tenantCtx.workspaceId,
        metric: "storage_bytes",
        period: LIFETIME_PERIOD,
        previousValue: quota.value - bytes.byteLength,
        newValue: quota.value,
        limit: workspacePlan.limits.storageBytes,
      });

      await db.attachment.create({
        data: {
          formId: published.form.id,
          workspaceId: tenantCtx.workspaceId,
          fieldKey: component.key,
          fileName,
          mimeType: kind.mime,
          sizeBytes: bytes.byteLength,
          storageKey,
          storageLayout: layout,
        },
      });
    });
  } catch (cause) {
    await removeFile(tenantCtx, storageKey, layout).catch(() => undefined);
    if (cause instanceof QuotaExceededError) {
      return error("Limite de stockage atteinte pour ce formulaire.", 429);
    }
    throw cause;
  }

  // Réponse lue par le fournisseur de stockage « url » de Formio : `url` devient l'URL du fichier,
  // l'objet entier est conservé dans `data` (d'où la clé relue à l'envoi).
  return Response.json(
    {
      url: pendingUrl(publicBaseUrl(req.nextUrl.origin), storageKey, fileName),
      name: fileName,
      size: bytes.byteLength,
      type: kind.mime,
      storageKey,
    },
    { status: 201, headers: { "Cache-Control": "no-store" } },
  );
}
