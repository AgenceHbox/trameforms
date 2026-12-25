import { createHmac, timingSafeEqual } from "node:crypto";

// Signature des webhooks sortants : en-tête `X-HBox-Signature: sha256=<hex>` calculé sur le
// corps exact envoyé. Côté n8n, recalculer le HMAC avec le même secret avant tout traitement.
export function signBody(body: string, secret: string): string {
  return `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
}

export function verifySignature(body: string, secret: string, header: string | null): boolean {
  if (!header) return false;
  const expected = Buffer.from(signBody(body, secret));
  const received = Buffer.from(header);
  return expected.length === received.length && timingSafeEqual(expected, received);
}
