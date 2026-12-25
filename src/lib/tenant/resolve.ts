// Résolution fiable de l'espace public à partir de l'hôte de la requête (ADR 0001 §5).
// self-hosted : toujours l'espace default, l'hôte est ignoré. saas : sous-domaine
// `<slug>.<TRAMEFORMS_ROOT_DOMAIN>` ou `WorkspaceDomain.hostname` **vérifié**. Hôte inconnu, espace
// suspendu, domaine non vérifié ou adresse IP littérale → aucun espace (404).
//
// La résolution ne repose sur aucun en-tête posé par le client, paramètre ou champ de corps.

import { domainToASCII } from "node:url";
import type { Mode } from "../mode";
import { DEFAULT_WORKSPACE_ID, DEFAULT_WORKSPACE_SLUG } from "./types";

export type PublicResolution =
  | { ok: true; workspaceId: string; slug: string }
  | { ok: false; reason: "unknown-host" | "ip-literal" | "suspended" | "unverified" };

// Hôte normalisé : minuscules, port retiré, point final retiré, IDN en punycode. `null` = hôte absent
// ou invalide (ne résout jamais d'espace en saas).
export function normalizeHost(host: string | null | undefined): string | null {
  if (!host) return null;
  let h = host.trim().toLowerCase();
  if (h.startsWith("[")) {
    // IPv6 littérale entre crochets : le port éventuel (après « ] ») est ignoré.
    const end = h.indexOf("]");
    if (end <= 0) return null;
    h = h.slice(1, end);
  } else {
    h = h.replace(/:\d+$/, ""); // port « exemple.fr:443 »
    h = h.replace(/\.$/, ""); // point final « exemple.fr. »
  }
  if (!h) return null;
  if (isIpLiteral(h)) return h; // IP littérale conservée telle quelle (jamais résolue en saas)
  const ascii = domainToASCII(h);
  return ascii || null;
}

// Adresse IP littérale (IPv4 ou IPv6) : jamais résolue en espace saas (ADR 0001 §5).
export function isIpLiteral(host: string): boolean {
  if (host.includes(":")) return true; // IPv6 (éventuellement en notation compressée)
  const parts = host.split(".");
  if (parts.length !== 4) return false;
  return parts.every((part) => /^\d{1,3}$/.test(part));
}

// Sous-domaine de la racine, ou null si l'hôte n'est pas un sous-domaine strict de celle-ci.
export function subdomainForRoot(host: string, rootDomain: string): string | null {
  const root = normalizeHost(rootDomain);
  if (!root || host === root || !host.endsWith(`.${root}`)) return null;
  const sub = host.slice(0, host.length - root.length - 1);
  return sub || null;
}

export type WorkspaceLookup = {
  findBySlug(slug: string): Promise<{ workspaceId: string; slug: string; status: string } | null>;
  findDomainByHostname(hostname: string): Promise<{
    workspaceId: string;
    slug: string;
    status: string;
    verifiedAt: Date | null;
  } | null>;
};

// Résolution publique de l'espace. `lookup` est injecté (requêtes réelles en production, mocks en
// test) : cette fonction reste pure et déterministe.
export async function resolvePublicWorkspace(opts: {
  host: string | null;
  mode: Mode;
  rootDomain: string | null;
  lookup: WorkspaceLookup;
}): Promise<PublicResolution> {
  const { host, mode, rootDomain, lookup } = opts;

  if (mode !== "saas") {
    return { ok: true, workspaceId: DEFAULT_WORKSPACE_ID, slug: DEFAULT_WORKSPACE_SLUG };
  }

  const normalized = normalizeHost(host);
  if (!normalized || isIpLiteral(normalized)) return { ok: false, reason: "ip-literal" };

  // 1. Sous-domaine `<slug>.<racine>` : le premier segment nomme l'espace.
  const slug = rootDomain ? subdomainForRoot(normalized, rootDomain) : null;
  if (slug) {
    const workspace = await lookup.findBySlug(slug);
    if (!workspace) return { ok: false, reason: "unknown-host" };
    if (workspace.status !== "ACTIVE") return { ok: false, reason: "suspended" };
    return { ok: true, workspaceId: workspace.workspaceId, slug: workspace.slug };
  }

  // 2. Domaine personnalisé, uniquement s'il est vérifié (TXT `_trameforms.<hôte>`).
  const domain = await lookup.findDomainByHostname(normalized);
  if (!domain || !domain.verifiedAt) return { ok: false, reason: domain ? "unverified" : "unknown-host" };
  if (domain.status !== "ACTIVE") return { ok: false, reason: "suspended" };
  return { ok: true, workspaceId: domain.workspaceId, slug: domain.slug };
}
