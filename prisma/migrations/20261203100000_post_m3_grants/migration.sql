-- Correctif post-revue (03/12/2026) : M3 n'a accordé les droits à `trameforms_app` que sur les
-- tables ALORS EXISTANTES. `Session`, créée ensuite par 20261203090000_admin_session, est donc
-- restée sans aucun droit pour le rôle applicatif non propriétaire : le premier `db.session.create`
-- échouait en SQLSTATE 42501 (« permission denied for table Session »), rendant l'authentification
-- SaaS inutilisable. On accorde ici les droits manquants, on pose des privilèges par défaut pour
-- toute table future (le `GRANT … ON ALL TABLES` de M3 est un instantané), et on fournit la fonction
-- de résolution de domaine autorisé (WorkspaceDomain est sous RLS FORCE, invisible sans
-- `app.workspace_id` pour le rôle applicatif).

-- Droits sur Session (cohérents avec ceux accordés par M3 aux tables existantes ; Session n'est pas
-- un modèle à tenant — pas de `workspaceId` — et n'est pas sous RLS, comme User/Membership/Workspace/
-- Subscription, dont les droits viennent du GRANT global de M3).
GRANT SELECT, INSERT, UPDATE, DELETE ON "Session" TO "trameforms_app";

-- Toute table/sequence créée à l'avenir par le rôle de migration hérite des mêmes droits, afin qu'un
-- ajout postérieur à M3 ne reproduise pas le même oubli.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO "trameforms_app";
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE ON SEQUENCES TO "trameforms_app";

-- Lookup de domaine autorisé (ADR 0001 §5) : la résolution publique lit `WorkspaceDomain` qui, à la
-- différence de `Workspace` (slug), est sous RLS FORCE. Une fonction SECURITY DEFINER (propriétaire =
-- rôle de migration, qui contourne la RLS) ne renvoie que les champs nécessaires à la résolution ; le
-- rôle applicatif peut l'exécuter, jamais lire la table entière. `search_path` figé (pas d'injection
-- par le chemin de recherche).
CREATE FUNCTION "resolve_workspace_domain"(p_hostname text)
RETURNS TABLE ("workspaceId" text, "slug" text, "status" text, "verifiedAt" timestamp(3))
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT d."workspaceId", w."slug", w."status"::text, d."verifiedAt"
  FROM "WorkspaceDomain" d
  JOIN "Workspace" w ON w."id" = d."workspaceId"
  WHERE d."hostname" = p_hostname;
$$;

REVOKE ALL ON FUNCTION "resolve_workspace_domain"(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "resolve_workspace_domain"(text) TO "trameforms_app";
