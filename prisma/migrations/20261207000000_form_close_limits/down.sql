-- Retour arrière de 20261207000000_form_close_limits : retire les trois colonnes de fermeture.
-- Additif (aucune donnée touchée) : le down est un simple DROP COLUMN. La ligne `_prisma_migrations`
-- est retirée pour qu'un `prisma migrate deploy` ultérieur reparte d'un état propre (même règle que
-- les down.sql M1/M2/M3 et admin_session, ADR 0001 §10.1).

BEGIN;

ALTER TABLE "Form" DROP COLUMN "closeAt";
ALTER TABLE "Form" DROP COLUMN "maxSubmissions";
ALTER TABLE "Form" DROP COLUMN "closedMessage";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261207000000_form_close_limits';

COMMIT;
