// Outbox : chaque soumission enregistrée crée une livraison vers n8n, envoyée tout de suite
// puis rejouée avec un délai croissant tant qu'elle échoue. Une soumission n'est jamais
// perdue parce que n8n était indisponible au moment de l'envoi.
//
// Chaque opération de base (prise, chargement, statut) passe par `tenantDb(ctx, …)` : une
// transaction interactive par opération, qui pose `app.workspace_id` (RLS M3) de l'espace de la
// livraison. La prise (bail) est COMMITÉE avant l'envoi HTTP — un envoi n'est jamais tenu sous une
// transaction ouverte, sinon deux processus pourraient prendre la même livraison pendant l'envoi.

import type { Prisma } from "@/generated/prisma/client";
import { getConnector } from "./connectors";
import { BrevoUnavailableError, TwentyUnavailableError } from "./connectors/diagnostics";
import { signatureHeader } from "./connectors/signature";
import { BREVO_CONNECTOR_ID } from "./connectors";
import { TWENTY_CONNECTOR_ID } from "./connectors/twenty";
import { connectorIdOf, type ConnectorRequest } from "./connectors/types";
import { toRawRequest, toWebhookBody } from "./jotform/compat";
import type { FormioSchema } from "./jotform/import";
import { buildMailRequest } from "./mail/request";
import { getMode } from "./mode";
import { signBody } from "./signature";
import { listActiveWorkspaceIds } from "./tenant/context";
import { tenantDb } from "./tenant/db";
import { systemContext, type TenantContext } from "./tenant/types";
import { checkWebhookUrl } from "./webhook-url";
import { decryptSecret } from "./webhooks/crypto";
import { sendPinned } from "./webhooks/send";
import { checkSsrfUrl, pinnedTarget } from "./webhooks/ssrf";

import { MAX_ATTEMPTS } from "./journey";
export { MAX_ATTEMPTS };
export const TIMEOUT_MS = 30_000;
// Bail d'envoi : une livraison prise par un envoi n'est reprise par aucun autre (envoi immédiat,
// cron, autre instance) avant ce délai, supérieur à l'expiration de la requête HTTP.
export const CLAIM_LEASE_MS = TIMEOUT_MS + 60_000;
// Tolérance d'horloge app/base : une livraison tout juste créée porte nextAttemptAt = now() de la
// base. Très inférieure au premier délai de rejeu (1 min) et au bail.
const CLOCK_SKEW_MS = 5_000;
// Nombre maximal de livraisons traitées par espace à chaque passage (ADR 0001 §6.3) : un espace en
// échec massif ne bloque pas les autres.
export const OUTBOX_PER_WORKSPACE = 5;

// 1 min, 2 min, 4 min… plafonné à 6 h.
export function nextDelayMs(attempts: number): number {
  return Math.min(60_000 * 2 ** Math.max(attempts - 1, 0), 6 * 3_600_000);
}

export type DeliveryClient = Pick<Prisma.TransactionClient, "delivery">;

type DeliveryContext = Awaited<ReturnType<typeof loadDelivery>>;

function loadDelivery(db: DeliveryClient, id: string) {
  // `findFirstOrThrow` plutôt que `findUniqueOrThrow` : Delivery n'a pas d'unique composite
  // (workspaceId, id), la couche à tenant ajoute donc la clause d'espace au `where` (valide pour
  // findFirst), la RLS filtrant par ailleurs côté base. Le point de terminaison est rechargé à
  // chaque tentative (ADR 0001 §4) : son URL et son secret courants font foi, jamais le snapshot
  // `targetUrl`.
  return db.delivery.findFirstOrThrow({
    where: { id },
    // Espace (charte) et pièces jointes (noms) : PDF de la notification e-mail.
    include: {
      webhookEndpoint: true,
      submission: {
        include: { form: { include: { workspace: true } }, formVersion: true, attachments: { orderBy: { createdAt: "asc" } } },
      },
    },
  });
}

export function buildPayload(delivery: NonNullable<DeliveryContext>): string {
  const { submission } = delivery;
  const { form, formVersion } = submission;
  const data = submission.data as Record<string, unknown>;

  if (form.payloadFormat === "JOTFORM_COMPAT") {
    if (!form.legacyFormId || !submission.externalId) {
      throw new Error(`Formulaire ${form.slug} en mode Jotform sans legacyFormId ou externalId`);
    }
    const rawRequest = toRawRequest(formVersion.schema as FormioSchema, data, {
      legacyFormId: form.legacyFormId,
      submittedAt: submission.createdAt,
    });
    return JSON.stringify(
      toWebhookBody({
        legacyFormId: form.legacyFormId,
        formTitle: form.title,
        submissionId: submission.externalId,
        // Le workflow Exemple ne lit pas l'IP : on ne la transmet pas.
        ip: "",
        rawRequest,
      }),
    );
  }

  return JSON.stringify({
    form: form.slug,
    version: formVersion.version,
    submissionId: submission.id,
    idempotencyKey: submission.idempotencyKey,
    submittedAt: submission.createdAt.toISOString(),
    data,
  });
}

