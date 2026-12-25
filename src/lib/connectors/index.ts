import { createBrevoConnector, BREVO_CONNECTOR_ID, BREVO_TARGET } from "./brevo";
import { createTwentyConnector, TWENTY_CONNECTOR_ID } from "./twenty";
import type { OutboundConnector } from "./types";

type Env = Record<string, string | undefined>;

// Registre des connecteurs connus de l'outbox (`targetUrl = "connector:<id>"`).
const factories: Record<string, (env?: Env) => OutboundConnector> = {
  [BREVO_CONNECTOR_ID]: createBrevoConnector,
  [TWENTY_CONNECTOR_ID]: createTwentyConnector,
};

export function getConnector(id: string, env: Env = process.env): OutboundConnector | null {
  const factory = factories[id];
  return factory ? factory(env) : null;
}

// Connecteurs activés sur cette instance : chaque soumission leur crée une livraison.
export function enabledConnectorIds(env: Env = process.env): string[] {
  return Object.keys(factories).filter((id) => factories[id](env).isEnabled());
}

export { BREVO_TARGET, BREVO_CONNECTOR_ID, TWENTY_CONNECTOR_ID };

