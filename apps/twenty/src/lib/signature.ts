import { createHmac, timingSafeEqual } from "node:crypto";

// Signature horodatée des livraisons des connecteurs (contrat `trameforms.submission.v1`).
//
//   X-Trameforms-Signature: t=<secondes Unix>,v1=<hex>[,v1=<hex>]
//   v1 = HMAC-SHA256(secret, "<t>.<corps brut>") en hexadécimal minuscule
//
// Pendant une rotation, l'émetteur signe avec le secret courant ET le précédent (deux `v1`) ; le
// récepteur accepte la requête si l'un de ses secrets produit l'un des `v1`. Le récepteur refuse un
// horodatage hors de sa fenêtre (300 s par défaut) : une requête capturée ne se rejoue pas plus tard.
// Copie conforme de src/lib/connectors/signature.ts (côté Trameforms) : les deux paquets sont
// indépendants (dépendances et build séparés). Le vecteur de test commun, vérifié par les deux
// suites, est dans docs/twenty-connecteur.md.

export const SIGNATURE_HEADER = "X-Trameforms-Signature";
export const DEFAULT_TOLERANCE_SECONDS = 300;

export function computeSignature(secret: string, timestamp: number, rawBody: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${rawBody}`, "utf8").digest("hex");
}

export function signatureHeader(secrets: readonly string[], rawBody: string, now: Date = new Date()): string {
  const usable = secrets.filter((secret) => secret.length > 0);
  if (usable.length === 0) throw new Error("Aucun secret de signature configuré");
  const timestamp = Math.floor(now.getTime() / 1000);
  return [`t=${timestamp}`, ...usable.map((secret) => `v1=${computeSignature(secret, timestamp, rawBody)}`)].join(",");
}

export type ParsedSignature = { timestamp: number; signatures: string[] };

export function parseSignatureHeader(header: string | null | undefined): ParsedSignature | null {
  if (!header || header.length > 1024) return null;
  let timestamp: number | null = null;
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const index = part.indexOf("=");
    if (index <= 0) return null;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key === "t") {
      if (!/^\d{1,12}$/.test(value) || timestamp !== null) return null;
      timestamp = Number(value);
    } else if (key === "v1") {
      if (!/^[0-9a-f]{64}$/.test(value)) return null;
      signatures.push(value);
    }
    // Autres schémas (v2…) ignorés : compatibilité ascendante.
  }
  if (timestamp === null || signatures.length === 0 || signatures.length > 4) return null;
  return { timestamp, signatures };
}

export type VerifyResult =
  | { ok: true; timestamp: number }
  | { ok: false; reason: "missing" | "malformed" | "expired" | "mismatch" | "no_secret" };

export function verifySignatureHeader(options: {
  header: string | null | undefined;
  rawBody: string;
  secrets: readonly string[];
  now?: Date;
  toleranceSeconds?: number;
}): VerifyResult {
  const secrets = options.secrets.filter((secret) => secret.length > 0);
  if (secrets.length === 0) return { ok: false, reason: "no_secret" };
  if (!options.header) return { ok: false, reason: "missing" };
  const parsed = parseSignatureHeader(options.header);
  if (!parsed) return { ok: false, reason: "malformed" };
  const nowSeconds = Math.floor((options.now ?? new Date()).getTime() / 1000);
  const tolerance = options.toleranceSeconds ?? DEFAULT_TOLERANCE_SECONDS;
  if (Math.abs(nowSeconds - parsed.timestamp) > tolerance) return { ok: false, reason: "expired" };

  let matched = false;
  for (const secret of secrets) {
    const expected = Buffer.from(computeSignature(secret, parsed.timestamp, options.rawBody), "hex");
    for (const candidate of parsed.signatures) {
      const received = Buffer.from(candidate, "hex");
      // Pas de sortie anticipée : même durée quel que soit le secret qui correspond.
      if (received.length === expected.length && timingSafeEqual(received, expected)) matched = true;
    }
  }
  return matched ? { ok: true, timestamp: parsed.timestamp } : { ok: false, reason: "mismatch" };
}