// Requête d'une livraison, ou null si aucune ne doit partir (point de terminaison désactivé ou
// introuvable : la livraison reste PENDING, ADR 0001 §4).
//
//   - connecteur nommé (`connector:<id>`) : adresse et secrets résolus dans la configuration ;
//   - point de terminaison de l'espace (`webhookEndpointId`) : URL et secret viennent de la ligne
//     rechargée à chaque tentative, le secret est déchiffré à la volée et la signature est horodatée
//     (anti-rejeu) — jamais le secret partagé `WEBHOOK_SIGNING_SECRET` ;
//   - sinon URL historique (`webhookUrl`) : `X-HBox-Signature` avec `WEBHOOK_SIGNING_SECRET` (Exemple).
export type BuiltRequest =
  | { via: "connector" | "legacy"; request: ConnectorRequest }
  | { via: "endpoint"; request: ConnectorRequest; endpointUrl: string }
  | { via: "mail"; request: ConnectorRequest };

export function buildRequest(delivery: NonNullable<DeliveryContext>, now: Date = new Date()): BuiltRequest | null {
  // Livraisons e-mail (confirmation au répondant / notification admin) : le relais Brevo
  // transactionnel, réglé par formulaire (Form.emailSettings). `targetUrl` vaut « mail:… » (journal
  // uniquement) ; le corps est reconstruit à CHAQUE tentative depuis les réglages courants du
  // formulaire et les données figées de la soumission. Un canal retiré entre-temps renvoie null :
  // aucun envoi, la livraison reste PENDING (comme un point de terminaison désactivé).
  const kind = delivery.kind ?? "WEBHOOK";
  if (kind !== "WEBHOOK") {
    const request = buildMailRequest({
      kind,
      deliveryId: delivery.id,
      idempotencyKey: delivery.submission.idempotencyKey,
      form: {
        id: delivery.submission.form.id,
        slug: delivery.submission.form.slug,
        title: delivery.submission.form.title,
        emailSettings: delivery.submission.form.emailSettings,
        workspace: delivery.submission.form.workspace,
      },
      submission: {
        id: delivery.submission.id,
        externalId: delivery.submission.externalId,
        createdAt: delivery.submission.createdAt,
        data: delivery.submission.data as Record<string, unknown>,
        attachments: delivery.submission.attachments,
      },
      formVersion: { version: delivery.submission.formVersion.version, schema: delivery.submission.formVersion.schema },
    });
    if (!request) return null;
    return { via: "mail", request };
  }

  const connectorId = connectorIdOf(delivery.targetUrl);
  if (connectorId) {
    // Le connecteur Twenty n'existe qu'en self-hosted : en saas, il mélangerait les réponses de
    // plusieurs espaces vers une destination commune (revue finale). Toute livraison Twenty — y
    // compris une livraison existante ou remise en file par l'admin — échoue FERMÉE, avant toute
    // construction (aucune adresse résolue, aucune signature) et donc avant tout envoi. L'échec est
    // explicite (TwentyUnavailableError, message conservé dans Delivery.lastError).
    // Les connecteurs Brevo et Twenty n'existent qu'en self-hosted : en saas, ils mélangeraient
    // les réponses de plusieurs espaces vers une destination commune. Toute livraison échoue FERMÉE.
    if ((connectorId === BREVO_CONNECTOR_ID || connectorId === TWENTY_CONNECTOR_ID) && getMode() === "saas") {
      throw connectorId === BREVO_CONNECTOR_ID ? new BrevoUnavailableError() : new TwentyUnavailableError();
    }
    const connector = getConnector(connectorId);
    if (!connector) throw new Error(`Connecteur inconnu : ${connectorId}`);
    const { submission } = delivery;
    return {
      via: "connector",
      request: connector.buildRequest(
        {
          deliveryId: delivery.id,
          submission: {
            id: submission.id,
            idempotencyKey: submission.idempotencyKey,
            createdAt: submission.createdAt,
            data: submission.data as Record<string, unknown>,
          },
          form: { id: submission.form.id, slug: submission.form.slug, title: submission.form.title },
          formVersion: { version: submission.formVersion.version, schema: submission.formVersion.schema },
          crmMapping: delivery.crmMapping,
          crmMappingRevision: delivery.crmMappingRevision,
        },
        now,
      ),
    };
  }

  const body = buildPayload(delivery);
  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    "Idempotency-Key": delivery.submission.idempotencyKey,
  };

  // Point de terminaison de l'espace (ADR 0001 §4) : le secret est déchiffré (AES-256-GCM) et la
  // signature est horodatée. Pendant la fenêtre de rotation, l'ancien secret signe aussi (double
  // signature, comme pour les connecteurs).
  if (delivery.webhookEndpointId) {
    const endpoint = delivery.webhookEndpoint;
    if (!endpoint || endpoint.id !== delivery.webhookEndpointId || !endpoint.enabled) return null;
    const encryptionKey = process.env.TRAMEFORMS_ENCRYPTION_KEY;
    if (!encryptionKey) throw new Error("TRAMEFORMS_ENCRYPTION_KEY manquante : impossible de déchiffrer le secret du point de terminaison");
    const secrets = endpointSigningSecrets(endpoint, encryptionKey, now);
    if (secrets.length === 0) throw new Error("Secret du point de terminaison illisible");
    headers["X-Trameforms-Timestamp"] = String(Math.floor(now.getTime() / 1000));
    headers["X-Trameforms-Signature"] = signatureHeader(secrets, body, now);
    return { via: "endpoint", request: { url: endpoint.url, body, headers }, endpointUrl: endpoint.url };
  }

  // URL historique (espace default / self-hosted) : secret partagé, contrat n8n Exemple inchangé.
  const secret = process.env.WEBHOOK_SIGNING_SECRET;
  if (secret) headers["X-HBox-Signature"] = signBody(body, secret);
  return { via: "legacy", request: { url: delivery.targetUrl, body, headers } };
}

