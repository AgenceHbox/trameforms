// Clés API (ADR 0001 §7) : `tfk_<prefix 8>_<secret 32, base62>` (~190 bits). Stockage : `prefix` +
// `SHA-256(secret complet)` (un hachage lent est inutile vu l'entropie). Comparaison à temps constant.
// La clé n'est affichée qu'une fois ; transport `Authorization: Bearer tfk_…` uniquement.

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
export const API_KEY_PREFIX_LENGTH = 8;
export const API_KEY_SECRET_LENGTH = 32;
const API_KEY_PATTERN = /^tfk_([A-Za-z0-9]{8})_([A-Za-z0-9]{32})$/;

function randomBase62(length: number): string {
  const bytes = randomBytes(length);
  let out = "";
  for (const byte of bytes) out += BASE62[byte % BASE62.length];
  return out;
}

export type GeneratedApiKey = {
  // Secret complet affiché une seule fois à la création.
  secret: string;
  // Préfixe affiché ensuite (reconnaissance, dernière utilisation).
  prefix: string;
  // Empreinte SHA-256 stockée en base.
  hash: string;
};

export function generateApiKey(): GeneratedApiKey {
  const prefix = randomBase62(API_KEY_PREFIX_LENGTH);
  const body = randomBase62(API_KEY_SECRET_LENGTH);
  const secret = `tfk_${prefix}_${body}`;
  return { secret, prefix, hash: hashApiKey(secret) };
}

export function hashApiKey(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

// Comparaison à temps constant de l'empreinte (un mauvais préfixe ne fuite pas le bon).
export function verifyApiKey(secret: string, hash: string): boolean {
  const actual = Buffer.from(hashApiKey(secret), "hex");
  const expected = Buffer.from(hash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// Préfixe d'une clé bien formée, sinon null.
export function prefixOf(secret: string): string | null {
  const match = API_KEY_PATTERN.exec(secret);
  return match ? match[1] : null;
}

export function isValidApiKeyFormat(secret: string): boolean {
  return API_KEY_PATTERN.test(secret);
}
