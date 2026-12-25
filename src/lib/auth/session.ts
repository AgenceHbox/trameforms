// Session d'administration par appartenance (ADR 0001 §9 et §13). Remplace l'ancien compte unique
// `admin-auth.ts` (variables ADMIN_EMAIL / ADMIN_PASSWORD_HASH / ADMIN_SESSION_SECRET) : l'utilisateur
// vit en base (`User`), son rôle découle de son `Membership` dans l'espace courant, le mot de passe est
// haché en **argon2id** et la session est un jeton aléatoire signé (HMAC-SHA256), dont seule
// l'empreinte SHA-256 est conservée en base (`Session.tokenHash`) — révocation, expiration et limite
// d'inactivité deviennent possibles.
//
// Aucun secret côté navigateur : le mot de passe n'est vérifié que sur le serveur et le cookie est
// httpOnly. `node:crypto` + `hash-wasm` (argon2id WASM) uniquement.

import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { argon2id } from "hash-wasm";

// --- Mots de passe --------------------------------------------------------------------------------
//
// argon2id, paramètres OWASP « minimum » (mémoire 19 Mio, 2 itérations, 1 voie). Un hachage de mot de
// passe est rare (connexion, création de compte) : ce coût est acceptable ; les tests restent rapides.

const ARGON2 = { memoryKiB: 19456, iterations: 2, parallelism: 1, hashLength: 32 } as const;

// Empreinte auto-descriptive au format PHC : $argon2id$v=19$m=19456,t=2,p=1$<sel>$<empreinte>.
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = (await argon2id({
    password,
    salt,
    parallelism: ARGON2.parallelism,
    iterations: ARGON2.iterations,
    memorySize: ARGON2.memoryKiB,
    hashLength: ARGON2.hashLength,
    outputType: "binary",
  })) as Uint8Array;
  return [
    "$argon2id",
    "v=19",
    `m=${ARGON2.memoryKiB},t=${ARGON2.iterations},p=${ARGON2.parallelism}`,
    salt.toString("base64url"),
    Buffer.from(hash).toString("base64url"),
  ].join("$");
}

// Vérifie un mot de passe contre une empreinte argon2id (format PHC) ou une empreinte scrypt héritée
// (ancien `admin-auth.ts`). La forme scrypt est acceptée uniquement pour la migration douce du compte
// existant : tout nouveau hachage passe par argon2id.
export async function verifyPassword(password: string, stored: string | null | undefined): Promise<boolean> {
  if (!password || !stored) return false;
  if (stored.startsWith("$argon2id$")) return verifyArgon2id(password, stored);
  if (stored.startsWith("scrypt$")) return verifyScrypt(password, stored);
  return false;
}

// Vrai si l'empreinte est au format hérité (scrypt) et devrait être ré-hashée en argon2id.
export function isLegacyHash(stored: string | null | undefined): boolean {
  return !!stored && stored.startsWith("scrypt$");
}

interface Argon2Params {
  m: number; // mémoire en Kio
  t: number; // itérations
  p: number; // parallélisme
}

function parseArgon2(stored: string): { salt: Buffer; hash: Buffer; params: Argon2Params } | null {
  // ["", "argon2id", "v=19", "m=19456,t=2,p=1", "<sel>", "<empreinte>"]
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[1] !== "argon2id" || parts[2] !== "v=19") return null;
  const m = /(?:^|,)m=(\d+)/.exec(parts[3]);
  const t = /(?:^|,)t=(\d+)/.exec(parts[3]);
  const p = /(?:^|,)p=(\d+)/.exec(parts[3]);
  if (!m || !t || !p) return null;
  const params = { m: Number(m[1]), t: Number(t[1]), p: Number(p[1]) };
  // Bornes : une empreinte forgée ne doit pas pouvoir faire exploser la mémoire ou le temps de calcul.
  if (!Number.isInteger(params.m) || !Number.isInteger(params.t) || !Number.isInteger(params.p)) return null;
  if (params.m < 8 * 1024 || params.m > 1024 * 1024) return null;
  if (params.t < 1 || params.t > 100) return null;
  if (params.p < 1 || params.p > 16) return null;
  const salt = Buffer.from(parts[4], "base64url");
  const hash = Buffer.from(parts[5], "base64url");
  if (salt.length === 0 || hash.length === 0) return null;
  return { salt, hash, params };
}

async function verifyArgon2id(password: string, stored: string): Promise<boolean> {
  const parsed = parseArgon2(stored);
  if (!parsed) return false;
  const actual = (await argon2id({
    password,
    salt: parsed.salt,
    parallelism: parsed.params.p,
    iterations: parsed.params.t,
    memorySize: parsed.params.m,
    hashLength: parsed.hash.length,
    outputType: "binary",
  })) as Uint8Array;
  return timingSafeEqual(Buffer.from(actual), parsed.hash);
}

// --- Empreinte scrypt héritée (ancien admin-auth.ts) ---------------------------------------------
// Conservée uniquement pour accepter le mot de passe du compte historique pendant la migration douce.

function verifyScrypt(password: string, stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, n, r, p, saltB64, keyB64] = parts;
  const params = { N: Number(n), r: Number(r), p: Number(p) };
  if (!Number.isInteger(params.N) || !Number.isInteger(params.r) || !Number.isInteger(params.p)) return false;
  if (params.N < 1024 || params.N > 1 << 20 || params.r < 1 || params.r > 32 || params.p < 1 || params.p > 16) {
    return false;
  }
  const expected = Buffer.from(keyB64, "base64url");
  if (expected.length === 0) return false;
  const actual = scryptSync(password, Buffer.from(saltB64, "base64url"), expected.length, {
    N: params.N,
    r: params.r,
    p: params.p,
  });
  return timingSafeEqual(actual, expected);
}

// --- Jeton de session -----------------------------------------------------------------------------
//
// Le cookie porte `<jeton>.<signature>`, où `<jeton>` est 256 bits aléatoires (base64url) et
// `<signature>` = HMAC-SHA256(SESSION_SECRET, jeton). La signature lie la valeur au secret du serveur
// (ADR §9 « cookie signé ») ; la base ne stocke que SHA-256(jeton), si bien qu'une session volée est
// révocable et qu'une fuite de la base ne compromet pas les jetons.

export const SESSION_COOKIE = "tf_session";
export const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 jours, durée de vie maximale (ADR §13)
export const SESSION_IDLE_MS = 12 * 60 * 60 * 1000; // 12 h d'inactivité (ADR §13)

export function generateSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function signToken(token: string, secret: string): string {
  const signature = createHmac("sha256", secret).update(token).digest("base64url");
  return `${token}.${signature}`;
}

// Renvoie le jeton si l'enveloppe est authentique, sinon null (jamais d'exception : un cookie
// invalide est un visiteur anonyme, pas une erreur).
export function verifySignedToken(cookie: string | undefined, secret: string | undefined): string | null {
  if (!cookie || !secret) return null;
  const dot = cookie.lastIndexOf(".");
  if (dot <= 0) return null;
  const token = cookie.slice(0, dot);
  const given = Buffer.from(cookie.slice(dot + 1), "base64url");
  const expected = createHmac("sha256", secret).update(token).digest();
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return token;
}
