// Migration douce du compte administrateur historique vers le modèle par appartenance (ADR 0001 §9,
// tranche A du lot 7). L'ancien compte unique était défini par ADMIN_EMAIL + ADMIN_PASSWORD_HASH
// (empreinte scrypt) + ADMIN_SESSION_SECRET ; l'administration lit désormais `User` / `Membership`.
//
// Ce script (idempotent, self-hosted uniquement) :
//   1. lit ADMIN_EMAIL et ADMIN_PASSWORD_HASH de l'environnement ;
//   2. crée le `User` (e-mail normalisé en minuscules) s'il n'existe pas déjà ;
//   3. crée son appartenance OWNER à l'espace `default` ;
//   4. conserve l'empreinte telle quelle : une empreinte scrypt héritée reste acceptée à la
//      connexion (verifyPassword la reconnaît) et sera ré-hashée en argon2id au prochain changement
//      de mot de passe ; une empreinte déjà argon2id est acceptée telle quelle.
//
//   ADMIN_EMAIL=… ADMIN_PASSWORD_HASH=… npx tsx scripts/migrate-admin-account.ts
//
// Base réelle uniquement (le schéma doit être migré : prisma migrate deploy). Ne touche jamais à une
// base Exemple de production sans validation du projet.

import "dotenv/config";
import { db } from "../src/lib/db";
import { isLegacyHash } from "../src/lib/auth/session";
import { DEFAULT_WORKSPACE_ID } from "../src/lib/tenant/types";

async function main() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const passwordHash = process.env.ADMIN_PASSWORD_HASH?.trim();
  if (!email || !passwordHash) {
    console.error("Refusé : renseignez ADMIN_EMAIL et ADMIN_PASSWORD_HASH dans l'environnement.");
    process.exit(1);
  }

  const workspace = await db.workspace.findUnique({ where: { id: DEFAULT_WORKSPACE_ID }, select: { id: true } });
  if (!workspace) {
    console.error("Refusé : l'espace default n'existe pas — appliquez d'abord les migrations (prisma migrate deploy).");
    process.exit(1);
  }

  const existing = await db.user.findUnique({ where: { email }, select: { id: true } });
  const userId = existing?.id ?? (await db.user.create({ data: { email, passwordHash }, select: { id: true } })).id;

  // Appartenance OWNER à l'espace default, sans écraser un rôle existant (idempotence).
  const membership = await db.membership.upsert({
    where: { workspaceId_userId: { workspaceId: DEFAULT_WORKSPACE_ID, userId } },
    update: {},
    create: { workspaceId: DEFAULT_WORKSPACE_ID, userId, role: "OWNER" },
  });

  const legacy = isLegacyHash(passwordHash);
  console.log(existing ? `Compte existant « ${email} » conservé.` : `Compte « ${email} » créé.`);
  console.log(`Appartenance : ${membership.role} dans l'espace default.`);
  console.log(legacy
    ? "Empreinte scrypt héritée : le mot de passe actuel reste accepté ; elle sera ré-hashée en argon2id au prochain changement de mot de passe."
    : "Empreinte argon2id en place.");
  await db.$disconnect();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
