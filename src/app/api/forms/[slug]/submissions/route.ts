import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { verifyAltcha } from "@/lib/altcha";
import { AttachmentTaken, linkAttachmentsToSubmission } from "@/lib/attachments";
import { enabledConnectorIds } from "@/lib/connectors";
import { connectorTarget } from "@/lib/connectors/types";
import { getPublishedForm, assertWithinSubmissionLimit, formClosure, FormClosedError } from "@/lib/forms";
import { recordVisit, recordVisitSafely, visitPosition } from "@/lib/form-visits";
import { hashIp } from "@/lib/ip";
import { jotformSubmissionId } from "@/lib/jotform/compat";
import type { FormioSchema } from "@/lib/jotform/import";
import { mailDeliveriesFor } from "@/lib/mail/request";
import { deliver } from "@/lib/outbox";
import { planFor } from "@/lib/plans/demo-plans";
import { isNoticeComplete, privacyNoticeHash } from "@/lib/privacy-notice";
import { recordQuotaThresholdAlerts } from "@/lib/quota-alerts";
import { SaasSchemaCodeError, SchemaTooDeepError } from "@/lib/schema-code";
import { consume, monthlyPeriod, QuotaExceededError } from "@/lib/quotas";
import { getPublicTenantContext, requestHost } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";
import { sqlQuotaTx } from "@/lib/tenant/quotas-sql";
import {
  attachmentUrl,
  fileComponents,
  formRef,
  publicBaseUrl,
  referencedStorageKeys,
  resolveFileValues,
  submissionRef,
} from "@/lib/uploads";
import { validateSubmission } from "@/lib/validate";
import { deliveryDestination } from "@/lib/webhooks/destination";
import { pinnedLibraryWidgets } from "@/lib/widgets/library-store";

const MAX_BODY_BYTES = 1_000_000;

