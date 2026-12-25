// Suppression d'un compte d'administration (ADR 0001 §13.2), en complément de la logique pure de
// `src/lib/retention.ts` (`userExportPayload`, `lastOwnerBlockers`). Le compte est supprimé en deux
// temps, imposés par la RLS : les tables à tenant (clés API, journal d'audit, invitations) sont
// nettoyées **espace par espace** (`deleteAccountInWorkspace`), puis les tables globales
// (appartenances, sessions, `User`) le sont en une transaction (`deleteAccountGlobal`). La garde du
// dernier OWNER est posée par l'appelant (`lastOwnerBlockers`) **avant** tout retrait.
//
// Les formulaires et les réponses restent à l'espace (seul l'acteur est pseudonymisé).

import type { Prisma } from "@/generated/prisma/client";

// Client minimal pour le nettoyage d'un espace (tables à tenant).
export type AccountWorkspaceDb = {
  apiKey: Pick<Prisma.TransactionClient["apiKey"], "updateMany">;
  auditLog: Pick<Prisma.TransactionClient["auditLog"], "updateMany">;
  invitation: Pick<Prisma.TransactionClient["invitation"], "deleteMany">;
};

export type AccountWorkspaceCleanup = {
  revokedApiKeys: number;
  anonymizedAuditLogs: number;
  deletedInvitations: number;
};

// Nettoyage des traces de l'utilisateur dans un espace dont il était membre :
// - clés API qu'il a créées : révoquées (jamais supprimées — le préfixe et l'audit restent) ;
// - journal d'audit : `actorId` mis à NULL et `actorType` = « deleted_user » (on ne peut plus le
//   retrouver) ;
// - invitations en attente adressées à son e-mail (aucun champ « émetteur » sur `Invitation`) : elles
//   ne pourront plus être acceptées.
export async function deleteAccountInWorkspace(
  db: AccountWorkspaceDb,
  workspaceId: string,
  userId: string,
  email: string,
  now: Date = new Date(),
): Promise<AccountWorkspaceCleanup> {
  const revokedApiKeys = (await db.apiKey.updateMany({ where: { createdById: userId }, data: { revokedAt: now } })).count;
  const anonymizedAuditLogs = (
    await db.auditLog.updateMany({
      where: { actorType: "user", actorId: userId },
      data: { actorId: null, actorType: "deleted_user" },
    })
  ).count;
  const deletedInvitations = (await db.invitation.deleteMany({ where: { email, acceptedAt: null } })).count;
  return { revokedApiKeys, anonymizedAuditLogs, deletedInvitations };
}

// Client minimal pour le retrait global du compte (tables hors RLS, hors tenant).
export type AccountGlobalDb = {
  membership: Pick<Prisma.TransactionClient["membership"], "deleteMany">;
  session: Pick<Prisma.TransactionClient["session"], "deleteMany">;
  user: Pick<Prisma.TransactionClient["user"], "delete">;
  workspaceDeletion: Pick<Prisma.TransactionClient["workspaceDeletion"], "updateMany">;
};

// Retire le compte en une transaction : appartenances, sessions, puis `User` (les appartenances sont
// retirées d'abord car la FK `Membership.userId` n'a pas d'`onDelete: Cascade`). Les preuves de
// suppression d'espace restent, sans plus désigner l'utilisateur.
export async function deleteAccountGlobal(db: AccountGlobalDb, userId: string): Promise<void> {
  await db.membership.deleteMany({ where: { userId } });
  await db.session.deleteMany({ where: { userId } });
  await db.workspaceDeletion.updateMany({ where: { requestedById: userId }, data: { requestedById: null } });
  await db.user.delete({ where: { id: userId } });
}
