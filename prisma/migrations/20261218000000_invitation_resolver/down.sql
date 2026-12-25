-- Retour arrière de 20261218000000_invitation_resolver : retire la fonction de résolution
-- d'invitation. Additif (aucune donnée touchée, aucun droit table modifié) : le down est un simple
-- DROP FUNCTION (les privilèges sur la fonction disparaissent avec elle). La ligne
-- `_prisma_migrations` est retirée pour qu'un `prisma migrate deploy` ultérieur reparte d'un état
-- propre (même règle que les down.sql M1/M2/M3, admin_session et form_close_limits, ADR 0001 §10.1).

BEGIN;

DROP FUNCTION IF EXISTS "resolve_invitation_by_token_hash"(text);

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261218000000_invitation_resolver';

COMMIT;
