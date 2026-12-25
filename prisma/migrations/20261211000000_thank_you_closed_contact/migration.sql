-- Page de remerciement configurable (A2) et contact de fermeture (A5).
-- Additif : les colonnes sont nulles par défaut, aucun comportement existant ne change.
ALTER TABLE "Form"
  ADD COLUMN "thankYouMessage" TEXT,
  ADD COLUMN "thankYouDelay" TEXT,
  ADD COLUMN "closedContact" TEXT;
