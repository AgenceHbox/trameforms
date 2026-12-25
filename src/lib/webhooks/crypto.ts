// Chiffrement des secrets de points de terminaison webhook (ADR 0001 §7) : AES-256-GCM, nonce
// aléatoire, clé `TRAMEFORMS_ENCRYPTION_KEY` (32 octets, base64). Le secret n'est déchiffré qu'à la
// volée, au moment de signer, et jamais journalisé.

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const KEY_BYTES = 32;

function decodeKey(keyB64: string): Buffer {
  const key = Buffer.from(keyB64, "base64");
  if (key.length !== KEY_BYTES) {
    throw new Error("TRAMEFORMS_ENCRYPTION_KEY doit valoir 32 octets encodés en base64");
  }
  return key;
}

export function encryptSecret(plain: string, keyB64: string): string {
  const key = decodeKey(keyB64);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv.toString("base64url"), ciphertext.toString("base64url"), tag.toString("base64url")].join(".");
}

export function decryptSecret(ciphertext: string, keyB64: string): string {
  const key = decodeKey(keyB64);
  const [ivB64, ctB64, tagB64] = ciphertext.split(".");
  if (!ivB64 || !ctB64 || !tagB64) throw new Error("Secret chiffré invalide");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64url"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ctB64, "base64url")), decipher.final()]).toString("utf8");
}