// Secrets de signature effectifs d'un point de terminaison : le secret courant, plus l'ancien pendant
// la fenêtre de rotation (on envoie les deux signatures, ADR 0001 §7). Un ancien secret illisible est
// ignoré (il ne bloque pas l'envoi avec le secret courant).
function endpointSigningSecrets(
  endpoint: { secretCiphertext: string; previousCiphertext: string | null; previousExpiresAt: Date | null },
  encryptionKey: string,
  now: Date,
): string[] {
  const secrets = [decryptSecret(endpoint.secretCiphertext, encryptionKey)];
  if (endpoint.previousCiphertext && endpoint.previousExpiresAt && endpoint.previousExpiresAt.getTime() > now.getTime()) {
    try {
      secrets.push(decryptSecret(endpoint.previousCiphertext, encryptionKey));
    } catch {
      // Ancien secret corrompu : on continue avec le secret courant.
    }
  }
  return secrets;
}

// Prise atomique : un seul appelant fait passer la livraison PENDING et échue sous son bail.
// Les autres (cron qui se recouvre, deuxième instance, envoi immédiat concurrent) n'envoient rien.
// Transaction isolée (commit avant l'envoi HTTP) : le bail est immédiatement visible des autres.
async function claim(ctx: TenantContext, id: string): Promise<boolean> {
  const now = Date.now();
  return tenantDb(ctx, async (db) => {
    const { count } = await db.delivery.updateMany({
      where: { id, status: "PENDING", nextAttemptAt: { lte: new Date(now + CLOCK_SKEW_MS) } },
      data: { nextAttemptAt: new Date(now + CLAIM_LEASE_MS) },
    });
    return count === 1;
  });
}

async function markDelivered(ctx: TenantContext, id: string, attempts: number, responseCode: number): Promise<void> {
  await tenantDb(ctx, (db) =>
    db.delivery.update({
      where: { id },
      data: { status: "DELIVERED", attempts, responseCode, deliveredAt: new Date(), lastError: null },
    }),
  );
}

async function recordFailure(
  ctx: TenantContext,
  id: string,
  attempts: number,
  message: string,
  responseCode: number | null,
): Promise<"DELIVERED" | "PENDING" | "FAILED"> {
  const status = attempts >= MAX_ATTEMPTS ? "FAILED" : "PENDING";
  await tenantDb(ctx, (db) =>
    db.delivery.update({
      where: { id },
      data: {
        status,
        attempts,
        responseCode,
        failedAttemptNumbers: { push: attempts },
        failedAttemptsAt: { push: new Date() },
        lastError: message.slice(0, 500),
        nextAttemptAt: new Date(Date.now() + nextDelayMs(attempts)),
      },
    }),
  );
  return status;
}

