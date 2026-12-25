import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret } from "./crypto";

const KEY = Buffer.alloc(32, 7).toString("base64");

describe("chiffrement des secrets webhook (AES-256-GCM)", () => {
  it("aller-retour, nonce aléatoire (deux chiffrements diffèrent)", () => {
    const plain = "secret-webhook-zztest-0123456789";
    const a = encryptSecret(plain, KEY);
    const b = encryptSecret(plain, KEY);
    expect(a).not.toBe(b);
    expect(decryptSecret(a, KEY)).toBe(plain);
    expect(decryptSecret(b, KEY)).toBe(plain);
  });

  it("refuse une clé de mauvaise longueur", () => {
    const bad = Buffer.alloc(16, 1).toString("base64");
    expect(() => encryptSecret("x", bad)).toThrow(/32 octets/);
    expect(() => decryptSecret("a.b.c", bad)).toThrow(/32 octets/);
  });

  it("refuse un chiffré altéré (authentification)", () => {
    const ciphertext = encryptSecret("secret", KEY);
    const parts = ciphertext.split(".");
    parts[1] = Buffer.from(parts[1].slice(0, -1)).toString("base64url");
    expect(() => decryptSecret(parts.join("."), KEY)).toThrow();
  });
});
