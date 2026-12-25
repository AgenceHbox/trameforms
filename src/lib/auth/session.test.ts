import { describe, expect, it } from "vitest";
import { scryptSync } from "node:crypto";
import {
  generateSessionToken,
  hashPassword,
  hashToken,
  isLegacyHash,
  signToken,
  verifyPassword,
  verifySignedToken,
} from "./session";

// Empreinte scrypt au format hérité (ancien admin-auth.ts) : « mot-de-passe-très-long », sel et
// empreinte fixes. Servira à vérifier l'acceptation du compte historique pendant la migration douce.
const LEGACY_SCRYPT = (() => {
  const salt = Buffer.alloc(16, 7); // sel déterministe pour un test stable
  const key = scryptSync("mot-de-passe-très-long", salt, 32, { N: 16384, r: 8, p: 1 });
  return ["scrypt", 16384, 8, 1, salt.toString("base64url"), key.toString("base64url")].join("$");
})();

describe("hashPassword / verifyPassword (argon2id)", () => {
  it("accepte le bon mot de passe et refuse les autres", async () => {
    const stored = await hashPassword("mot-de-passe-très-long");
    expect(stored.startsWith("$argon2id$v=19$m=19456,t=2,p=1$")).toBe(true);
    expect(await verifyPassword("mot-de-passe-très-long", stored)).toBe(true);
    expect(await verifyPassword("mot-de-passe-tres-long", stored)).toBe(false);
    expect(await verifyPassword("", stored)).toBe(false);
  });

  it("produit deux empreintes différentes pour un même mot de passe (sel aléatoire)", async () => {
    const [a, b] = await Promise.all([hashPassword("identique"), hashPassword("identique")]);
    expect(a).not.toBe(b);
  });

  it("refuse un hash absent, malformé ou aux paramètres aberrants", async () => {
    expect(await verifyPassword("x", undefined)).toBe(false);
    expect(await verifyPassword("x", "")).toBe(false);
    expect(await verifyPassword("x", "bcrypt$1$2$3$4$5")).toBe(false);
    expect(await verifyPassword("x", "$argon2id$v=19$m=19456,t=2,p=1")).toBe(false);
    expect(await verifyPassword("x", "$argon2id$v=18$m=19456,t=2,p=1$c2FsdA$aGVsbG8")).toBe(false);
    expect(await verifyPassword("x", "$argon2id$v=19$m=4,t=2,p=1$c2FsdA$aGVsbG8")).toBe(false);
    expect(await verifyPassword("x", "$argon2id$v=19$m=19456,t=1000,p=1$c2FsdA$aGVsbG8")).toBe(false);
    expect(await verifyPassword("x", "$argon2id$v=19$m=19456,t=2,p=64$c2FsdA$aGVsbG8")).toBe(false);
  });
});

describe("compatibilité scrypt héritée (migration douce)", () => {
  it("accepte encore l'empreinte scrypt de l'ancien compte administrateur", async () => {
    expect(await verifyPassword("mot-de-passe-très-long", LEGACY_SCRYPT)).toBe(true);
    expect(await verifyPassword("autre-mot-de-passe", LEGACY_SCRYPT)).toBe(false);
  });

  it("signale l'empreinte héritée pour ré-hachage", async () => {
    expect(isLegacyHash(LEGACY_SCRYPT)).toBe(true);
    expect(isLegacyHash(await hashPassword("moderne"))).toBe(false);
    expect(isLegacyHash(null)).toBe(false);
  });
});

describe("jeton de session", () => {
  const secret = "secret-de-test-32-octets-minimum!!";

  it("signe puis vérifie un jeton valide", () => {
    const token = generateSessionToken();
    const cookie = signToken(token, secret);
    expect(verifySignedToken(cookie, secret)).toBe(token);
    expect(hashToken(token)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("rejette un jeton absent, sans secret, malformé ou falsifié", () => {
    const token = generateSessionToken();
    const cookie = signToken(token, secret);
    expect(verifySignedToken(undefined, secret)).toBeNull();
    expect(verifySignedToken(cookie, undefined)).toBeNull();
    expect(verifySignedToken("", secret)).toBeNull();
    expect(verifySignedToken("pas-un-jeton", secret)).toBeNull();
    expect(verifySignedToken(".signature", secret)).toBeNull();
    const [, signature] = cookie.split(".");
    expect(verifySignedToken(`${generateSessionToken()}.${signature}`, secret)).toBeNull();
    expect(verifySignedToken(cookie, "autre-secret")).toBeNull();
  });

  it("génère des jetons distincts (256 bits aléatoires)", () => {
    expect(generateSessionToken()).not.toBe(generateSessionToken());
    expect(generateSessionToken().length).toBeGreaterThanOrEqual(43); // 32 octets en base64url
  });
});
