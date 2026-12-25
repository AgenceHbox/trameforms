-- Lookup d'invitation par empreinte de jeton (acceptation `/admin/invite?token=…`, ADR 0001 §12).
-- `Invitation.tokenHash` est unique globalement et le jeton brut est le secret d'autorisation : la
-- résolution ne dépend d'AUCUN espace connu — le jeton DÉTERMINE l'espace. Or `Invitation` est sous
-- RLS FORCE (M3) : le rôle applicatif non propriétaire `trameforms_app` n'y voit aucune ligne sans
-- `app.workspace_id`, qu'on ne connaît pas encore (c'est précisément ce qu'on résout). Une fonction
-- SECURITY DEFINER (propriétaire = rôle de migration, qui contourne la RLS) ne renvoie que les
-- champs nécessaires à la résolution ; le rôle applicatif peut l'exécuter, jamais lire la table
-- entière. Même motif que `resolve_api_key` (20261207000000_api_key_resolver) et
-- `resolve_workspace_domain` (20261203100000_post_m3_grants). `search_path` figé (pas d'injection
-- par le chemin de recherche). Le `tokenHash` lui-même n'est PAS renvoyé (empreinte du secret,
-- inutile à l'appelant).

CREATE FUNCTION "resolve_invitation_by_token_hash"(p_token_hash text)
RETURNS TABLE ("id" text, "workspaceId" text, "email" text, "role" "MemberRole", "expiresAt" timestamp(3), "acceptedAt" timestamp(3))
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT i."id", i."workspaceId", i."email", i."role", i."expiresAt", i."acceptedAt"
  FROM "Invitation" i
  WHERE i."tokenHash" = p_token_hash;
$$;

REVOKE ALL ON FUNCTION "resolve_invitation_by_token_hash"(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "resolve_invitation_by_token_hash"(text) TO "trameforms_app";
