"use server";

// Actions serveur de « Mon compte » (ADR 0001 §13.2) : export JSON du compte et suppression. Le compte
// est indépendant de l'espace (un `User` traverse les appartenances) : la session est résolue par
// `getUser()` (sans espace), pas par `getSession()`. L'export ne sort jamais une donnée d'un espace
// dont l'utilisateur n'est pas membre (`userExportPayload`) ; la suppression est refusée tant qu'il
// reste le dernier OWNER d'un espace (`lastOwnerBlockers`), puis nettoie les tables à tenant espace par
// espace (RLS) avant de retirer le compte.
//
// Profil et sécurité : l'e-mail et le mot de passe ne changent qu'après vérification du mot de passe
// actuel, et chaque écriture est bornée à l'utilisateur de la session (jamais à un identifiant fourni
// par le navigateur seul). Les clés API passent par les actions d'espace (`../w/actions.ts`), qui
// revérifient l'appartenance et le rôle.

import { revalidatePath } from "next/cache";
import { currentSessionTokenHash, destroySession, establishSession, getUser } from "@/lib/admin-dal";
import { EMAIL_PATTERN, MAX_EMAIL_LENGTH, normalizeEmail, passwordChangeError } from "@/lib/auth/credentials";
import { hashPassword, verifyPassword } from "@/lib/auth/session";
import { getMode } from "@/lib/mode";
import { createRateLimiter } from "@/lib/rate-limit";
import { lastOwnerBlockers, userExportPayload, WORKSPACE_DELETION_GRACE_DAYS } from "@/lib/retention";
import { deleteAccountGlobal, deleteAccountInWorkspace } from "@/lib/rgpd/account";
import { tenantDb } from "@/lib/tenant/db";
import { defaultContext, systemContext } from "@/lib/tenant/types";

export type AccountState = { error?: string; message?: string } | undefined;
export type AccountExportResult = { ok: true; fileName: string; content: string } | { ok: false; error: string };
export type AccountDeleteResult = { ok: true; message: string } | { ok: false; error: string };

const NOT_CONNECTED = "Non connecté.";
const TOO_MANY_ATTEMPTS = "Trop d'essais. Réessayez dans quelques minutes.";

// 5 vérifications du mot de passe par 10 minutes et par compte, comme à la connexion : une session
// laissée ouverte ne doit pas servir à deviner le mot de passe.
const passwordLimiter = createRateLimiter({ limit: 5, windowMs: 10 * 60 * 1000 });

// Empreinte en base si le mot de passe saisi est le bon, sinon null.
async function verifiedPasswordHash(userId: string, password: string): Promise<string | null> {
  const record = await tenantDb(defaultContext(), (db) =>
    db.user.findUnique({ where: { id: userId }, select: { passwordHash: true } }),
  );
  if (!record?.passwordHash || !(await verifyPassword(password, record.passwordHash))) return null;
  return record.passwordHash;
}

export async function updateEmail(_state: AccountState, formData: FormData): Promise<AccountState> {
  const user = await getUser();
  if (!user) return { error: NOT_CONNECTED };

  const email = normalizeEmail(String(formData.get("email") ?? ""));
  if (!EMAIL_PATTERN.test(email) || email.length > MAX_EMAIL_LENGTH) return { error: "Adresse e-mail invalide." };
  if (email === user.email) return { error: "C'est déjà votre adresse e-mail." };

  if (!passwordLimiter(user.userId)) return { error: TOO_MANY_ATTEMPTS };
  if (!(await verifiedPasswordHash(user.userId, String(formData.get("password") ?? "")))) {
    return { error: "Mot de passe incorrect." };
  }

  try {
    await tenantDb(defaultContext(), (db) => db.user.update({ where: { id: user.userId }, data: { email } }));
  } catch (error) {
    // Contrainte unique sur User.email : l'adresse appartient déjà à un compte.
    if ((error as { code?: string }).code === "P2002") return { error: "Cette adresse ne peut pas être utilisée." };
    throw error;
  }
  revalidatePath("/admin", "layout");
  return { message: `Adresse modifiée. Connectez-vous désormais avec ${email}.` };
}

export async function changePassword(_state: AccountState, formData: FormData): Promise<AccountState> {
  const user = await getUser();
  if (!user) return { error: NOT_CONNECTED };

  const current = String(formData.get("currentPassword") ?? "");
  const next = String(formData.get("newPassword") ?? "");
  const invalid = passwordChangeError({ current, next, confirmation: String(formData.get("confirmPassword") ?? "") });
  if (invalid) return { error: invalid };

  if (!passwordLimiter(user.userId)) return { error: TOO_MANY_ATTEMPTS };
  const previousHash = await verifiedPasswordHash(user.userId, current);
  if (!previousHash) return { error: "Mot de passe actuel incorrect." };

  const passwordHash = await hashPassword(next);
  // Écriture conditionnée à l'empreinte vérifiée (deux changements simultanés : un seul passe), et
  // toutes les sessions du compte tombent avec l'ancien mot de passe, dans la même transaction.
  const changed = await tenantDb(defaultContext(), async (db) => {
    const { count } = await db.user.updateMany({ where: { id: user.userId, passwordHash: previousHash }, data: { passwordHash } });
    if (count !== 1) return false;
    await db.session.deleteMany({ where: { userId: user.userId } });
    return true;
  });
  if (!changed) return { error: "Le mot de passe vient d'être modifié ailleurs. Reconnectez-vous." };

  // Nouvelle session pour cet appareil (jeton renouvelé).
  await establishSession(user.userId);
  revalidatePath("/admin/account");
  return { message: "Mot de passe modifié. Vos autres sessions ont été déconnectées." };
}

