// Anti-spam ALTCHA : preuve de travail calculée par le navigateur, sans service tiers ni cookie.
// Le défi expire au bout de 10 minutes et ne peut servir qu'une fois.
//
// Deux usages, inscrits dans le défi (paramètre signé, infalsifiable) :
// - « submit » : envoi d'un formulaire, coût plein, résolu par le widget ;
// - « upload » : dépôt d'une pièce jointe (POST /api/uploads), coût réduit (moins d'une seconde)
//   car le navigateur en résout un par fichier. Un défi « upload » est refusé à l'envoi, et
//   inversement : le défi bon marché ne peut pas remplacer celui de la soumission.
//
// Espace du défi (ADR 0001 §6.4) : l'espace est inscrit dans les données signées du défi (espace
// `default` en self-hosted). La vérification n'accepte qu'un défi émis pour l'espace de la requête,
// résolu par l'hôte chez l'appelant : un défi obtenu sur l'hôte de A est refusé sur celui de B.
// Seul un défi antérieur à cette règle (sans espace) reste accepté, en self-hosted uniquement.
//
// Anti-rejeu entre processus (ADR 0001 §6.4) : chaque solution vérifiée est inscrite dans la table
// `AltchaReplay` (clé primaire : signature du défi) ; une insertion en conflit est un rejeu. La
// mémoire du processus n'est qu'un premier filtre, la base fait foi : indisponible, elle fait
// refuser la solution (échec fermé), jamais accepter. Le cron purge les lignes expirées.

import { CappedMap, createChallenge, randomInt, verifySolution, type Challenge, type Solution } from "altcha-lib";
import { deriveKey } from "altcha-lib/algorithms/pbkdf2";
import type { Prisma } from "@/generated/prisma/client";
import { getMode } from "./mode";
import { tenantDb } from "./tenant/db";
import { DEFAULT_WORKSPACE_ID, systemContext, type TenantContext } from "./tenant/types";

export type AltchaPurpose = "submit" | "upload";

const ALGORITHM = "PBKDF2/SHA-256";
const TTL_SECONDS = 600;
const DIFFICULTY: Record<AltchaPurpose, { cost: number; counter: [number, number] }> = {
  submit: { cost: 5_000, counter: [5_000, 10_000] },
  upload: { cost: 1_000, counter: [500, 2_000] },
};
// Signature d'un défi : HMAC-SHA-256 du serveur, en hexadécimal (altcha-lib). La vérification
// l'exige égale au calcul du serveur, caractère pour caractère : c'est l'identifiant canonique du
// défi, donc la clé d'anti-rejeu. Réordonner les champs de la charge ou en ajouter ne fabrique pas
// un second identifiant pour une même solution.
const SIGNATURE = /^[0-9a-f]{64}$/;
// Une charge légitime fait moins de 1 000 caractères ; au-delà, rien n'est décodé.
const MAX_PAYLOAD_CHARS = 8_192;
// Marge avant purge : une ligne n'est supprimée que lorsque son défi est expiré depuis au moins
// cette durée (dérive d'horloge entre les serveurs applicatifs et la base).
const PURGE_GRACE_MS = 60_000;

function secrets() {
  const signature = process.env.ALTCHA_HMAC_KEY;
  if (!signature) throw new Error("ALTCHA_HMAC_KEY manquante");
  return { hmacSignatureSecret: signature, hmacKeySignatureSecret: `${signature}:key` };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Seul un code court et alphanumérique (ex. ECONNREFUSED, P1001) est journalisé.
function errorCode(error: unknown): string {
  const code = typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined;
  return typeof code === "string" && /^[A-Z0-9_]{1,32}$/.test(code) ? code : "UNKNOWN";
}

// Ce qui identifie une solution vérifiée pour l'anti-rejeu : la signature du défi et l'expiration
// du défi (données signées), qui borne la vie de la ligne.
type ReplayKey = { signature: string; expiresAt: Date };

// Charge du navigateur : base64 de JSON `{ challenge, solution }`. Toute forme inattendue est
// refusée ici, avant la cryptographie et la base.
function decode(payload: unknown): { challenge: Record<string, unknown>; solution: Record<string, unknown> } | null {
  if (typeof payload !== "string" || payload.length === 0 || payload.length > MAX_PAYLOAD_CHARS) return null;
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(payload, "base64").toString("utf-8"));
  } catch {
    return null;
  }
  if (!isRecord(decoded) || !isRecord(decoded.challenge) || !isRecord(decoded.solution)) return null;
  return { challenge: decoded.challenge, solution: decoded.solution };
}

