// Authentification des routes `/api/v1` par clé API (ADR 0001 §5, §7). La clé DÉTERMINE l'espace ;
// l'hôte ne fait que désigner l'espace attendu. Une clé valide de l'espace A présentée sur l'hôte de
// B est refusée (403), jamais un accès croisé. Chaque refus identifiable est tracé dans `AuditLog`
// (acteur `api_key`, clé identifiée par son préfixe seulement, jamais le secret). `lastUsedAt` est mis
// à jour au plus une fois par minute.

import { isValidApiKeyFormat, prefixOf, verifyApiKey } from "@/lib/api-keys";
import { db } from "@/lib/db";
import type { Mode } from "../mode";
import { getMode } from "../mode";
import { requestHost } from "./context";
import { tenantDb } from "./db";
import { resolvePublicWorkspace, type WorkspaceLookup } from "./resolve";
import { tenantContext, type TenantContext } from "./types";

export type ApiKeyRecord = {
  id: string;
  workspaceId: string;
  prefix: string;
  hash: string;
  scopes: string[];
  revokedAt: Date | null;
  expiresAt: Date | null;
  lastUsedAt: Date | null;
};

export type ApiKeyResolver = (prefix: string) => Promise<ApiKeyRecord | null>;

// Lecture réelle de la clé par son préfixe (unique globalement). `ApiKey` est sous RLS FORCE : le rôle
// applicatif n'y voit aucune ligne sans `app.workspace_id`, qu'on ne connaît pas encore (la clé
// détermine l'espace). On passe par la fonction SECURITY DEFINER `resolve_api_key` (migration
// 20261207000000_api_key_resolver), même motif que `resolve_workspace_domain`.
const defaultResolver: ApiKeyResolver = async (prefix) => {
  const rows = await db.$queryRaw<ApiKeyRecord[]>`
    SELECT "id", "workspaceId", "prefix", "hash", "scopes", "revokedAt", "expiresAt", "lastUsedAt"
    FROM "resolve_api_key"(${prefix})
  `;
  return rows[0] ?? null;
};

// Lookup de résolution d'hôte, identique à celui de `context.ts` (`Workspace.slug` n'est pas sous
// RLS ; `WorkspaceDomain` passe par la fonction SECURITY DEFINER `resolve_workspace_domain`).
const prismaWorkspaceLookup: WorkspaceLookup = {
  async findBySlug(slug) {
    const workspace = await db.workspace.findUnique({
      where: { slug },
      select: { id: true, slug: true, status: true },
    });
    return workspace ? { workspaceId: workspace.id, slug: workspace.slug, status: workspace.status } : null;
  },
  async findDomainByHostname(hostname) {
    const rows = await db.$queryRaw<{ workspaceId: string; slug: string; status: string; verifiedAt: Date | null }[]>`
      SELECT "workspaceId", "slug", "status", "verifiedAt" FROM "resolve_workspace_domain"(${hostname})
    `;
    const domain = rows[0];
    return domain
      ? { workspaceId: domain.workspaceId, slug: domain.slug, status: domain.status, verifiedAt: domain.verifiedAt }
      : null;
  },
};

export type ApiAuthOptions = {
  mode?: Mode;
  rootDomain?: string | null;
  lookup?: WorkspaceLookup;
  resolver?: ApiKeyResolver;
  now?: () => Date;
  requiredScope?: string;
  lastUsedAtMinIntervalMs?: number;
};

export type ApiAuthSuccess = { ok: true; ctx: TenantContext; keyId: string; prefix: string };
export type ApiAuthFailure = { ok: false; status: 401 | 403 | 404; error: string };
export type ApiAuthResult = ApiAuthSuccess | ApiAuthFailure;

const LAST_USED_MIN_INTERVAL_MS = 60_000;

// Jeton « Bearer tfk_… » lu uniquement dans l'en-tête Authorization. Un paramètre d'URL ou un cookie
// n'est jamais accepté (ADR 0001 §7) : ils sont ignorés, donc refusés.
export function bearerToken(headers: { get(name: string): string | null }): string | null {
  const value = headers.get("authorization");
  if (!value) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(value.trim());
  return match ? match[1] : null;
}

