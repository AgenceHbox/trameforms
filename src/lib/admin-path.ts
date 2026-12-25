// Chemins de l'administration, avec ou sans espace (ADR 0001 §12). En self-hosted, l'admin vit sous
// `/admin/…` (espace `default`, sélecteur masqué). En saas, sous `/admin/w/<slug>/…` : le segment
// nomme l'espace courant. Ce module centralise la construction pour que pages, actions et liens
// restent cohérents dans les deux modes.

// Espace courant à partir d'une session (le slug est la source de vérité de l'URL).
export function adminPath(workspaceSlug: string | undefined, rest: string): string {
  return workspaceSlug ? `/admin/w/${workspaceSlug}${rest}` : `/admin${rest}`;
}

// Racine de l'admin pour un espace donné (liste des formulaires en self-hosted, écrans de l'espace en saas).
export function adminHomePath(workspaceSlug: string | undefined): string {
  return adminPath(workspaceSlug, "");
}
