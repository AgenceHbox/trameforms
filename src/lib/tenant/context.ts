// Construction du `TenantContext` d'une requête, côté serveur (ADR 0001 §5). La résolution ne
// repose sur aucun en-tête posé par le client, paramètre ou champ de corps : elle lit l'hôte (public)
// ou la session/appartenance (admin).
//
// - Public (`/f/[slug]`, `/api/forms/…`, `/api/uploads`, `/uploads/…`) : hôte → espace (resolve.ts).
// - Admin : session → `Membership` (le rôle vit dans l'espace, `src/lib/admin-dal.ts`).
// - Système (cron, connecteur Twenty) : itère les espaces actifs (aucun contournement de RLS).

import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import type { Mode } from "../mode";
import { getMode } from "../mode";
import { resolvePublicWorkspace, type WorkspaceLookup } from "./resolve";
import { defaultContext, tenantContext, type MemberRole, type TenantContext } from "./types";

// Session d'administration résolue (voir src/lib/admin-dal.ts). Définie ici pour éviter un cycle
// d'imports : admin-dal construit la session, context.ts la transforme en `TenantContext`.
export type AdminSession = {
  userId: string;
  email: string;
  workspaceId: string;
  workspaceSlug: string;
  role: MemberRole;
};

// Lookup réel de la résolution publique (ADR 0001 §5) : `Workspace.slug` (sous-domaine) et
// `WorkspaceDomain.hostname` (domaine personnalisé). `Workspace` n'est pas soumis à la RLS ;
// `WorkspaceDomain` l'est, mais la résolution par sous-domaine (chemin principal) ne le consulte pas.
const prismaWorkspaceLookup: WorkspaceLookup = {
  async findBySlug(slug) {
    const workspace = await db.workspace.findUnique({
      where: { slug },
      select: { id: true, slug: true, status: true },
    });
    return workspace ? { workspaceId: workspace.id, slug: workspace.slug, status: workspace.status } : null;
  },
  async findDomainByHostname(hostname) {
    // `WorkspaceDomain` est sous RLS FORCE : le rôle applicatif non propriétaire n'y voit aucune
    // ligne sans `app.workspace_id` (qu'on ne connaît pas encore — c'est précisément ce qu'on résout).
    // La résolution passe donc par la fonction SECURITY DEFINER `resolve_workspace_domain` (posée par
    // la migration post-M3), qui lit la ligne sous les privilèges du rôle de migration.
    const rows = await db.$queryRaw<{ workspaceId: string; slug: string; status: string; verifiedAt: Date | null }[]>`
      SELECT "workspaceId", "slug", "status", "verifiedAt" FROM "resolve_workspace_domain"(${hostname})
    `;
    const domain = rows[0];
    return domain
      ? { workspaceId: domain.workspaceId, slug: domain.slug, status: domain.status, verifiedAt: domain.verifiedAt }
      : null;
  },
};

export type PublicContextOptions = {
  mode?: Mode;
  rootDomain?: string | null;
  lookup?: WorkspaceLookup;
};

// Hôte de la requête (ADR 0001 §5) : `Host`, sauf derrière un proxy de confiance (`TRUST_PROXY=1`)
// où `X-Forwarded-Host` (posé et écrasé par Traefik) est pris en compte. Jamais un en-tête forgé
// par le client sans ce contrat.
export function requestHost(headers: { get(name: string): string | null }): string | null {
  if (process.env.TRUST_PROXY === "1") {
    const forwarded = headers.get("x-forwarded-host");
    if (forwarded) return forwarded.split(",")[0]?.trim() || null;
  }
  return headers.get("host");
}

// Contexte public d'une requête : l'hôte désigne l'espace. En self-hosted, toujours l'espace
// `default` (comportement inchangé). En saas, hôte inconnu, domaine non vérifié, espace suspendu ou
// adresse IP littérale → 404 (`notFound`), jamais une instance « semi-cloisonnée ».
export async function getPublicTenantContext(host: string | null, options: PublicContextOptions = {}): Promise<TenantContext> {
  const mode = options.mode ?? getMode();
  if (mode !== "saas") return defaultContext();
  const rootDomain = options.rootDomain !== undefined ? options.rootDomain : (process.env.TRAMEFORMS_ROOT_DOMAIN ?? null);
  const resolution = await resolvePublicWorkspace({
    host,
    mode,
    rootDomain,
    lookup: options.lookup ?? prismaWorkspaceLookup,
  });
  if (!resolution.ok) notFound();
  return tenantContext(resolution.workspaceId, mode, { type: "public" });
}

