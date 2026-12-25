-- Retour arrière de 20261223120000_workspace_deletion. Refusé tant qu'une suppression est ouverte :
-- sans la table, l'espace resterait bloqué en DELETING, sans échéance ni reprise possible. Les preuves
-- de suppression passées disparaissent avec la table : les exporter avant si elles sont encore utiles.
-- La ligne `_prisma_migrations` est retirée pour qu'un `prisma migrate deploy` ultérieur reparte d'un
-- état propre (même règle que les autres down.sql, ADR 0001 §10.1).

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "WorkspaceDeletion" WHERE "cancelledAt" IS NULL AND "completedAt" IS NULL) THEN
    RAISE EXCEPTION 'retour refusé : une suppression d''espace est en cours (l''annuler ou la laisser finir)';
  END IF;
END $$;

DROP TABLE "WorkspaceDeletion";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261223120000_workspace_deletion';

COMMIT;
