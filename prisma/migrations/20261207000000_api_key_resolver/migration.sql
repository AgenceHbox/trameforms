-- Lookup de clé API par préfixe (ADR 0001 §5, §7). `ApiKey.prefix` est unique globalement, mais la
-- table est sous RLS FORCE (M3) : le rôle applicatif non propriétaire `trameforms_app` n'y voit
-- aucune ligne sans `app.workspace_id`, qu'on ne connaît pas encore — la clé DÉTERMINE l'espace.
-- Une fonction SECURITY DEFINER (propriétaire = rôle de migration, qui contourne la RLS) ne renvoie
-- que les champs nécessaires à l'authentification ; le rôle applicatif peut l'exécuter, jamais lire la
-- table entière. Même motif que `resolve_workspace_domain` (20261203100000_post_m3_grants).

CREATE FUNCTION "resolve_api_key"(p_prefix text)
RETURNS TABLE ("id" text, "workspaceId" text, "prefix" text, "hash" text, "scopes" text[], "revokedAt" timestamp(3), "expiresAt" timestamp(3), "lastUsedAt" timestamp(3))
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT k."id", k."workspaceId", k."prefix", k."hash", k."scopes", k."revokedAt", k."expiresAt", k."lastUsedAt"
  FROM "ApiKey" k
  WHERE k."prefix" = p_prefix;
$$;

REVOKE ALL ON FUNCTION "resolve_api_key"(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "resolve_api_key"(text) TO "trameforms_app";