// Contrôles bon marché sur un défi, avant toute cryptographie : usage, coût, espace, expiration.
// Ces champs n'ont d'autorité que par la signature du défi, vérifiée ensuite : une charge falsifiée
// qui passerait ces contrôles (ex. l'espace réécrit) échoue là.
function replayKeyOf(challenge: Record<string, unknown>, ctx: TenantContext, purpose: AltchaPurpose): ReplayKey | null {
  const signature = challenge.signature;
  if (typeof signature !== "string" || !SIGNATURE.test(signature)) return null;

  const parameters: Record<string, unknown> = isRecord(challenge.parameters) ? challenge.parameters : {};
  const data: Record<string, unknown> = isRecord(parameters.data) ? parameters.data : {};
  // Usage et coût : un défi d'un autre usage ne doit jamais passer.
  if ((data.purpose ?? "submit") !== purpose || parameters.cost !== DIFFICULTY[purpose].cost) return null;

  // Espace : celui du défi doit être celui de la requête. Un défi sans espace (émis avant la
  // règle) n'est accepté qu'en self-hosted, jamais en saas.
  const workspaceId = data.workspaceId;
  if (workspaceId === undefined) {
    if (ctx.mode === "saas") return null;
  } else if (workspaceId !== ctx.workspaceId) {
    return null;
  }

  // Expiration du défi, en secondes Unix : durée de vie de la ligne de rejeu. Ce serveur n'émet
  // jamais de défi sans expiration ; un tel défi est refusé.
  const expiresAt = parameters.expiresAt;
  if (typeof expiresAt !== "number" || !Number.isFinite(expiresAt)) return null;
  const expiry = new Date(expiresAt * 1000);
  if (Number.isNaN(expiry.getTime())) return null;

  return { signature, expiresAt: expiry };
}

// Issue de l'inscription en base d'une solution vérifiée.
type ReplayOutcome = "stored" | "replay" | "unavailable";

// Inscription par la couche à tenant, dans l'espace de la requête : la première écriture gagne,
// la clé primaire refuse les suivantes.
async function record({ signature, expiresAt }: ReplayKey, ctx: TenantContext): Promise<ReplayOutcome> {
  try {
    await tenantDb(ctx, (db) => db.altchaReplay.create({ data: { signature, expiresAt }, select: { signature: true } }));
    return "stored";
  } catch (error) {
    // Conflit sur la clé primaire : la signature est déjà en base, la solution a été consommée
    // (par un autre processus, ou par une écriture dont l'accusé n'est pas revenu).
    if ((error as { code?: string }).code === "P2002") return "replay";
    // Message constant + code expurgé : le message brut d'un pilote peut contenir l'URL de
    // connexion (donc le mot de passe), il ne doit jamais finir dans les journaux.
    console.error("Anti-rejeu ALTCHA : base indisponible, solution refusée", { code: errorCode(error) });
    return "unavailable";
  }
}

export type AltchaGuard = {
  newChallenge(ctx: TenantContext, purpose?: AltchaPurpose): Promise<Challenge>;
  verifyAltcha(payload: unknown, ctx: TenantContext, purpose?: AltchaPurpose): Promise<boolean>;
};

