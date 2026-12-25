// Brouillons répondants (« Reprendre plus tard », V2.2 / TO DO #63) : un visiteur enregistre sa saisie
// en cours et repart avec un lien de reprise. Le lien porte un jeton aléatoire signé (HMAC) à TTL court ;
// seule l'empreinte SHA-256 du jeton est stockée en base, avec les données filtrées sur les champs
// autorisés du schéma publié (src/lib/prefill.ts — jamais de champ fichier/caché).
//
// Règles :
// - le jeton est borné dans le temps DEUX fois : expiration embarquée et signée (vérifiée sans base) et
//   `expiresAt` en base, purgé par le cron POST /api/outbox/run (purgeExpiredDraftsAll) ;
// - un jeton n'est valable QUE pour le formulaire (et l'espace) pour lequel il a été émis : la lecture
//   filtre par empreinte + formId dans l'espace de la requête — aucune fuite inter-formulaires ;
// - un jeton illisible, mal signé ou expiré ne révèle rien (réponse identique à « introuvable » côté
//   signature ; « expiré » côté base, avec suppression de la ligne).

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { getMode } from "./mode";
import { listActiveWorkspaceIds } from "./tenant/context";
import { tenantDb, type TenantTx } from "./tenant/db";
import { systemContext } from "./tenant/types";

// TTL court : 7 jours. Assez pour reprendre une saisie, assez court pour ne pas conserver de données
// personnelles au-delà du besoin (la purge RGPD du cron balaie les lignes expirées).
export const RESPONDENT_DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1_000;

// Version du format de jeton : `d1.<aléa base64url>.<expiration ms>.<hmac hex>`.
const TOKEN_VERSION = "d1";
const RANDOM_BYTES = 32;

// Secret de signature dédié, repli sur la clé ALTCHA (présente partout) ; dérivé par suffixe comme
// altcha.ts, jamais de secret en clair dans le code. Absent des deux → échec fermé.
function signingSecret(): string {
  const value = process.env.RESPONDENT_DRAFT_SECRET ?? process.env.ALTCHA_HMAC_KEY;
  if (!value) throw new Error("RESPONDENT_DRAFT_SECRET (ou ALTCHA_HMAC_KEY) manquante");
  return `${value}:respondent-draft`;
}

// Empreinte stockée en base : le jeton en clair n'y figure jamais.
export function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function issueDraftToken(now = Date.now()): { token: string; expiresAt: Date } {
  const expiresAtMs = now + RESPONDENT_DRAFT_TTL_MS;
  const payload = `${TOKEN_VERSION}.${randomBytes(RANDOM_BYTES).toString("base64url")}.${expiresAtMs}`;
  const signature = createHmac("sha256", signingSecret()).update(payload).digest("hex");
  return { token: `${payload}.${signature}`, expiresAt: new Date(expiresAtMs) };
}

// Vérification stateless : format, signature (comparaison à temps constant) puis expiration embarquée.
export function isTokenSignatureValid(token: string, now = Date.now()): boolean {
  const parts = token.split(".");
  if (parts.length !== 4 || parts[0] !== TOKEN_VERSION) return false;
  const payload = `${parts[0]}.${parts[1]}.${parts[2]}`;
  const expected = Buffer.from(createHmac("sha256", signingSecret()).update(payload).digest("hex"));
  const received = Buffer.from(parts[3]);
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) return false;
  const expiresAtMs = Number(parts[2]);
  return Number.isFinite(expiresAtMs) && expiresAtMs > now;
}

export class DraftExpiredError extends Error {
  constructor() {
    super("Ce brouillon a expiré.");
    this.name = "DraftExpiredError";
  }
}

export type DraftClient = Pick<Prisma.TransactionClient, "formDraft">;

// Enregistre un brouillon et renvoie le jeton à remettre au répondant (lien `?draft=<jeton>`).
export async function createDraft(
  db: DraftClient,
  args: { formId: string; workspaceId: string; data: Record<string, unknown> },
  now = new Date(),
) {
  const { token, expiresAt } = issueDraftToken(now.getTime());
  const row = await db.formDraft.create({
    data: {
      formId: args.formId,
      workspaceId: args.workspaceId,
      tokenHash: tokenHash(token),
      data: args.data as Prisma.InputJsonValue,
      expiresAt,
    },
  });
  return { token, expiresAt, id: row.id };
}

// Brouillon valide pour CE formulaire, ou null. La signature expirée est un simple « introuvable » ;
// une ligne expirée en base est supprimée puis signalée (DraftExpiredError).
export async function findValidDraft(
  db: DraftClient,
  args: { formId: string; token: string },
  now = new Date(),
): Promise<{ id: string; data: unknown; expiresAt: Date } | null> {
  if (!isTokenSignatureValid(args.token, now.getTime())) return null;
  const row = await db.formDraft.findFirst({
    where: { tokenHash: tokenHash(args.token), formId: args.formId },
  });
  if (!row) return null;
  if (row.expiresAt.getTime() <= now.getTime()) {
    await db.formDraft.delete({ where: { id: row.id } }).catch(() => {});
    throw new DraftExpiredError();
  }
  return { id: row.id, data: row.data, expiresAt: row.expiresAt };
}

// Purge des brouillons expirés d'un espace (cron).
export async function purgeExpiredDrafts(db: TenantTx, now = new Date()): Promise<number> {
  const { count } = await db.formDraft.deleteMany({ where: { expiresAt: { lte: now } } });
  return count;
}

// Cron POST /api/outbox/run : purge par espace actif, comme la purge des visites.
export async function purgeExpiredDraftsAll(now = new Date()): Promise<number> {
  const mode = getMode();
  let purged = 0;
  for (const workspaceId of await listActiveWorkspaceIds({ includeDeleting: true })) {
    purged += await tenantDb(systemContext(workspaceId, mode), (db) => purgeExpiredDrafts(db, now));
  }
  return purged;
}
