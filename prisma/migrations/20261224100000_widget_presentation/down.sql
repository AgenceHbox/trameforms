-- Retour arrière de 20261224100000_widget_presentation : à jouer avant celui de
-- 20261224000000_widget_library. Les liens, captures et déclarations d'accessibilité sont perdus ; les
-- widgets, leurs versions et les formulaires ne changent pas.

BEGIN;

ALTER TABLE "Widget"
  DROP COLUMN "accessible",
  DROP COLUMN "screenshot",
  DROP COLUMN "videoUrl",
  DROP COLUMN "demoUrl";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261224100000_widget_presentation';

COMMIT;
