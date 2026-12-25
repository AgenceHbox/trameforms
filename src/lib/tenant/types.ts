import type { Mode } from "../mode";

// Identifiant fixe de l'espace « default » (ADR 0001 §4) : il sert de défaut de colonne pendant la
// phase d'expansion (M1) et ne dépend d'aucune requête.
export const DEFAULT_WORKSPACE_ID = "00000000-0000-4000-8000-000000000001";
export const DEFAULT_WORKSPACE_SLUG = "default";

export type MemberRole = "OWNER" | "ADMIN" | "EDITOR" | "VIEWER";

// Qui agit sur une requête : visiteur public d'un formulaire, utilisateur de l'admin, clé API ou
// système (cron, migration). Le tenant ne se déduit jamais d'un élément choisi par le client.
export type Actor =
  | { type: "public" }
  | { type: "user"; userId: string; role: MemberRole }
  | { type: "api_key"; keyId: string; scopes: string[] }
  | { type: "system" };

// Contexte de tenant construit une fois par requête, côté serveur (ADR 0001 §5).
export type TenantContext = {
  workspaceId: string;
  mode: Mode;
  actor: Actor;
};

export function tenantContext(workspaceId: string, mode: Mode, actor: Actor): TenantContext {
  return { workspaceId, mode, actor };
}

// Contexte public de l'espace default (résolution self-hosted des routes publiques).
export function defaultContext(mode: Mode = "self-hosted"): TenantContext {
  return { workspaceId: DEFAULT_WORKSPACE_ID, mode, actor: { type: "public" } };
}

// Contexte « système » d'un espace donné : cron, migration, maintenance. Chaque opération est
// chargée dans le contexte de SON espace (ADR 0001 §5, §6.3) ; le système n'a aucun contournement
// de RLS, il ouvre une transaction par espace.
export function systemContext(workspaceId: string, mode: Mode = "self-hosted"): TenantContext {
  return { workspaceId, mode, actor: { type: "system" } };
}
