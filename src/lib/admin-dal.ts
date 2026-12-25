// Data Access Layer de l'administration : la résolution de session vit ici, au plus près des données,
// et chaque page ou action protégée l'appelle (un layout ne suffit pas : il n'est pas re-rendu à
// chaque navigation). Voir node_modules/next/dist/docs/01-app/02-guides/authentication.md.
//
// La session est par appartenance (ADR 0001 §9) : le cookie porte un jeton signé, la base garde
// SHA-256(jeton) dans `Session`, et le rôle vient du `Membership` de l'utilisateur dans l'espace
// courant. En self-hosted, l'espace courant est toujours `default`. En saas, le segment d'URL
// `/admin/w/<slug>/…` **nomme** l'espace, l'appartenance l'autorise : une URL forgée vers un espace
// dont l'utilisateur n'est pas membre ne résout pas de session (échec fermé, ADR 0001 §5).
//
// Toute requête de base passe par `tenantDb` (le client brut `db` est réservé à `src/lib/tenant/`) :
// `Session`/`User`/`Membership`/`Workspace` ne sont pas des modèles à tenant (ni scopés ni soumis à
// la RLS), ils sont donc lus au travers d'un contexte non isolant sans contourner la règle d'import.

import { cache } from "react";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { can, type AuthzAction } from "./auth/authz";
import { EMAIL_PATTERN, MIN_PASSWORD_LENGTH, normalizeEmail } from "./auth/credentials";
import {
  generateSessionToken,
  hashPassword,
  hashToken,
  signToken,
  SESSION_COOKIE,
  SESSION_IDLE_MS,
  SESSION_MAX_AGE_MS,
  verifyPassword,
  verifySignedToken,
} from "./auth/session";
import { SIMULATED_PERIOD_DAYS } from "./billing/simulated";
import { tenantBillingTx } from "./billing/tenant";
import { getMode, type Mode } from "./mode";
import type { Plan } from "./plans/demo-plans";
import { recordQuotaThresholdAlerts } from "./quota-alerts";
import { assertCanCreate, LIFETIME_PERIOD, QuotaExceededError, type QuotaTx } from "./quotas";
import {
  findInvitationByTokenHash,
  findWorkspaceBySlug,
  findWorkspaceNameById,
  type AdminSession,
} from "./tenant/context";
import { tenantDb, type TenantTx } from "./tenant/db";
import {
  defaultContext,
  DEFAULT_WORKSPACE_ID,
  DEFAULT_WORKSPACE_SLUG,
  type MemberRole,
} from "./tenant/types";

export type { AdminSession } from "./tenant/context";

// Secret de signature des cookies de session. `SESSION_SECRET` est le nom de l'ADR 0001 ; l'ancien
// `ADMIN_SESSION_SECRET` reste accepté pendant la migration douce (à retirer une fois les instances
// migrées). Sans secret, aucune session ne peut être créée ni vérifiée (fermé par défaut).
function sessionSecret(): string | undefined {
  return process.env.SESSION_SECRET || process.env.ADMIN_SESSION_SECRET || undefined;
}

// Jeton authentique du cookie, sinon null (un cookie invalide est un visiteur anonyme).
async function resolveToken(): Promise<string | null> {
  const secret = sessionSecret();
  if (!secret) return null;
  const store = await cookies();
  return verifySignedToken(store.get(SESSION_COOKIE)?.value, secret);
}

// Empreinte de la session courante (« Mon compte » : la distinguer des autres sessions du compte).
export async function currentSessionTokenHash(): Promise<string | null> {
  const token = await resolveToken();
  return token ? hashToken(token) : null;
}

// Utilisateur connecté (sans espace), pour l'écran de connexion et le sélecteur d'espace. Ne rafraîchit
// pas `lastSeenAt` (lecture seule).
export const getUser = cache(async (): Promise<{ userId: string; email: string } | null> => {
  const token = await resolveToken();
  if (!token) return null;
  const now = Date.now();
  const session = await tenantDb(defaultContext(), (db) =>
    db.session.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } }),
  );
  if (!session || session.expiresAt.getTime() <= now) return null;
  if (now - session.lastSeenAt.getTime() > SESSION_IDLE_MS) return null;
  return { userId: session.userId, email: session.user.email };
});

