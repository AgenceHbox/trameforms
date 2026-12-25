-- Retour arrière de 20261224000000_widget_library. Refusé tant qu'une version publiée d'un formulaire
-- utilise un widget de bibliothèque : sans les tables, ce formulaire ne s'afficherait plus. Les widgets
-- non utilisés disparaissent avec la table : les exporter avant s'ils sont encore utiles. La ligne
-- `_prisma_migrations` est retirée pour qu'un `prisma migrate deploy` ultérieur reparte d'un état
-- propre (même règle que les autres down.sql, ADR 0001 §10.1).

BEGIN;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "FormVersion"
    WHERE "publishedAt" IS NOT NULL AND jsonb_path_exists("schema", '$.** ? (@.type == "widgetBibliotheque")')
  ) THEN
    RAISE EXCEPTION 'retour refusé : un formulaire publié utilise un widget de bibliothèque';
  END IF;
END $$;

DROP TABLE "WidgetVersion";
DROP TABLE "Widget";
DROP FUNCTION "widget_version_immutable"();
DROP TYPE "WidgetStatus";
DROP TYPE "WidgetOrigin";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261224000000_widget_library';

COMMIT;