export async function POST(req: NextRequest, ctx: RouteContext<"/api/forms/[slug]/submissions">) {
  const { slug } = await ctx.params;
  const tenantCtx = await getPublicTenantContext(requestHost(req.headers));

  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) return Response.json({ error: "Soumission trop volumineuse" }, { status: 413 });

  let body: { data?: unknown; altcha?: unknown; visit?: unknown };
  try {
    body = JSON.parse(text);
  } catch {
    return Response.json({ error: "Corps JSON invalide" }, { status: 400 });
  }
  if (!body.data || typeof body.data !== "object" || Array.isArray(body.data)) {
    return Response.json({ error: "Données manquantes" }, { status: 400 });
  }

  const published = await tenantDb(tenantCtx, (db) => getPublishedForm(db, slug));
  if (!published) return Response.json({ error: "Formulaire introuvable" }, { status: 404 });
  const { form, version } = published;

  // Fermeture (date passée ou quota déjà atteint) : refus rapide, message neutre, sans création.
  // La limite est aussi revérifiée de façon atomique DANS la transaction ci-dessous (le comptage lu
  // ici peut être en retard sous concurrence, jamais en avance).
  const closure = formClosure(form, form._count.submissions);
  if (closure.closed) {
    return Response.json({ error: "Ce formulaire est fermé." }, { status: 410 });
  }

  // Espace résolu par l'hôte : plan (quotas) et information des répondants (ADR 0001 §13.1). En saas,
  // une notice incomplète (responsable + texte ou lien) refuse les soumissions (409, message neutre).
  const workspace = await tenantDb(tenantCtx, (db) =>
    db.workspace.findUniqueOrThrow({
      where: { id: tenantCtx.workspaceId },
      select: { planCode: true, controllerName: true, privacyNotice: true, privacyPolicyUrl: true },
    }),
  );
  const notice = {
    controllerName: workspace.controllerName,
    privacyNotice: workspace.privacyNotice,
    privacyPolicyUrl: workspace.privacyPolicyUrl,
  };
  if (tenantCtx.mode === "saas" && !isNoticeComplete(notice)) {
    return Response.json({ error: "Ce formulaire n'accepte pas de soumission pour l'instant." }, { status: 409 });
  }
  // Empreinte de la notice affichée (null si aucune) : elle lie chaque soumission au texte vu par le
  // répondant, sans créer de FormVersion quand la notice change.
  const noticeHash =
    notice.controllerName || notice.privacyNotice || notice.privacyPolicyUrl ? privacyNoticeHash(notice) : null;

  if (!(await verifyAltcha(body.altcha, tenantCtx))) {
    return Response.json({ error: "Vérification anti-spam échouée, rechargez la page." }, { status: 400 });
  }

  const schema = version.schema as FormioSchema;
  // Widgets de bibliothèque épinglés par cette version (ADR 0003) : leur valeur est validée ici contre
  // le schéma de la version figée, quoi qu'ait envoyé le cadre.
  const library = await tenantDb(tenantCtx, (db) => pinnedLibraryWidgets(db, tenantCtx.workspaceId, schema));
  let validated: ReturnType<typeof validateSubmission>;
  try {
    validated = validateSubmission(schema, body.data as Record<string, unknown>, undefined, tenantCtx.mode, library);
  } catch (error) {
    // En saas, une version déjà en base qui porte du code n'est jamais évaluée côté serveur :
    // réponse neutre, comme pour une information des répondants incomplète.
    if (error instanceof SaasSchemaCodeError || error instanceof SchemaTooDeepError) {
      return Response.json({ error: "Ce formulaire n'accepte pas de soumission pour l'instant." }, { status: 409 });
    }
    throw error;
  }
  if (validated.errors.length > 0) {
    return Response.json({ error: "Formulaire incomplet", details: validated.errors }, { status: 422 });
  }

  // Identifiants fixés avant l'écriture : ils figurent dans l'URL des pièces jointes.
  const submissionId = randomUUID();
  const externalId = form.payloadFormat === "JOTFORM_COMPAT" ? jotformSubmissionId() : null;

  // Pièces jointes : chaque fichier cité doit avoir été déposé par /api/uploads pour ce champ.
  // Lues dans l'espace de la requête uniquement : une clé déposée sur un autre espace est introuvable.
  const files = fileComponents(schema);
  const storageKeys = referencedStorageKeys(files, validated.data);
  const base = publicBaseUrl(req.nextUrl.origin);
  const attachments = storageKeys.length
    ? await tenantDb(tenantCtx, (db) => db.attachment.findMany({ where: { storageKey: { in: storageKeys } } }))
    : [];
  const resolved = resolveFileValues({
    components: files,
    data: validated.data,
    formId: form.id,
    attachments,
    urlFor: (attachment) =>
      attachmentUrl(base, {
        form: formRef(form),
        submission: submissionRef({ id: submissionId, externalId }),
        storageKey: attachment.storageKey,
        fileName: attachment.fileName,
      }),
  });
  if (resolved.errors.length > 0) {
    return Response.json({ error: "Formulaire incomplet", details: resolved.errors }, { status: 422 });
  }

  // Destination des livraisons (ADR 0001 §4) : point de terminaison de l'espace (chargé ici, secret
  // chiffré), URL historique, ou rien. La règle unique `deliveryDestination` décide ; le point est
  // rechargé à la création (désactivé → aucune livraison). Les connecteurs globaux (Twenty) ne sont
  // ajoutés qu'en self-hosted : en saas, ils mélangeraient les réponses de plusieurs espaces vers une
  // destination commune (revue finale).
  const webhookEndpointId = form.webhookEndpointId;
  const endpoint = webhookEndpointId
    ? await tenantDb(tenantCtx, (db) =>
        db.webhookEndpoint.findUnique({ where: { id: webhookEndpointId }, select: { id: true, url: true, enabled: true } }),
      )
    : null;
  const destination = deliveryDestination({ webhookEndpointId, webhookUrl: form.webhookUrl, endpoint });
  const targets: { targetUrl: string; webhookEndpointId: string | null }[] = [];
  if (destination.kind === "endpoint") targets.push({ targetUrl: destination.url, webhookEndpointId: destination.endpointId });
  else if (destination.kind === "legacy") targets.push({ targetUrl: destination.url, webhookEndpointId: null });
  if (tenantCtx.mode !== "saas") {
    for (const id of enabledConnectorIds()) targets.push({ targetUrl: connectorTarget(id), webhookEndpointId: null });
  }

  let submission;
  try {
    submission = await tenantDb(tenantCtx, (db) =>
      db.$transaction(async (tx) => {
        // Quota atomique (ADR 0001 §8.2) : l'incrément conditionnel est dans la MÊME transaction que la
        // création — une soumission annulée plus loin (pièce déjà prise, livraison) ne consomme rien.
        // En self-hosted, le compteur est tenu sans jamais bloquer (limite infinie).
        const plan = planFor(workspace.planCode);
        const period = monthlyPeriod(new Date());
        const quota = await consume(sqlQuotaTx(tx), {
          workspaceId: tenantCtx.workspaceId,
          metric: "submissions",
          plan,
          period,
          n: 1,
          blocking: tenantCtx.mode === "saas",
        });
        if (!quota.ok) throw new QuotaExceededError("submissions", quota.limit);

        // Alertes de seuils 80 % / 100 % (ADR 0001 §8.2) : une entrée AuditLog par seuil franchi dans
        // la même transaction, sans doublon (plan self-hosted illimité → aucune écriture).
        await recordQuotaThresholdAlerts(tx, {
          workspaceId: tenantCtx.workspaceId,
          metric: "submissions",
          period,
          previousValue: quota.value - 1,
          newValue: quota.value,
          limit: plan.limits.submissionsPerMonth,
        });

        // Limite de réponses du formulaire : verrou consultatif + comptage dans la MÊME transaction
        // que la création (une soumission concurrente ne dépasse jamais la limite ; un refus ne crée
        // rien). Vérifiée après le quota d'espace, avant toute écriture de soumission.
        if (form.maxSubmissions !== null) {
          await assertWithinSubmissionLimit(tx, {
            workspaceId: tenantCtx.workspaceId,
            formId: form.id,
            maxSubmissions: form.maxSubmissions,
          });
        }

        const created = await tx.submission.create({
          data: {
            id: submissionId,
            formId: form.id,
            workspaceId: tenantCtx.workspaceId,
            formVersionId: version.id,
            privacyNoticeHash: noticeHash,
            data: resolved.data as object,
            externalId,
            ipHash: hashIp(req.headers),
            userAgent: req.headers.get("user-agent")?.slice(0, 300) ?? null,
          },
        });
        // Livraisons créées séparément (scoping d'espace) : la couche refuse les écritures imbriquées
        // vers un enfant à tenant ; la clé composite (workspaceId, submissionId) de M3 valide l'espace.
        const deliveries = [];
        for (const { targetUrl, webhookEndpointId } of targets) {
          const delivery = await tx.delivery.create({
            data: {
              submissionId,
              targetUrl,
              webhookEndpointId,
              workspaceId: tenantCtx.workspaceId,
              crmMapping: form.crmMapping ?? undefined,
              crmMappingRevision: form.crmMapping ? form.crmMappingRevision : null,
            },
            select: { id: true, kind: true },
          });
          deliveries.push(delivery);
        }
        // E-mails (confirmation au répondant, notification admin) : une livraison e-mail par canal
        // réglé, créée dans la MÊME transaction. La confirmation n'est posée que si le champ e-mail
        // désigné contient une adresse valide (destinataire vide = aucun e-mail, rien ne bloque).
        for (const { kind, targetUrl } of mailDeliveriesFor({ emailSettings: form.emailSettings }, validated.data as Record<string, unknown>)) {
          const delivery = await tx.delivery.create({
            data: {
              submissionId,
              targetUrl,
              webhookEndpointId: null,
              workspaceId: tenantCtx.workspaceId,
              kind,
            },
            select: { id: true, kind: true },
          });
          deliveries.push(delivery);
        }
        await linkAttachmentsToSubmission(tx, resolved.attachmentIds, submissionId);
        return { ...created, deliveries };
      }),
    );
  } catch (error) {
    if (error instanceof QuotaExceededError) {
      return Response.json({ error: "Limite de soumissions atteinte pour cette période." }, { status: 429 });
    }
    if (error instanceof FormClosedError) {
      return Response.json({ error: "Ce formulaire est fermé." }, { status: 410 });
    }
    if (!(error instanceof AttachmentTaken)) throw error;
    return Response.json(
      { error: "Une pièce jointe a déjà été envoyée avec une autre réponse, déposez-la à nouveau." },
      { status: 409 },
    );
  }

  // Statistique de tableau de bord : hors de la transaction de création, après le commit. Une erreur
  // (table absente avant migration, contrainte, RLS) ne doit jamais faire perdre la réponse.
  const visit = visitPosition(body.visit);
  if (visit) {
    await recordVisitSafely(() => tenantDb(tenantCtx, (db) => recordVisit(db, tenantCtx.workspaceId, form.id, visit, true)));
  }

  // Premier envoi immédiat ; en cas d'échec l'outbox rejoue, la soumission est déjà en base.
  for (const delivery of submission.deliveries) {
    if (delivery.kind === "WEBHOOK") {
      await deliver(tenantCtx, delivery.id).catch((error) => console.error(`Livraison ${delivery.id} :`, error));
    } else {
      // E-mail : envoi UNIQUEMENT en arrière-plan (jamais d'attente sur POST /submissions) ; en cas
      // d'échec ou d'indisponibilité du relais, le cron de l'outbox rejoue la livraison.
      void deliver(tenantCtx, delivery.id).catch((error) => console.error(`Livraison e-mail ${delivery.id} :`, error));
    }
  }

  return Response.json({ ok: true, submissionId: submission.id, redirect: form.thankYouUrl ?? null }, { status: 201 });
}