// Espace désigné par l'URL : en self-hosted toujours `default` (le slug est ignoré) ; en saas, le
// segment `/admin/w/<slug>` est obligatoire et doit désigner un espace ACTIVE.
async function resolveAdminWorkspace(workspaceSlug: string | undefined): Promise<{ id: string; slug: string } | null> {
  if (getMode() === "self-hosted") {
    return { id: DEFAULT_WORKSPACE_ID, slug: DEFAULT_WORKSPACE_SLUG };
  }
  if (!workspaceSlug) return null;
  return findWorkspaceBySlug(workspaceSlug);
}

// Session complète (utilisateur + appartenance dans l'espace désigné). `workspaceSlug` absent en saas
// (ou espace non membre) → aucune session : le visiteur est redirigé vers la connexion.
export const getSession = cache(async (workspaceSlug?: string): Promise<AdminSession | null> => {
  const token = await resolveToken();
  if (!token) return null;

  const now = Date.now();
  const session = await tenantDb(defaultContext(), (db) =>
    db.session.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } }),
  );
  if (!session || session.expiresAt.getTime() <= now) return null;
  // 12 h d'inactivité (ADR §13) : une session non utilisée redevient caduque.
  if (now - session.lastSeenAt.getTime() > SESSION_IDLE_MS) return null;

  const workspace = await resolveAdminWorkspace(workspaceSlug);
  if (!workspace) return null;

  // Appartenance active dans l'espace courant : sans Membership, pas d'accès (même connecté).
  const membership = await tenantDb(defaultContext(), (db) =>
    db.membership.findUnique({
      where: { workspaceId_userId: { workspaceId: workspace.id, userId: session.userId } },
    }),
  );
  if (!membership) return null;

  // Rafraîchit lastSeenAt au plus une fois par minute (limite d'inactivité, sans écrire à chaque rendu).
  if (now - session.lastSeenAt.getTime() > 60_000) {
    await tenantDb(defaultContext(), (db) =>
      db.session.update({ where: { id: session.id }, data: { lastSeenAt: new Date() } }),
    ).catch(() => {});
  }

  return {
    userId: session.userId,
    email: session.user.email,
    workspaceId: workspace.id,
    workspaceSlug: workspace.slug,
    role: membership.role,
  };
});

// Garde des pages : redirige vers la connexion si la session est absente ou invalide.
export async function requireAdmin(workspaceSlug?: string): Promise<AdminSession> {
  const session = await getSession(workspaceSlug);
  if (!session) redirect("/admin/login");
  return session;
}

// Garde des Server Actions : exige une session ET le rôle autorisé par la matrice `can()` (fermé par
// défaut, ADR 0001 §9). Un rôle insuffisant répond 404 (on ne confirme pas l'existence de l'action).
export async function requireAction(action: AuthzAction, workspaceSlug?: string): Promise<AdminSession> {
  const session = await requireAdmin(workspaceSlug);
  if (!can(session.role, action)) notFound();
  return session;
}

// Session du propriétaire d'un espace EN COURS DE SUPPRESSION, sinon null. `getSession` ne résout que les
// espaces ACTIVE : tout l'admin de l'espace est donc fermé pendant la grâce, sauf la page et les actions
// de suppression (export, annulation), qui passent par ici.
export const getDeletingWorkspaceSession = cache(async (workspaceSlug: string): Promise<AdminSession | null> => {
  if (getMode() !== "saas") return null;
  const user = await getUser();
  if (!user) return null;
  const workspace = await findWorkspaceBySlug(workspaceSlug, "DELETING");
  if (!workspace) return null;
  const membership = await tenantDb(defaultContext(), (db) =>
    db.membership.findUnique({ where: { workspaceId_userId: { workspaceId: workspace.id, userId: user.userId } } }),
  );
  if (!membership || !can(membership.role, "workspace:delete")) return null;
  return { ...user, workspaceId: workspace.id, workspaceSlug: workspace.slug, role: membership.role };
});