// Une garde émet et vérifie les défis avec la mémoire de rejeu d'UN processus. Les routes utilisent
// l'instance du module ; deux gardes partagent la base, pas la mémoire.
export function createAltchaGuard(): AltchaGuard {
  // Solutions déjà consommées par ce processus : premier filtre, qui économise la base aux rejeux
  // évidents. Bornée (les plus anciennes sortent) et jamais la source de vérité.
  const used = new CappedMap<string, true>({ maxSize: 10_000 });

  function newChallenge(ctx: TenantContext, purpose: AltchaPurpose = "submit") {
    const { cost, counter } = DIFFICULTY[purpose];
    return createChallenge({
      algorithm: ALGORITHM,
      cost,
      counter: randomInt(counter[0], counter[1]),
      deriveKey,
      expiresAt: new Date(Date.now() + TTL_SECONDS * 1000),
      // Données signées : l'espace du défi, et la marque d'usage (seul « upload » est marqué : les
      // défis de soumission émis avant l'ajout des usages restent valides).
      data: { workspaceId: ctx.workspaceId, ...(purpose === "upload" ? { purpose } : {}) },
      ...secrets(),
    });
  }

  async function verifyAltcha(payload: unknown, ctx: TenantContext, purpose: AltchaPurpose = "submit"): Promise<boolean> {
    const decoded = decode(payload);
    if (!decoded) return false;

    const replay = replayKeyOf(decoded.challenge, ctx, purpose);
    if (!replay || used.has(replay.signature)) return false;

    const key = secrets(); // clé manquante : erreur de configuration, remontée comme à l'émission
    let verified: boolean;
    try {
      verified = (
        await verifySolution({
          ...key,
          challenge: decoded.challenge as unknown as Challenge,
          solution: decoded.solution as unknown as Solution,
          deriveKey,
        })
      ).verified;
    } catch {
      // Charge de forme trompeuse (types inattendus) : refus, jamais d'erreur remontée au client.
      return false;
    }
    // Un défi expiré ne vérifie pas ; la ligne de rejeu, elle, ne doit jamais dépasser la validité
    // du défi.
    if (!verified || replay.expiresAt.getTime() <= Date.now()) return false;

    // La base fait foi : première inscription = première utilisation.
    const outcome = await record(replay, ctx);
    if (outcome !== "stored") {
      // Un rejeu constaté par la base est retenu par la mémoire de ce processus (ce jeton n'ira
      // plus jusqu'à la base) ; une base indisponible ne consomme rien.
      if (outcome === "replay") used.set(replay.signature, true);
      return false;
    }
    used.set(replay.signature, true);
    return true;
  }

  return { newChallenge, verifyAltcha };
}

const guard = createAltchaGuard();

export const newChallenge = guard.newChallenge;
export const verifyAltcha = guard.verifyAltcha;

// Client minimal nécessaire à la purge (déclaré étroit pour rester testable sans PostgreSQL).
export type AltchaReplayDb = { altchaReplay: Pick<Prisma.TransactionClient["altchaReplay"], "deleteMany"> };

// Supprime les signatures expirées depuis plus que la marge ; renvoie le nombre de lignes parties.
export async function purgeExpiredAltchaReplays(db: AltchaReplayDb, now = new Date()): Promise<number> {
  const { count } = await db.altchaReplay.deleteMany({ where: { expiresAt: { lt: new Date(now.getTime() - PURGE_GRACE_MS) } } });
  return count;
}

// Purge du cron (acteur `system`, par la couche à tenant). `AltchaReplay` est une table globale —
// ni colonne d'espace ni RLS : une seule transaction suffit, il n'y a rien à isoler.
export async function purgeExpiredAltchaReplaysAll(now = new Date()): Promise<number> {
  return tenantDb(systemContext(DEFAULT_WORKSPACE_ID, getMode()), (db) => purgeExpiredAltchaReplays(db, now));
}