export async function authenticateApiKey(
  headers: { get(name: string): string | null },
  options: ApiAuthOptions = {},
): Promise<ApiAuthResult> {
  const mode = options.mode ?? getMode();
  const now = options.now ?? (() => new Date());
  const resolver = options.resolver ?? defaultResolver;
  const rootDomain = options.rootDomain !== undefined ? options.rootDomain : (process.env.TRAMEFORMS_ROOT_DOMAIN ?? null);
  const interval = options.lastUsedAtMinIntervalMs ?? LAST_USED_MIN_INTERVAL_MS;

  const token = bearerToken(headers);
  if (!token || !isValidApiKeyFormat(token)) return { ok: false, status: 401, error: "Clé API absente ou mal formée." };
  const prefix = prefixOf(token)!;

  const key = await resolver(prefix);
  if (!key) return { ok: false, status: 401, error: "Clé API inconnue." };

  // Le préfixe n'est pas un secret (affiché dans l'admin) : l'authentification réelle est la
  // comparaison à temps constant du secret complet contre l'empreinte stockée.
  if (!verifyApiKey(token, key.hash)) return { ok: false, status: 401, error: "Clé API inconnue." };

  if (key.revokedAt) {
    await auditDenied(key, "revoked", mode);
    return { ok: false, status: 401, error: "Clé API révoquée." };
  }
  if (key.expiresAt && key.expiresAt.getTime() <= now().getTime()) {
    await auditDenied(key, "expired", mode);
    return { ok: false, status: 401, error: "Clé API expirée." };
  }

  const host = requestHost(headers);
  const resolution = await resolvePublicWorkspace({ host, mode, rootDomain, lookup: options.lookup ?? prismaWorkspaceLookup });
  if (!resolution.ok) return { ok: false, status: 404, error: "Espace introuvable." };

  if (resolution.workspaceId !== key.workspaceId) {
    await auditDenied(key, "workspace", mode);
    return { ok: false, status: 403, error: "Cette clé ne correspond pas à cet espace." };
  }

  if (options.requiredScope && !key.scopes.includes(options.requiredScope)) {
    await auditDenied(key, "scope", mode);
    return { ok: false, status: 403, error: "Portée insuffisante." };
  }

  await touchLastUsed(key, now(), mode, interval);

  return {
    ok: true,
    ctx: tenantContext(key.workspaceId, mode, { type: "api_key", keyId: key.id, scopes: key.scopes }),
    keyId: key.id,
    prefix: key.prefix,
  };
}

// Trace d'un refus : l'acteur est la clé (préfixe seulement, jamais le secret ni l'identifiant), le
// motif est en `targetId`. Le refus tient même si la trace échoue (jamais bloquant).
async function auditDenied(key: ApiKeyRecord, reason: string, mode: Mode): Promise<void> {
  try {
    await tenantDb(
      tenantContext(key.workspaceId, mode, { type: "api_key", keyId: key.id, scopes: key.scopes }),
      (tx) =>
        tx.auditLog.create({
          data: { workspaceId: key.workspaceId, actorType: "api_key", actorId: key.prefix, action: "api_key.auth_denied", targetId: reason },
        }),
    );
  } catch {
    // jamais bloquant
  }
}

// `lastUsedAt` mis à jour au plus une fois par minute (ADR 0001 §7). Non bloquant en cas d'échec.
async function touchLastUsed(key: ApiKeyRecord, now: Date, mode: Mode, interval: number): Promise<void> {
  if (key.lastUsedAt && now.getTime() - key.lastUsedAt.getTime() < interval) return;
  try {
    await tenantDb(
      tenantContext(key.workspaceId, mode, { type: "api_key", keyId: key.id, scopes: key.scopes }),
      (tx) => tx.apiKey.update({ where: { id: key.id }, data: { lastUsedAt: now } }),
    );
  } catch {
    // jamais bloquant
  }
}
