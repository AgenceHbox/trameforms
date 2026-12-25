-- Retour arrière de 20261203090000_admin_session : supprime la table Session (et sa clé étrangère
-- vers User). Ce down doit être rejoué AVANT down.sql M1 : M1 supprime la table User, or la contrainte
-- `Session_userId_fkey` y ferait sinon échouer `DROP TABLE User`. La ligne `_prisma_migrations` est
-- retirée pour qu'un `prisma migrate deploy` ultérieur reparte d'un état propre (même règle que les
-- down.sql M1/M2/M3, ADR 0001 §10.1).

BEGIN;

ALTER TABLE "Session" DROP CONSTRAINT "Session_userId_fkey";
DROP TABLE "Session";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261203090000_admin_session';

COMMIT;