// Contexte d'administration : la session a déjà résolu l'appartenance (espace + rôle) ; l'acteur
// est l'utilisateur connecté. Le segment d'URL ne fait que désigner l'espace (ADR 0001 §5).
export function adminTenantContext(session: AdminSession): TenantContext {
  return tenantContext(session.workspaceId, getMode(), { type: "user", userId: session.userId, role: session.role });
}

// Espaces actifs (acteur `system`) : le cron et le connecteur Twenty itèrent ces espaces et ouvrent
// une transaction par espace (ADR 0001 §5, §6.3). `Workspace` n'est pas soumis à la RLS.
//
// `includeDeleting` : ajoute les espaces en cours de suppression. Réservé aux purges de conservation —
// les 30 jours de grâce ne doivent pas prolonger les durées annoncées. Jamais pour les livraisons.
export async function listActiveWorkspaceIds(options: { includeDeleting?: boolean } = {}): Promise<string[]> {
  const rows = await db.workspace.findMany({
    where: options.includeDeleting ? { status: { in: ["ACTIVE", "DELETING"] } } : { status: "ACTIVE" },
    select: { id: true },
  });
  return rows.map((row) => row.id);
}

// Résolution d'un espace d'administration par son slug (ADR 0001 §12, segment `/admin/w/<slug>/…`).
// Seul un espace ACTIVE est désignable ; l'appartenance est ensuite vérifiée par la session (l'URL
// ne fait que nommer l'espace, elle n'autorise rien — ADR 0001 §5). DELETING ne se demande que pour la
// page de suppression (`getDeletingWorkspaceSession`).
export async function findWorkspaceBySlug(
  slug: string,
  status: "ACTIVE" | "DELETING" = "ACTIVE",
): Promise<{ id: string; slug: string } | null> {
  const workspace = await db.workspace.findUnique({ where: { slug }, select: { id: true, slug: true, status: true } });
  if (!workspace || workspace.status !== status) return null;
  return { id: workspace.id, slug: workspace.slug };
}

// Nom et slug d'un espace (acceptation d'invitation : affichage « rejoindre <espace> »). `Workspace`
// n'est pas sous RLS (lecture globale directe). On ne rejoint qu'un espace ACTIVE.
export async function findWorkspaceNameById(workspaceId: string): Promise<{ name: string; slug: string } | null> {
  return db.workspace.findUnique({ where: { id: workspaceId, status: "ACTIVE" }, select: { name: true, slug: true } });
}

// Lookup global d'une invitation par empreinte de jeton (acceptation, avant toute appartenance).
// `Invitation.tokenHash` est unique globalement et le jeton est le secret d'autorisation : le
// résoudre ne dépend d'aucun espace connu — le jeton détermine l'espace. `Invitation` est sous RLS
// FORCE (M3) : le rôle applicatif non propriétaire ne peut pas la lire sans `app.workspace_id`
// (qu'on ne connaît pas encore). La résolution passe donc par la fonction SECURITY DEFINER
// `resolve_invitation_by_token_hash` (migration 20261218000000_invitation_resolver), même motif que
// `resolve_workspace_domain` et `resolve_api_key` : la fonction ne renvoie que les champs
// nécessaires, le rôle applicatif peut l'exécuter, jamais lire la table entière. Chemin unique en
// self-hosted et en saas (en self-hosted, le rôle privilégié contourne de toute façon la RLS).
export async function findInvitationByTokenHash(
  tokenHash: string,
): Promise<{ id: string; workspaceId: string; email: string; role: MemberRole; expiresAt: Date; acceptedAt: Date | null } | null> {
  const rows = await db.$queryRaw<
    { id: string; workspaceId: string; email: string; role: MemberRole; expiresAt: Date; acceptedAt: Date | null }[]
  >`
    SELECT "id", "workspaceId", "email", "role", "expiresAt", "acceptedAt"
    FROM "resolve_invitation_by_token_hash"(${tokenHash})
  `;
  return rows[0] ?? null;
}
