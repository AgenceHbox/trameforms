import { describeTargetCatalog, type DescribeCatalog } from './mapping-editor';
import { decodeBody, receiverSecrets, toleranceSeconds } from './handle-delivery';
import { verifySignatureHeader } from './signature';

// Requête signée `crm.describe` (plan d'interface §6.3, lot M5) : l'admin Trameforms interroge
// l'app Twenty pour connaître les champs qu'un formulaire est autorisé à remplir (Personne et
// Entreprise). Authentification et horodatage IDENTIQUES aux livraisons (signature HMAC sur le
// corps brut, fenêtre anti-rejeu), mais AUCUNE écriture : la réponse est calculée à partir d'un
// catalogue pur, filtré par `isAllowedTargetPath` (jamais un champ système ni une relation).
//
// Le corps envoyé par Trameforms est `{ "schema": "trameforms.submission.v1", "event": "crm.describe" }` :
// une app Trameforms trop ancienne (qui ne connaît pas cet événement) le traite comme une livraison
// et répond 422 `unsupported_event` — l'admin le traduit en « mettez à jour l'app Trameforms dans
// Twenty ».

export const DESCRIBE_EVENT = 'crm.describe';
export const APP_VERSION = '2.54.0';
export const CAPABILITIES = ['crm-mapping-in-payload', 'describe'] as const;

export type DescribeRequest = { headers: Record<string, string | undefined>; rawBody?: string; isBase64Encoded?: boolean };
export type DescribeResult = { status: number; body: Record<string, unknown> };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export function handleDescribe(options: {
  request: DescribeRequest;
  env: Record<string, string | undefined>;
  now?: Date;
  log?: (message: string) => void;
}): DescribeResult {
  const { request, env, now = new Date(), log = () => undefined } = options;
  const secrets = receiverSecrets(env);
  if (secrets.length === 0) {
    log('trameforms: crm.describe refusé (secret non configuré)');
    return { status: 503, body: { ok: false, error: 'receiver_not_configured' } };
  }
  const rawBody = decodeBody(request);
  if (rawBody === null) return { status: 400, body: { ok: false, error: 'raw_body_unavailable' } };

  const verified = verifySignatureHeader({
    header: request.headers['x-trameforms-signature'],
    rawBody,
    secrets,
    now,
    toleranceSeconds: toleranceSeconds(env),
  });
  if (!verified.ok) return { status: 401, body: { ok: false, error: `signature_${verified.reason}` } };

  // Le corps doit porter le même événement que l'en-tête : un `crm.describe` ne passe jamais pour
  // une livraison, et réciproquement (l'événement n'est pas couvert par la signature, on le recoupe).
  let event = '';
  try {
    const value: unknown = JSON.parse(rawBody);
    if (isObject(value) && typeof value.event === 'string') event = value.event;
  } catch {
    return { status: 400, body: { ok: false, error: 'invalid_describe' } };
  }
  if (event !== DESCRIBE_EVENT) return { status: 400, body: { ok: false, error: 'invalid_describe' } };

  const catalog: DescribeCatalog = describeTargetCatalog();
  return { status: 200, body: { ok: true, appVersion: APP_VERSION, capabilities: CAPABILITIES, catalog } };
}
