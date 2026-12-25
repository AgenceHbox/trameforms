import { createHmac } from "node:crypto";

// IP conservée uniquement sous forme d'empreinte, pour repérer les abus sans la stocker.
// Derrière Traefik, `X-Forwarded-For` est posé par le proxy.
export function hashIp(headers: Headers): string | null {
  const ip = headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip");
  const key = process.env.ALTCHA_HMAC_KEY;
  if (!ip || !key) return null;
  return createHmac("sha256", key).update(ip).digest("hex");
}
