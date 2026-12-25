// Conservation, purge, export et suppression des données personnelles (ADR 0001 §13). Logique pure et
// testable, sans dépendance à la base : la couche d'accès (cron quotidien, routes admin) injecte les
// primitives de lecture/écriture et applique ces décisions **par espace**, jamais par balayage global.
//
// Les durées ci-dessous sont des **paramètres proposés** (à valider par le juriste, §13), pas des
// engagements. En self-hosted, rien n'est purgé tant que l'opérateur ne fixe pas de durée
// (`retentionDays = null` : comportement actuel d'Exemple inchangé).

export const IP_HASH_RETENTION_DAYS = 30;
export const DELIVERY_DELIVERED_RETENTION_DAYS = 30;
export const DELIVERY_FAILED_RETENTION_DAYS = 90;
export const ORPHAN_ATTACHMENT_HOURS = 24;
export const INVITATION_RETENTION_DAYS = 7;
// Journal d'audit : 12 mois, en épargnant les notices encore citées par une soumission (§13.1).
export const AUDIT_LOG_RETENTION_DAYS = 365;
// Espace supprimé : grâce pendant laquelle le propriétaire peut exporter ou annuler, avant la purge.
export const WORKSPACE_DELETION_GRACE_DAYS = 30;

const DAY_MS = 24 * 3_600_000;

// Durée de conservation d'une ligne : `number` de jours, `"unlimited"` (jamais), ou `null` (opérateur
// self-hosted sans durée fixée → jamais purgé).
export type RetentionDays = number | "unlimited" | null;

// Date limite de purge : toute ligne créée avant `cutoff` est due. `null` = jamais purger.
export function retentionCutoff(now: Date, days: RetentionDays): Date | null {
  if (days === "unlimited" || days === null) return null;
  if (!Number.isFinite(days) || days < 0) throw new Error(`retentionDays invalide : ${days}`);
  return new Date(now.getTime() - days * DAY_MS);
}

export function isDueForPurge(createdAt: Date, cutoff: Date | null): boolean {
  return cutoff !== null && createdAt.getTime() < cutoff.getTime();
}

// `Submission.ipHash` / `userAgent` sont effacés (mis à NULL) après 30 jours : ils ne servent qu'à
// l'anti-abus immédiat (le payload n8n envoie déjà `ip: ""`).
export function shouldAnonymizeIp(createdAt: Date, now: Date, days: number = IP_HASH_RETENTION_DAYS): boolean {
  return createdAt.getTime() < now.getTime() - days * DAY_MS;
}

export type DeliveryStatus = "PENDING" | "DELIVERED" | "FAILED";

// Une livraison est purgée selon son statut, mais **jamais plus longtemps** que la soumission qui la
// porte (une suppression de soumission emporte ses livraisons).
export function shouldPurgeDelivery(
  status: DeliveryStatus,
  createdAt: Date,
  now: Date,
  submissionCutoff: Date | null,
): boolean {
  if (isDueForPurge(createdAt, submissionCutoff)) return true;
  const days = status === "DELIVERED" ? DELIVERY_DELIVERED_RETENTION_DAYS : status === "FAILED" ? DELIVERY_FAILED_RETENTION_DAYS : null;
  if (days === null) return false; // PENDING : attend son sort (ou la soumission)
  return createdAt.getTime() < now.getTime() - days * DAY_MS;
}

// --- Export et suppression d'un compte d'administration (§13.2) -------------------------------

export type UserExportMembership = { workspaceId: string; role: string };
export type UserExportAuditEntry = { workspaceId: string; action: string; createdAt: Date };

// Export « Mon compte » : JSON du compte sans `passwordHash`, appartenances, et entrées d'audit dont
// l'utilisateur est l'acteur, **limitées aux espaces dont il est membre**. Aucune donnée d'un autre
// espace ne sort.
export function userExportPayload(user: { id: string; email: string; createdAt: Date }, memberships: UserExportMembership[], auditLogs: UserExportAuditEntry[]): object {
  const memberWorkspaces = new Set(memberships.map((m) => m.workspaceId));
  return {
    id: user.id,
    email: user.email,
    createdAt: user.createdAt,
    memberships,
    auditLogs: auditLogs.filter((entry) => memberWorkspaces.has(entry.workspaceId)),
  };
}

// Bloqueurs de suppression d'un compte : les espaces dont l'utilisateur est le **dernier OWNER**
// (transférer la propriété ou supprimer l'espace d'abord). Un tableau vide = suppression permise.
export function lastOwnerBlockers(memberships: UserExportMembership[], ownerCountByWorkspace: Map<string, number>): string[] {
  const blockers: string[] = [];
  for (const m of memberships) {
    if (m.role === "OWNER" && (ownerCountByWorkspace.get(m.workspaceId) ?? 0) <= 1) {
      blockers.push(m.workspaceId);
    }
  }
  return blockers;
}
