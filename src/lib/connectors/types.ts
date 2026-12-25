// Interface d'un connecteur sortant : une cible de livraison nommée, dont l'adresse et les secrets
// vivent dans la configuration du serveur (jamais en base, jamais dans le navigateur).
//
// Une livraison de l'outbox désigne un connecteur par `targetUrl = "connector:<id>"` au lieu d'une
// URL : la cible réelle est résolue à chaque tentative, une rotation de secret ou un changement
// d'adresse s'applique donc aussi aux livraisons en attente. Ce découplage prépare le cloisonnement
// futur du connecteur dans un service séparé : il n'a besoin que de la livraison et de ce contrat.

export const CONNECTOR_TARGET_PREFIX = "connector:";

export type ConnectorDeliveryInput = {
  deliveryId: string;
  submission: {
    id: string;
    idempotencyKey: string;
    createdAt: Date;
    data: Record<string, unknown>;
  };
  form: { id: string; slug: string; title: string };
  formVersion: { version: number; schema: unknown };
  crmMapping?: unknown;
  crmMappingRevision?: number | null;
};

export type ConnectorRequest = {
  url: string;
  body: string;
  headers: Record<string, string>;
};

export interface OutboundConnector {
  readonly id: string;
  // Adresse renseignée : chaque soumission crée une livraison vers ce connecteur, même si la
  // configuration est incomplète (la livraison échoue alors avec un diagnostic, sans être perdue).
  isEnabled(): boolean;
  // Configuration complète et valide (adresse + secret).
  isConfigured(): boolean;
  // Requête prête à envoyer, signée au moment de l'appel. Lève une erreur sans secret si la
  // configuration est incomplète : la livraison reste en attente et sera rejouée.
  buildRequest(input: ConnectorDeliveryInput, now?: Date): ConnectorRequest;
}

export function connectorTarget(id: string): string {
  return `${CONNECTOR_TARGET_PREFIX}${id}`;
}

export function connectorIdOf(targetUrl: string): string | null {
  return targetUrl.startsWith(CONNECTOR_TARGET_PREFIX) ? targetUrl.slice(CONNECTOR_TARGET_PREFIX.length) : null;
}
