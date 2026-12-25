// Connecteur Twenty : chaque soumission produit une livraison signée vers l'app Twenty
// « Trameforms » (apps/twenty), qui crée ou complète Personnes, Entreprises et notes.
// Contrat du payload : `trameforms.submission.v1` (docs/twenty-connecteur.md).
//
// Configuration (serveur uniquement) :
//   TWENTY_WEBHOOK_URL              adresse de la route de l'app (https, http seulement en local)
//   TWENTY_WEBHOOK_SECRET           secret de signature courant
//   TWENTY_WEBHOOK_SECRET_PREVIOUS  secret précédent, le temps d'une rotation (facultatif)

import { fieldsFromSchema } from "@/lib/twenty-mapping";
import { signatureHeader, SIGNATURE_HEADER } from "./signature";
import { connectorTarget, type ConnectorDeliveryInput, type ConnectorRequest, type OutboundConnector } from "./types";

export const TWENTY_CONNECTOR_ID = "twenty";
export const TWENTY_TARGET = connectorTarget(TWENTY_CONNECTOR_ID);
export const PAYLOAD_SCHEMA = "trameforms.submission.v1";
export const PAYLOAD_EVENT = "submission.created";
// Événement de la requête signée `crm.describe` (lecture seule) : l'admin demande à l'app Twenty la
// liste des champs autorisés. Une app trop ancienne le traite comme une livraison et répond 422.
export const DESCRIBE_EVENT = "crm.describe";

export type SubmissionPayloadV1 = {
  schema: typeof PAYLOAD_SCHEMA;
  event: typeof PAYLOAD_EVENT;
  deliveryId: string;
  idempotencyKey: string;
  occurredAt: string;
  source: { instance: string | null };
  form: { id: string; slug: string; title: string; version: number };
  submission: { id: string; submittedAt: string; data: Record<string, unknown> };
  fields: { key: string; label: string; type: string }[];
  crm?: { mapping: unknown; revision: number | null; source: "trameforms" };
};

type Env = Record<string, string | undefined>;

export type TwentyConfig = {
  url: string | null;
  secrets: string[];
  rotating: boolean;
  urlError: string | null;
};

export function twentyConfig(env: Env = process.env): TwentyConfig {
  const rawUrl = env.TWENTY_WEBHOOK_URL?.trim() || null;
  const current = env.TWENTY_WEBHOOK_SECRET?.trim() ?? "";
  const previous = env.TWENTY_WEBHOOK_SECRET_PREVIOUS?.trim() ?? "";
  const secrets = [current, previous].filter((secret) => secret.length > 0);
  return {
    url: rawUrl,
    // Le secret courant est obligatoire : un secret « précédent » seul ne suffit pas.
    secrets: current ? secrets : [],
    rotating: Boolean(current && previous),
    urlError: rawUrl ? checkUrl(rawUrl) : null,
  };
}

function checkUrl(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "TWENTY_WEBHOOK_URL n'est pas une URL valide";
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol === "https:" || (url.protocol === "http:" && local)) return null;
  return "TWENTY_WEBHOOK_URL doit être en https (http accepté pour localhost uniquement)";
}

// Liste des champs saisis (clé, libellé, type), pour que la note Twenty affiche des libellés lisibles.
// Même liste que celle de l'éditeur de mapping (module partagé avec l'app Twenty).
export function describeFields(schema: unknown): SubmissionPayloadV1["fields"] {
  return fieldsFromSchema(schema);
}

// Requête signée `crm.describe` : même signature et horodatage que les livraisons, sur un corps
// minimal `{ schema, event }`. C'est ce corps qu'une app trop ancienne refuse en 422 unsupported_event.
export function buildDescribeRequest(env: Env = process.env): ConnectorRequest {
  const config = twentyConfig(env);
  if (!config.url) throw new Error("Connecteur Twenty : TWENTY_WEBHOOK_URL absente");
  if (config.urlError) throw new Error(`Connecteur Twenty : ${config.urlError}`);
  if (config.secrets.length === 0) throw new Error("Connecteur Twenty : TWENTY_WEBHOOK_SECRET absent");
  const body = JSON.stringify({ schema: PAYLOAD_SCHEMA, event: DESCRIBE_EVENT });
  return {
    url: config.url,
    body,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "X-Trameforms-Event": DESCRIBE_EVENT,
      [SIGNATURE_HEADER]: signatureHeader(config.secrets, body),
    },
  };
}

export function buildTwentyPayload(input: ConnectorDeliveryInput, env: Env = process.env): SubmissionPayloadV1 {
  return {
    schema: PAYLOAD_SCHEMA,
    event: PAYLOAD_EVENT,
    deliveryId: input.deliveryId,
    idempotencyKey: input.submission.idempotencyKey,
    occurredAt: input.submission.createdAt.toISOString(),
    source: { instance: env.FORMS_PUBLIC_URL?.trim() || null },
    form: { id: input.form.id, slug: input.form.slug, title: input.form.title, version: input.formVersion.version },
    submission: {
      id: input.submission.id,
      submittedAt: input.submission.createdAt.toISOString(),
      data: input.submission.data,
    },
    fields: describeFields(input.formVersion.schema),
    ...(input.crmMapping ? { crm: { mapping: input.crmMapping, revision: input.crmMappingRevision ?? null, source: "trameforms" as const } } : {}),
  };
}

export function createTwentyConnector(env: Env = process.env): OutboundConnector {
  return {
    id: TWENTY_CONNECTOR_ID,
    isEnabled() {
      return Boolean(twentyConfig(env).url);
    },
    isConfigured() {
      const config = twentyConfig(env);
      return Boolean(config.url && !config.urlError && config.secrets.length > 0);
    },
    buildRequest(input: ConnectorDeliveryInput, now: Date = new Date()): ConnectorRequest {
      const config = twentyConfig(env);
      // Messages d'erreur sans valeur de secret : ils sont stockés dans Delivery.lastError.
      if (!config.url) throw new Error("Connecteur Twenty : TWENTY_WEBHOOK_URL absente");
      if (config.urlError) throw new Error(`Connecteur Twenty : ${config.urlError}`);
      if (config.secrets.length === 0) throw new Error("Connecteur Twenty : TWENTY_WEBHOOK_SECRET absent");
      // Corps identique à chaque tentative (seule la signature, horodatée, change).
      const body = JSON.stringify(buildTwentyPayload(input, env));
      return {
        url: config.url,
        body,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Idempotency-Key": input.submission.idempotencyKey,
          "X-Trameforms-Event": PAYLOAD_EVENT,
          "X-Trameforms-Delivery": input.deliveryId,
          [SIGNATURE_HEADER]: signatureHeader(config.secrets, body, now),
        },
      };
    },
  };
}