export async function deliver(
  ctx: TenantContext,
  id: string,
): Promise<"DELIVERED" | "PENDING" | "FAILED"> {
  if (!(await claim(ctx, id))) {
    // Déjà livrée, abandonnée, en cours d'envoi ailleurs ou pas encore échue : rien à faire.
    const current = await tenantDb(ctx, (db) => db.delivery.findFirstOrThrow({ where: { id }, select: { status: true } }));
    return current.status;
  }
  const delivery = await tenantDb(ctx, (db) => loadDelivery(db, id));

  const attempts = delivery.attempts + 1;
  try {
    const built = buildRequest(delivery);
    // Point de terminaison désactivé ou introuvable : aucune livraison, la livraison reste PENDING
    // (ADR 0001 §4). Le bail posé par claim() repousse déjà la prochaine tentative.
    if (!built) return "PENDING";

    let response: { status: number; ok: boolean; redirected: boolean };
    if (built.via === "endpoint") {
      // Garde SSRF appliquée à CHAQUE tentative (pas seulement à la saisie) : https/port imposés,
      // résolution DNS puis refus des plages privées/métadonnées ; connexion épinglée à l'adresse
      // résolue (pas de re-résolution, ADR 0001 §6.3).
      const ssrf = await checkSsrfUrl(built.endpointUrl, { allowPrivate: getMode() !== "saas" });
      if (!ssrf.ok) return await recordFailure(ctx, id, attempts, ssrf.error, null);
      response = await sendPinned(ssrf.url, pinnedTarget(ssrf.url, ssrf.addresses[0]), built.request, TIMEOUT_MS);
    } else {
      // Destination effective (webhook historique ou adresse résolue d'un connecteur) revérifiée à
      // chaque envoi (liste d'hôtes resserrée depuis la création) : rien n'est transmis hors d'un
      // hôte approuvé.
      const target = checkWebhookUrl(built.request.url);
      if (!target.ok) return await recordFailure(ctx, id, attempts, target.error, null);
      const res = await fetch(target.url, {
        method: "POST",
        headers: built.request.headers,
        body: built.request.body,
        // Jamais de redirection suivie : elle pourrait mener le corps hors des hôtes approuvés.
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      response = { status: res.status, ok: res.ok, redirected: res.status >= 300 && res.status < 400 };
    }

    if (response.ok) {
      await markDelivered(ctx, id, attempts, response.status);
      return "DELIVERED";
    }
    // Seul le code est conservé : le corps de réponse peut contenir des données personnelles.
    return await recordFailure(
      ctx,
      id,
      attempts,
      response.redirected ? `HTTP ${response.status} : redirection refusée` : `HTTP ${response.status}`,
      response.status,
    );
  } catch (error) {
    return await recordFailure(ctx, id, attempts, error instanceof Error ? error.message : String(error), null);
  }
}

let running = false;

// Livraisons échues d'un espace, dans SON contexte de tenant (RLS ne voit que cet espace).
async function runDueDeliveriesInWorkspace(ctx: TenantContext, limit: number) {
  const due = await tenantDb(ctx, (db) =>
    db.delivery.findMany({
      where: { status: "PENDING", nextAttemptAt: { lte: new Date() } },
      orderBy: { nextAttemptAt: "asc" },
      take: limit,
      select: { id: true },
    }),
  );
  const results = [];
  for (const { id } of due) results.push({ id, status: await deliver(ctx, id) });
  return results;
}

// Rejoue les livraisons échues, à tour de rôle par espace (ADR 0001 §6.3) ; appelé périodiquement
// (route protégée ou cron). Un seul lot à la fois par processus ; entre processus, chaque livraison
// est prise atomiquement par deliver(). Le système n'a aucun contournement de RLS : une transaction
// par espace.
export async function runDueDeliveries(perWorkspace = OUTBOX_PER_WORKSPACE) {
  if (running) {
    console.warn("Outbox : un lot est déjà en cours, appel ignoré");
    return [];
  }
  running = true;
  try {
    const workspaceIds = await listActiveWorkspaceIds();
    const mode = getMode();
    const results = [];
    for (const workspaceId of workspaceIds) {
      results.push(...(await runDueDeliveriesInWorkspace(systemContext(workspaceId, mode), perWorkspace)));
    }
    return results;
  } finally {
    running = false;
  }
}