// Déconnecte une autre session du compte. La clause `userId` interdit d'atteindre celle d'un autre
// utilisateur ; la session courante se ferme par « Se déconnecter ».
export async function revokeSession(sessionId: string): Promise<AccountState> {
  const user = await getUser();
  const currentHash = await currentSessionTokenHash();
  if (!user || !currentHash) return { error: NOT_CONNECTED };
  if (typeof sessionId !== "string" || !sessionId) return { error: "Session introuvable." };
  const { count } = await tenantDb(defaultContext(), (db) =>
    db.session.deleteMany({ where: { id: sessionId, userId: user.userId, tokenHash: { not: currentHash } } }),
  );
  revalidatePath("/admin/account");
  return count === 1 ? { message: "Session déconnectée." } : { error: "Session introuvable." };
}

export async function revokeOtherSessions(): Promise<AccountState> {
  const user = await getUser();
  const currentHash = await currentSessionTokenHash();
  if (!user || !currentHash) return { error: NOT_CONNECTED };
  await tenantDb(defaultContext(), (db) =>
    db.session.deleteMany({ where: { userId: user.userId, tokenHash: { not: currentHash } } }),
  );
  revalidatePath("/admin/account");
  return { message: "Vos autres sessions ont été déconnectées." };
}

export async function exportAccount(): Promise<AccountExportResult> {
  const user = await getUser();
  if (!user) return { ok: false, error: "Non connecté." };

  const [record, memberships] = await tenantDb(defaultContext(), async (db) => {
    const u = await db.user.findUniqueOrThrow({ where: { id: user.userId }, select: { id: true, email: true, createdAt: true } });
    const memberships = await db.membership.findMany({
      where: { userId: user.userId },
      select: { workspaceId: true, role: true },
      orderBy: { createdAt: "asc" },
    });
    return [u, memberships] as const;
  });

  // Entrées d'audit dont l'utilisateur est l'acteur, par espace dont il est membre (AuditLog est sous
  // RLS : un espace à la fois, dans son contexte).
  const mode = getMode();
  const auditLogs: { workspaceId: string; action: string; createdAt: Date }[] = [];
  for (const membership of memberships) {
    const rows = await tenantDb(systemContext(membership.workspaceId, mode), (db) =>
      db.auditLog.findMany({
        where: { actorType: "user", actorId: user.userId },
        select: { workspaceId: true, action: true, createdAt: true },
        orderBy: { createdAt: "asc" },
      }),
    );
    auditLogs.push(...rows);
  }

  // `userExportPayload` ne retient que les entrées des espaces dont il est membre, et jamais le
  // `passwordHash`.
  const payload = userExportPayload(record, memberships, auditLogs);
  return { ok: true, fileName: `trameforms-compte-${record.email}.json`, content: JSON.stringify(payload, null, 2) };
}

export async function deleteAccount(): Promise<AccountDeleteResult> {
  const user = await getUser();
  if (!user) return { ok: false, error: "Non connecté." };

  const memberships = await tenantDb(defaultContext(), (db) =>
    db.membership.findMany({ where: { userId: user.userId }, select: { workspaceId: true, role: true } }),
  );

  // Garde du dernier OWNER : compter les OWNER par espace, puis `lastOwnerBlockers`.
  const ownerCounts = new Map<string, number>();
  for (const membership of memberships) {
    if (membership.role !== "OWNER") continue;
    const count = await tenantDb(defaultContext(), (db) =>
      db.membership.count({ where: { workspaceId: membership.workspaceId, role: "OWNER" } }),
    );
    ownerCounts.set(membership.workspaceId, count);
  }
  const blockers = lastOwnerBlockers(memberships, ownerCounts);
  if (blockers.length > 0) {
    return {
      ok: false,
      error:
        "Suppression impossible : vous êtes le dernier propriétaire d'au moins un espace. " +
        "Transférez la propriété ou supprimez ces espaces avant de supprimer votre compte. " +
        `Un espace supprimé compte encore pendant ses ${WORKSPACE_DELETION_GRACE_DAYS} jours de grâce.`,
    };
  }

  // Nettoyage des traces par espace (clés API, audit, invitations) puis retrait global du compte.
  const mode = getMode();
  for (const membership of memberships) {
    await tenantDb(systemContext(membership.workspaceId, mode), (db) =>
      deleteAccountInWorkspace(db, membership.workspaceId, user.userId, user.email),
    );
  }
  await tenantDb(defaultContext(), (db) => deleteAccountGlobal(db, user.userId));

  // Efface le cookie de session (le jeton n'a plus de compte) puis redirige.
  await destroySession();
  return { ok: true, message: "Compte supprimé." };
}
