import { defineLogicFunction } from 'twenty-sdk/define';
import { Response, type RoutePayload } from 'twenty-sdk/logic-function';

import { CONSOLE_API_LOGIC_FUNCTION_UNIVERSAL_IDENTIFIER } from 'src/constants/universal-identifiers';
import { handleConsoleApi, type FetchLike } from 'src/lib/console-api';

// Route de la console Trameforms : POST /s/trameforms/api, authentifiée Twenty
// (isAuthRequired: true) — seuls les membres de l'espace authentifiés peuvent l'appeler. Le
// handler relaie l'action demandée vers l'API v1 de Trameforms avec la clé des réglages de
// l'app, qui ne quitte jamais le serveur.
const fetchImpl: FetchLike = async (url, init) => {
  const response = await fetch(url, { method: init.method, headers: init.headers, body: init.body });
  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  return { status: response.status, body };
};

export const handler = async (event: RoutePayload) => {
  const result = await handleConsoleApi({
    body: event.body,
    env: process.env,
    fetchImpl,
    log: (message) => console.log(message),
  });
  return new Response(result.body, { status: result.status, headers: { 'content-type': 'application/json' } });
};

export default defineLogicFunction({
  universalIdentifier: CONSOLE_API_LOGIC_FUNCTION_UNIVERSAL_IDENTIFIER,
  name: 'trameforms-console-api',
  description:
    'Relays authenticated console actions (list, create, draft, publish, mapping, submissions, delivery retry) to the Trameforms v1 API with the server-held API key.',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: {
    path: '/trameforms/api',
    httpMethod: 'POST',
    isAuthRequired: true,
    forwardedRequestHeaders: ['content-type'],
  },
});
