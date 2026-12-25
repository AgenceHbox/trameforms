-- Présentation facultative d'un widget (ADR 0003) : liens de démonstration et de vidéo, capture,
-- déclaration d'accessibilité. Colonnes additives ; la RLS et les droits de la table s'y appliquent.
ALTER TABLE "Widget"
  ADD COLUMN "demoUrl" TEXT,
  ADD COLUMN "videoUrl" TEXT,
  ADD COLUMN "screenshot" TEXT,
  ADD COLUMN "accessible" BOOLEAN NOT NULL DEFAULT false;
