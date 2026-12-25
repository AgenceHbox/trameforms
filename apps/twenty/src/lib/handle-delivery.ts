import type { TwentyGateway } from './gateway';
import { parsePayload } from './payload';
import { processSubmission, type ProcessResult } from './process-submission';
import { DEFAULT_TOLERANCE_SECONDS, verifySignatureHeader } from './signature';

// Réception d'une livraison Trameforms, indépendante du runtime Twenty (testable seule) :
// corps brut → signature (secret serveur, fenêtre anti-rejeu, comparaison en temps constant)
// → contrat v1 → traitement idempotent. Les journaux ne contiennent ni secret ni donnée saisie.

export const MAX_BODY_BYTES = 1_000_000;

export type DeliveryRequest = {
  headers: Record<string, string | undefined>;
  rawBody?: string;
  isBase64Encoded?: boolean;
};

export type DeliveryEnv = Record<string, string | undefined>;

export type HandleOptions = {
  request: DeliveryRequest;
  env: DeliveryEnv;
  gateway: TwentyGateway;
  now?: Date;
  log?: (message: string) => void;
};

export function toleranceSeconds(env: DeliveryEnv): number {
  const value = Number(env.TRAMEFORMS_SIGNATURE_TOLERANCE_SECONDS);
  // Fenêtre bornée : trop courte, les horloges dérivent ; trop longue, le rejeu redevient possible.
  return Number.isFinite(value) && value > 0 ? Math.min(Math.max(Math.round(value), 60), 900) : DEFAULT_TOLERANCE_SECONDS;
}

export function receiverSecrets(env: DeliveryEnv): string[] {
  return [env.TRAMEFORMS_WEBHOOK_SECRET, env.TRAMEFORMS_WEBHOOK_SECRET_PREVIOUS]
    .map((secret) => secret?.trim() ?? '')
    .filter((secret) => secret.length > 0 && secret !== '[REDACTED]');
}

export function decodeBody(request: DeliveryRequest): string | null {
  if (typeof request.rawBody !== 'string') return null;
  return request.isBase64Encoded ? Buffer.from(request.rawBody, 'base64').toString('utf8') : request.rawBody;
}

const reject = (status: number, error: string): ProcessResult => ({ status, body: { ok: false, error } });

export async function handleDelivery({ request, env, gateway, now = new Date(), log = () => undefined }: HandleOptions): Promise<ProcessResult> {
  const deliveryId = request.headers['x-trameforms-delivery']?.slice(0, 64) ?? '-';
  const secrets = receiverSecrets(env);
  if (secrets.length === 0) {
    log(`trameforms: livraison ${deliveryId} refusée (secret non configuré)`);
    return reject(503, 'receiver_not_configured');
  }

  const rawBody = decodeBody(request);
  if (rawBody === null) {
    // Sans corps brut, la signature ne peut pas être vérifiée : refus, jamais de repli sur le corps analysé.
    log(`trameforms: livraison ${deliveryId} refusée (corps brut indisponible)`);
    return reject(400, 'raw_body_unavailable');
  }
  if (Buffer.byteLength(rawBody, 'utf8') > MAX_BODY_BYTES) return reject(413, 'payload_too_large');

  const verified = verifySignatureHeader({
    header: request.headers['x-trameforms-signature'],
    rawBody,
    secrets,
    now,
    toleranceSeconds: toleranceSeconds(env),
  });
  if (!verified.ok) {
    log(`trameforms: livraison ${deliveryId} refusée (signature ${verified.reason})`);
    return reject(401, `signature_${verified.reason}`);
  }

  const parsed = parsePayload(rawBody);
  if (!parsed.ok) {
    log(`trameforms: livraison ${deliveryId} refusée (${parsed.error})`);
    return reject(parsed.status, parsed.error);
  }
  const headerKey = request.headers['idempotency-key'];
  if (headerKey && headerKey !== parsed.payload.idempotencyKey) return reject(400, 'idempotency_key_mismatch');

  const result = await processSubmission({
    payload: parsed.payload,
    gateway,
    defaultMapping: env.TRAMEFORMS_DEFAULT_MAPPING,
    acceptPayloadMapping: env.TRAMEFORMS_ACCEPT_PAYLOAD_MAPPING !== 'false',
    now,
    log,
  });
  log(
    `trameforms: livraison ${deliveryId} → HTTP ${result.status}` +
      (result.body.duplicate ? ' (doublon ignoré)' : '') +
      (result.body.status ? ` statut ${result.body.status}` : '') +
      (result.body.error ? ` (${result.body.error})` : ''),
  );
  return result;
}