// Appartenances d'un utilisateur (sélecteur d'espace) : le nom, le slug et le rôle de chaque espace
// dont il est membre, triés par ancienneté.
export async function listMemberships(userId: string) {
  return tenantDb(defaultContext(), (db) =>
    db.membership.findMany({
      where: { userId },
      select: { role: true, workspace: { select: { id: true, slug: true, name: true, status: true } } },
      orderBy: { createdAt: "asc" },
    }),
  );
}

// Au moins un compte administrateur existe-t-il ? Sert à l'écran de connexion : sans compte, on
// renvoie vers la procédure d'initialisation (scripts/migrate-admin-account.ts) plutôt qu'un formulaire.
export async function hasAdminAccount(): Promise<boolean> {
  const membership = await tenantDb(defaultContext(), (db) => db.membership.findFirst({ select: { userId: true } }));
  return membership !== null;
}

// Crée une session en base et renvoie la valeur signée du cookie (jamais le jeton seul). Lève si le
// secret de signature manque : sans lui, aucune session n'est émise (fermé par défaut).
export async function createSession(userId: string): Promise<string> {
  const secret = sessionSecret();
  if (!secret) throw new Error("Session impossible : SESSION_SECRET (ou ADMIN_SESSION_SECRET) manquant.");
  const token = generateSessionToken();
  await tenantDb(defaultContext(), (db) =>
    db.session.create({
      data: {
        userId,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + SESSION_MAX_AGE_MS),
      },
    }),
  );
  return signToken(token, secret);
}

// Révoque la session courante (supprime sa ligne en base) puis efface le cookie.
export async function destroySession(): Promise<void> {
  const secret = sessionSecret();
  const store = await cookies();
  const token = verifySignedToken(store.get(SESSION_COOKIE)?.value, secret);
  if (token) {
    await tenantDb(defaultContext(), (db) => db.session.deleteMany({ where: { tokenHash: hashToken(token) } }));
  }
  store.delete(SESSION_COOKIE);
}

// ---------------------------------------------------------------------------------------------------
// Inscription publique (saas) et acceptation d'invitation (ADR 0001 §3, §12)
// ---------------------------------------------------------------------------------------------------

// L'inscription est réservée au mode saas (en self-hosted, la page répond 404) et désactivable par
// `TRAMEFORMS_SIGNUP_DISABLED=1` (410, message neutre). Aucun e-mail n'est envoyé ni vérifié : le
// compte est actif dès sa création (documenté dans docs/inscription-invitations.md).
export type SignupPageState = "form" | "not-found" | "gone";

export function signupPageState(mode: Mode, signupDisabled: boolean): SignupPageState {
  if (mode !== "saas") return "not-found";
  if (signupDisabled) return "gone";
  return "form";
}

const MAX_WORKSPACE_NAME_LENGTH = 120;
const MAX_WORKSPACE_SLUG_LENGTH = 80;
// Identifiant d'espace : minuscules, chiffres et tirets (jamais de tiret en tête ni en queue).
const WORKSPACE_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// Slugs réservés : segments d'URL de l'application ou sous-domaines techniques — jamais alloués.
export const RESERVED_WORKSPACE_SLUGS = new Set([
  "default",
  "www",
  "admin",
  "api",
  "f",
  "embed",
  "uploads",
  "static",
  "login",
  "signup",
  "invite",
  "account",
]);

export { normalizeEmail };

export function isReservedWorkspaceSlug(slug: string): boolean {
  return RESERVED_WORKSPACE_SLUGS.has(slug);
}

export type SignupInput = {
  email: string;
  password: string;
  workspaceName: string;
  workspaceSlug: string;
};

