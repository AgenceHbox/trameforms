-- Retour arrière du correctif post-M3 : retire la fonction de résolution, les droits sur Session et
-- les privilèges par défaut. Additif : la garde de retour M3 (down.sql) reste inchangée.

BEGIN;

DROP FUNCTION IF EXISTS "resolve_workspace_domain"(text);

ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM "trameforms_app";
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE USAGE ON SEQUENCES FROM "trameforms_app";
REVOKE SELECT, INSERT, UPDATE, DELETE ON "Session" FROM "trameforms_app";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261203100000_post_m3_grants';

COMMIT;
