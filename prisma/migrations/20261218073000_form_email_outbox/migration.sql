-- E-mails de confirmation (répondant) et de notification (admin) envoyés via l'outbox (V2.1) :
-- réglages e-mail posés sur Form (JSONB, validés applicativement) et nature de la livraison.
-- Migration additive : aucune donnée existante ne change, aucune colonne supprimée.
CREATE TYPE "DeliveryKind" AS ENUM ('WEBHOOK', 'EMAIL_CONFIRMATION', 'EMAIL_ADMIN');

ALTER TABLE "Delivery" ADD COLUMN "kind" "DeliveryKind" NOT NULL DEFAULT 'WEBHOOK';

ALTER TABLE "Form" ADD COLUMN "emailSettings" JSONB;