export type SignupValidation =
  | { ok: true; input: SignupInput }
  | { ok: false; error: string };

// Validation pure de l'inscription (sans accès base). L'e-mail est normalisé, le nom et le slug
// sont nettoyés. Les erreurs d'unicité (e-mail, slug) sont traitées en transaction.
export function validateSignupInput(input: SignupInput): SignupValidation {
  const email = normalizeEmail(input.email);
  const name = input.workspaceName.trim();
  const slug = input.workspaceSlug.trim();

  if (!EMAIL_PATTERN.test(email)) return { ok: false, error: "Adresse e-mail invalide." };
  if (input.password.length < MIN_PASSWORD_LENGTH) {
    return { ok: false, error: "Le mot de passe doit faire au moins 12 caractères." };
  }
  if (name.length < 1 || name.length > MAX_WORKSPACE_NAME_LENGTH) {
    return { ok: false, error: "Le nom de l'espace doit faire entre 1 et 120 caractères." };
  }
  if (!WORKSPACE_SLUG_PATTERN.test(slug) || slug.length > MAX_WORKSPACE_SLUG_LENGTH) {
    return { ok: false, error: "Identifiant d'espace invalide : lettres minuscules, chiffres et tirets uniquement." };
  }
  if (isReservedWorkspaceSlug(slug)) return { ok: false, error: "Cet identifiant d'espace est réservé." };
  return { ok: true, input: { email, password: input.password, workspaceName: name, workspaceSlug: slug } };
}

// Plan d'essai de démonstration attribué à tout nouvel espace (ADR 0001 §8.1).
const TRIAL_PLAN_CODE = "demo-free";

export type SignupResult =
  | { ok: true; userId: string; workspaceId: string; workspaceSlug: string }
  | { ok: false; reason: "email_taken" | "slug_taken" };

// Crée, dans LA transaction de l'appelant (`tx`), l'espace et son propriétaire : User (argon2id),
// Workspace (plan d'essai), Subscription TRIALING (facturation simulée) et Membership OWNER. Les
// contrôles d'unicité et les créations sont atomiques : la contrainte unique de la base reste le
// filet contre la concurrence. L'e-mail déjà pris répond `email_taken` (message neutre côté action).
export async function createWorkspaceWithOwner(
  tx: TenantTx,
  input: SignupInput,
  opts: { now?: () => Date } = {},
): Promise<SignupResult> {
  const email = normalizeEmail(input.email);
  const slug = input.workspaceSlug.trim();
  const now = opts.now ?? (() => new Date());

  if (await tx.user.findUnique({ where: { email }, select: { id: true } })) return { ok: false, reason: "email_taken" };
  if (await tx.workspace.findUnique({ where: { slug }, select: { id: true } })) return { ok: false, reason: "slug_taken" };
  // Un espace supprimé garde son slug réservé tant que sa preuve existe (12 mois) : ses anciens liens
  // publics ne doivent pas mener aux formulaires d'un autre client.
  if (await tx.workspaceDeletion.findFirst({ where: { workspaceSlug: slug, completedAt: { not: null } }, select: { id: true } })) {
    return { ok: false, reason: "slug_taken" };
  }

  const passwordHash = await hashPassword(input.password);
  const workspace = await tx.workspace.create({
    data: { slug, name: input.workspaceName.trim(), planCode: TRIAL_PLAN_CODE },
  });
  const user = await tx.user.create({ data: { email, passwordHash } });

  const periodStart = now();
  await tenantBillingTx(tx, workspace.id).upsertSubscription(workspace.id, {
    provider: "SIMULATED",
    planCode: TRIAL_PLAN_CODE,
    status: "TRIALING",
    currentPeriodStart: periodStart,
    currentPeriodEnd: new Date(periodStart.getTime() + SIMULATED_PERIOD_DAYS * 24 * 3_600_000),
  });

  await tx.membership.create({ data: { workspaceId: workspace.id, userId: user.id, role: "OWNER" } });

  return { ok: true, userId: user.id, workspaceId: workspace.id, workspaceSlug: workspace.slug };
}

