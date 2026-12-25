// Connecteur Brevo : chaque soumission crée ou met à jour un contact Brevo.
// Contrat de l'API : POST https://api.brevo.com/v3/contacts avec api-key en en-tête.
//
// Configuration (serveur uniquement) :
//   BREVO_API_KEY              clé API Brevo (api-key en en-tête)
//   BREVO_ATTRIBUTS            mapping champ à champ JSON : {"email":"q3_email","PRENOM":"q4_prenom"}
//   BREVO_LIST_IDS             IDs des listes séparées par des virgules (optionnel)
//
// Désactivé tant que BREVO_API_KEY ou BREVO_ATTRIBUTS est vide.

import { connectorTarget } from "./types";
import type { ConnectorDeliveryInput, ConnectorRequest, OutboundConnector } from "./types";

export const BREVO_CONNECTOR_ID = "brevo";
export const BREVO_TARGET = connectorTarget(BREVO_CONNECTOR_ID);

// Seuil pour considérer une valeur comme vide (pas de trim sur les attributs : l'email est unique avec les espaces).
function isEmpty(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === "string") return value.length === 0;
  return false;
}

// Parse le mapping BREVO_ATTRIBUTS : objet JSON ou vide. Un champ source manquant produit une
// valeur null côté Brevo (suppression si null).
type AttributeMapping = Record<string, string>;

function parseAttributesMapping(raw: string | undefined): AttributeMapping | null {
  if (!raw?.trim()) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return parsed as AttributeMapping;
  } catch {
    return null;
  }
}

// Parse BREVO_LIST_IDS : tableau d'entiers ou null.
function parseListIds(raw: string | undefined): number[] | null {
  if (!raw?.trim()) return null;
  const parts = raw.split(",").map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) return null;
  const ids: number[] = [];
  for (const part of parts) {
    const n = Number(part);
    if (Number.isFinite(n) && Number.isInteger(n) && n > 0) ids.push(n);
    else return null; // Un élément invalide : aucun ID valide.
  }
  return ids.length > 0 ? ids : null;
}

export type BrevoConfig = {
  apiKey: string | null;
  attributesMapping: AttributeMapping | null;
  listIds: number[] | null;
};

type Env = Record<string, string | undefined>;

export function brevoConfig(env: Env = process.env): BrevoConfig {
  return {
    apiKey: env.BREVO_API_KEY?.trim() || null,
    attributesMapping: parseAttributesMapping(env.BREVO_ATTRIBUTS),
    listIds: parseListIds(env.BREVO_LIST_IDS),
  };
}

// Construit le corps de la requête Brevo à partir des données de soumission et du mapping.
// Si le mapping est vide ou invalide, la requête est impossible : la configuration est
// incomplète même si BREVO_API_KEY est présent.
function buildBrevoAttributes(input: ConnectorDeliveryInput, mapping: AttributeMapping): Record<string, unknown> | null {
  const attributes: Record<string, unknown> = {};
  let hasEmail = false;

  for (const [targetAttr, sourceKey] of Object.entries(mapping)) {
    const value = (input.submission.data as Record<string, unknown>)[sourceKey];
    // On ne transmet pas les valeurs undefined/null si le mapping demande une suppression.
    // Brevo : null = supprimer l'attribut. On garde les chaînes vides.
    attributes[targetAttr] = value;
    if (targetAttr.toUpperCase() === "EMAIL") hasEmail = !isEmpty(value);
  }

  // Sans email valide, Brevo rejette la création/mise à jour.
  if (!hasEmail) return null;
  return attributes;
}

export function createBrevoConnector(env: Env = process.env): OutboundConnector {
  return {
    id: BREVO_CONNECTOR_ID,
    isEnabled() {
      const config = brevoConfig(env);
      return Boolean(config.apiKey && config.attributesMapping);
    },
    isConfigured() {
      const config = brevoConfig(env);
      return Boolean(config.apiKey && config.attributesMapping);
    },
    buildRequest(input: ConnectorDeliveryInput, /* now?: Date */): ConnectorRequest {
      const config = brevoConfig(env);

      // Messages d'erreur sans valeur de secret : ils sont stockés dans Delivery.lastError.
      if (!config.apiKey) throw new Error("Connecteur Brevo : BREVO_API_KEY absente");
      if (!config.attributesMapping) throw new Error("Connecteur Brevo : BREVO_ATTRIBUTS absent ou invalide");

      const attributes = buildBrevoAttributes(input, config.attributesMapping);
      if (!attributes) throw new Error("Connecteur Brevo : aucune adresse email mappée dans les réponses");

      // Corps identique à chaque tentative (même deliveryId, même idempotencyKey).
      const body = JSON.stringify({
        attributes,
        listIds: config.listIds ?? [],
        updateEnabled: true,
      });

      return {
        url: "https://api.brevo.com/v3/contacts",
        body,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "api-key": config.apiKey,
          "Idempotency-Key": input.submission.idempotencyKey,
        },
      };
    },
  };
}
