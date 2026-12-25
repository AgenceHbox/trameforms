-- Fermeture et limite de réponses d'un formulaire (parité Jotform « limites de soumission »).
-- Réglages posés sur Form, comme thankYouUrl : ils ne créent pas de FormVersion (les versions
-- publiées restent immuables). Colonnes nullables : NULL = pas de fermeture / illimité. Additif :
-- aucune donnée existante n'est touchée, aucune ligne n'est réécrite.

-- AlterTable
ALTER TABLE "Form" ADD COLUMN     "closeAt" TIMESTAMP(3),
ADD COLUMN     "maxSubmissions" INTEGER,
ADD COLUMN     "closedMessage" TEXT;