// --- Invitations (acceptation) ----------------------------------------------------------------------

// Durée de validité d'une invitation : 7 jours (ADR 0001 §13).
export const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type InvitationRow = {
  id: string;
  workspaceId: string;
  email: string;
  role: MemberRole;
  expiresAt: Date;
  acceptedAt: Date | null;
};

export type InvitationLookup = {
  findByTokenHash(tokenHash: string): Promise<InvitationRow | null>;
};

export type InvitationResolution =
  | { status: "invalid" }
  | {
      status: "valid";
      invitation: InvitationRow;
      workspace: { id: string; slug: string; name: string };
    };

// Résolution pure d'une invitation (jeton brut → invitation + espace). `lookup` et `getWorkspace`
// sont injectés (base en production, mocks en test). Un jeton inconnu, expiré, déjà accepté ou
// portant le rôle OWNER (jamais transférable par invitation) répond `invalid` SANS révéler l'espace
// ni l'adresse.
export async function resolveInvitation(
  token: string,
  lookup: InvitationLookup,
  getWorkspace: (workspaceId: string) => Promise<{ name: string; slug: string } | null>,
  now: () => Date = () => new Date(),
): Promise<InvitationResolution> {
  if (!token) return { status: "invalid" };
  const invitation = await lookup.findByTokenHash(hashToken(token));
  if (!invitation) return { status: "invalid" };
  if (invitation.role === "OWNER") return { status: "invalid" };
  if (invitation.acceptedAt !== null) return { status: "invalid" };
  if (invitation.expiresAt.getTime() <= now().getTime()) return { status: "invalid" };
  const workspace = await getWorkspace(invitation.workspaceId);
  if (!workspace) return { status: "invalid" };
  return { status: "valid", invitation, workspace: { id: invitation.workspaceId, slug: workspace.slug, name: workspace.name } };
}

// Résolution réelle pour la page et l'action `/admin/invite?token=…` : jeton → Invitation (lookup
// global par tokenHash) → espace. `Invitation` est sous RLS FORCE : ce lookup global passe par la
// fonction SECURITY DEFINER `resolve_invitation_by_token_hash` (migration
// 20261218000000_invitation_resolver), via `findInvitationByTokenHash` (voir
// docs/inscription-invitations.md).
export async function getInvitationResolution(token: string): Promise<InvitationResolution> {
  return resolveInvitation(token, { findByTokenHash: findInvitationByTokenHash }, findWorkspaceNameById);
}

export type AcceptInvitationResult =
  | { ok: true; workspaceId: string; workspaceSlug: string }
  | { ok: false; reason: "invalid" };

