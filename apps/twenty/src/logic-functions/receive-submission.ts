import { defineLogicFunction } from 'twenty-sdk/define';
import { Response, type RoutePayload } from 'twenty-sdk/logic-function';

import { RECEIVE_SUBMISSION_LOGIC_FUNCTION_UNIVERSAL_IDENTIFIER } from 'src/constants/universal-identifiers';
import { DESCRIBE_EVENT, handleDescribe } from 'src/lib/describe';
import { RestTwentyGateway } from 'src/lib/gateway';
import { handleDelivery } from 'src/lib/handle-delivery';

// Route publique des livraisons Trameforms : POST /s/trameforms/submissions.
// Pas d'authentification Twenty (isAuthRequired: false) : l'authenticité repose sur la signature
// HMAC horodatée, vérifiée sur le corps brut avec le secret des réglages de l'app.
export const handler = async (event: RoutePayload) => {
  const request = { headers: event.headers ?? {}, rawBody: event.rawBody, isBase64Encoded: event.isBase64Encoded };
  const log = (message: string) => console.log(message);
  // `crm.describe` (lot M5) : requête signée en lecture seule, sans écriture. Les autres requêtes
  // (dont `submission.created`, explicite ou implicite) restent des livraisons.
  const eventName = (event.headers?.['x-trameforms-event'] ?? '').trim();
  if (eventName === DESCRIBE_EVENT) {
    const result = handleDescribe({ request, env: process.env, log });
    return new Response(result.body, { status: result.status, headers: { 'content-type': 'application/json' } });
  }
  const result = await handleDelivery({ request, env: process.env, gateway: new RestTwentyGateway(), log });
  return new Response(result.body, { status: result.status, headers: { 'content-type': 'application/json' } });
};

export default defineLogicFunction({
  universalIdentifier: RECEIVE_SUBMISSION_LOGIC_FUNCTION_UNIVERSAL_IDENTIFIER,
  name: 'receive-trameforms-submission',
  description: 'Receives a signed Trameforms submission and attaches it to People, Companies and notes.',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: {
    path: '/trameforms/submissions',
    httpMethod: 'POST',
    isAuthRequired: false,
    forwardedRequestHeaders: [
      'content-type',
      'idempotency-key',
      'x-trameforms-signature',
      'x-trameforms-event',
      'x-trameforms-delivery',
    ],
  },
});
