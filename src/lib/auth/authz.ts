// Matrice unique des rôles (ADR 0001 §9). Chaque Server Action et route admin appelle `can()` ; un
// rôle manquant = refus (fermé par défaut). Les rôles sont par espace, la vérification d'appartenance
// est faite avant (session → Membership).

import type { MemberRole } from "../tenant/types";

export type AuthzAction =
  | "forms:read"
  | "forms:write"
  | "forms:publish"
  | "submissions:read"
  | "submissions:export"
  | "submissions:erase"
  | "webhooks:manage"
  | "deliveries:retry"
  | "api_keys:manage"
  | "members:manage"
  | "invitations:manage"
  | "privacy:manage"
  | "theme:manage"
  | "plan:manage"
  | "domains:manage"
  | "workspace:delete"
  | "workspace:transfer"
  | "audit:read"
  | "widgets:read"
  | "widgets:write";

const ALL: readonly AuthzAction[] = [
  "forms:read",
  "forms:write",
  "forms:publish",
  "submissions:read",
  "submissions:export",
  "submissions:erase",
  "webhooks:manage",
  "deliveries:retry",
  "api_keys:manage",
  "members:manage",
  "invitations:manage",
  "privacy:manage",
  "theme:manage",
  "plan:manage",
  "domains:manage",
  "workspace:delete",
  "workspace:transfer",
  "audit:read",
  "widgets:read",
  "widgets:write",
];

// Actions réservées à OWNER (ADR 0001 §9, dernière ligne du tableau).
const OWNER_ONLY: readonly AuthzAction[] = ["plan:manage", "domains:manage", "workspace:delete", "workspace:transfer"];

const ADMIN: ReadonlySet<AuthzAction> = new Set(ALL.filter((action) => !OWNER_ONLY.includes(action)));
const EDITOR: ReadonlySet<AuthzAction> = new Set(["forms:read", "forms:write", "forms:publish", "submissions:read", "widgets:read"]);
const VIEWER: ReadonlySet<AuthzAction> = new Set(["forms:read", "submissions:read", "widgets:read"]);

const MATRIX: Record<MemberRole, ReadonlySet<AuthzAction>> = {
  OWNER: new Set(ALL),
  ADMIN,
  EDITOR,
  VIEWER,
};

export function can(role: MemberRole, action: AuthzAction): boolean {
  return MATRIX[role].has(action);
}

// Ordre hiérarchique (VIEWER < EDITOR < ADMIN < OWNER), pour comparer les rôles.
export const ROLE_RANK: Record<MemberRole, number> = { VIEWER: 0, EDITOR: 1, ADMIN: 2, OWNER: 3 };