// Accepte une invitation dans LA transaction de l'appelant. La revendication du jeton est un UPDATE
// conditionnel (acceptedAt null + non expiré) : un jeton ne sert qu'une fois, même sous concurrence.
// La limite de membres est vérifiée sous verrou consultatif (même transaction) ; un dépassement lève
// `QuotaExceededError("members", limite)` — l'appelant répond 402, la transaction annule la
// revendication (le jeton redevient disponible).
export async function acceptInvitation(
  tx: TenantTx,
  args: {
    invitation: InvitationRow;
    workspaceSlug: string;
    userId: string;
    quota: Pick<QuotaTx, "countUnderLock">;
    plan: Plan;
    blocking: boolean;
    now?: () => Date;
  },
): Promise<AcceptInvitationResult> {
  const now = args.now ?? (() => new Date());

  // Défense en profondeur : une invitation ne porte jamais OWNER (déjà refusé à la résolution).
  if (args.invitation.role === "OWNER") return { ok: false, reason: "invalid" };

  const claimed = await tx.invitation.updateMany({
    where: { id: args.invitation.id, acceptedAt: null, expiresAt: { gt: now() } },
    data: { acceptedAt: now() },
  });
  if (claimed.count !== 1) return { ok: false, reason: "invalid" };

  const check = await assertCanCreate(args.quota, {
    workspaceId: args.invitation.workspaceId,
    metric: "members",
    plan: args.plan,
    blocking: args.blocking,
  });
  if (!check.ok) throw new QuotaExceededError("members", check.limit);

  // Alerte de seuils 80 % / 100 % (ADR 0001 §8.2) : entrée AuditLog sans doublon, même transaction.
  if (check.count !== undefined) {
    await recordQuotaThresholdAlerts(tx, {
      workspaceId: args.invitation.workspaceId,
      metric: "members",
      period: LIFETIME_PERIOD,
      previousValue: check.count,
      newValue: check.count + 1,
      limit: args.plan.limits.members,
    });
  }

  const existing = await tx.membership.findUnique({
    where: { workspaceId_userId: { workspaceId: args.invitation.workspaceId, userId: args.userId } },
  });
  if (!existing) {
    await tx.membership.create({
      data: { workspaceId: args.invitation.workspaceId, userId: args.userId, role: args.invitation.role },
    });
  }

  await tx.auditLog.create({
    data: {
      workspaceId: args.invitation.workspaceId,
      actorType: "user",
      actorId: args.userId,
      action: "membership.invite_accept",
      targetId: args.invitation.id,
    },
  });

  return { ok: true, workspaceId: args.invitation.workspaceId, workspaceSlug: args.workspaceSlug };
}

export type CreateAccountAcceptResult =
  | { ok: true; userId: string; workspaceId: string; workspaceSlug: string }
  | { ok: false; reason: "email_taken" | "invalid" };

// Crée un compte (User sans espace) puis accepte l'invitation, dans LA transaction de l'appelant :
// le jeton est consommé et l'appartenance créée atomiquement avec la création du compte — si la
// limite de membres est atteinte (QuotaExceededError), la transaction annule aussi le compte.
export async function createAccountAndAcceptInvitation(
  tx: TenantTx,
  args: {
    invitation: InvitationRow;
    workspaceSlug: string;
    email: string;
    password: string;
    quota: Pick<QuotaTx, "countUnderLock">;
    plan: Plan;
    blocking: boolean;
    now?: () => Date;
  },
): Promise<CreateAccountAcceptResult> {
  const email = normalizeEmail(args.email);
  if (await tx.user.findUnique({ where: { email }, select: { id: true } })) return { ok: false, reason: "email_taken" };
  const passwordHash = await hashPassword(args.password);
  const user = await tx.user.create({ data: { email, passwordHash } });

  const accepted = await acceptInvitation(tx, {
    invitation: args.invitation,
    workspaceSlug: args.workspaceSlug,
    userId: user.id,
    quota: args.quota,
    plan: args.plan,
    blocking: args.blocking,
    now: args.now,
  });
  if (!accepted.ok) return { ok: false, reason: "invalid" };
  return { ok: true, userId: user.id, workspaceId: accepted.workspaceId, workspaceSlug: accepted.workspaceSlug };
}

// --- Session / connexion (réutilisé par l'inscription et l'acceptation d'invitation) ---------------

// Vérifie un couple e-mail / mot de passe (argon2id ou empreinte scrypt héritée) et renvoie
// l'utilisateur, ou null. Ne crée pas de session (l'appelant décide de la suite).
export async function authenticateUser(email: string, password: string): Promise<{ userId: string; email: string } | null> {
  const user = await tenantDb(defaultContext(), (db) => db.user.findUnique({ where: { email: normalizeEmail(email) } }));
  if (!user || !user.passwordHash || !(await verifyPassword(password, user.passwordHash))) return null;
  return { userId: user.id, email: user.email };
}

// Crée la session en base et pose le cookie (httpOnly, SameSite=Lax, Secure en production).
export async function establishSession(userId: string): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE, await createSession(userId), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_MS / 1000,
  });
}
