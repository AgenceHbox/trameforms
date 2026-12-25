-- Retour arrière de M2 (ADR 0001 §10.1) : rétablit exactement l'état M1 (écriture par l'image
-- antérieure possible). Les FK simples et l'unicité globale de Form.slug, conservées par M2, sont
-- vérifiées présentes. La garde de retour ci-dessous refuse le retour si la base n'est plus
-- exactement une instance mono-client (une garde refusée laisse la base intacte : transaction annulée).

BEGIN;

-- --- Garde de retour (rollback-guard.sql, identique en tête de down.sql M3) ----------------------
DO $$
DECLARE d CONSTANT text := '00000000-0000-4000-8000-000000000001';
BEGIN
  IF (SELECT count(*) FROM "Workspace") <> 1 OR NOT EXISTS (SELECT 1 FROM "Workspace" WHERE id = d)
  THEN RAISE EXCEPTION 'retour refusé : un seul espace, default, est admis'; END IF;
  IF EXISTS (SELECT 1 FROM "Form"        WHERE "workspaceId" IS DISTINCT FROM d)
  OR EXISTS (SELECT 1 FROM "FormVersion" WHERE "workspaceId" IS DISTINCT FROM d)
  OR EXISTS (SELECT 1 FROM "Submission"  WHERE "workspaceId" IS DISTINCT FROM d)
  OR EXISTS (SELECT 1 FROM "Attachment"  WHERE "workspaceId" IS DISTINCT FROM d)
  OR EXISTS (SELECT 1 FROM "Delivery"    WHERE "workspaceId" IS DISTINCT FROM d)
  THEN RAISE EXCEPTION 'retour refusé : lignes hors de default'; END IF;
  IF EXISTS (SELECT 1 FROM "Attachment" WHERE "storageLayout" <> 'FLAT')
  THEN RAISE EXCEPTION 'retour refusé : pièces WORKSPACE, lancer migrate-uploads --to flat'; END IF;
  IF EXISTS (SELECT 1 FROM "Form" WHERE "webhookEndpointId" IS NOT NULL)
  OR EXISTS (SELECT 1 FROM "Delivery" WHERE "webhookEndpointId" IS NOT NULL AND "status" = 'PENDING')
  THEN RAISE EXCEPTION 'retour refusé : formulaires ou livraisons en attente liés à un point de terminaison'; END IF;
END $$;

-- --- Retrait des objets posés par M2 (ordre inverse) ---------------------------------------------
ALTER TABLE "Form"     DROP CONSTRAINT "Form_single_destination",
                       DROP CONSTRAINT "Form_workspaceId_webhookEndpointId_fkey";
ALTER TABLE "Delivery" DROP CONSTRAINT "Delivery_workspaceId_webhookEndpointId_fkey",
                       DROP CONSTRAINT "Delivery_workspaceId_submissionId_fkey";
ALTER TABLE "Attachment" DROP CONSTRAINT "Attachment_workspaceId_submissionId_fkey",
                         DROP CONSTRAINT "Attachment_workspaceId_formId_fkey";
ALTER TABLE "Submission" DROP CONSTRAINT "Submission_workspaceId_formVersionId_fkey",
                         DROP CONSTRAINT "Submission_workspaceId_formId_fkey";
ALTER TABLE "FormVersion" DROP CONSTRAINT "FormVersion_workspaceId_formId_fkey";

DROP INDEX "Form_workspaceId_slug_key",
           "Form_workspaceId_id_key",
           "Form_workspaceId_legacyFormId_key",
           "FormVersion_workspaceId_id_key",
           "Submission_workspaceId_id_key",
           "WebhookEndpoint_workspaceId_id_key";

-- Nullabilité et défaut de l'état M1 (pour les 5 tables ; le défaut de colonne y reste posé).
ALTER TABLE "Form"        ALTER COLUMN "workspaceId" DROP NOT NULL;
ALTER TABLE "FormVersion" ALTER COLUMN "workspaceId" DROP NOT NULL;
ALTER TABLE "Submission"  ALTER COLUMN "workspaceId" DROP NOT NULL;
ALTER TABLE "Attachment"  ALTER COLUMN "workspaceId" DROP NOT NULL;
ALTER TABLE "Delivery"    ALTER COLUMN "workspaceId" DROP NOT NULL;

-- Les FK simples et l'unicité globale du slug, conservées par M2, sont vérifiées présentes.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Submission_formId_fkey')
     OR NOT EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'Form_slug_key')
  THEN RAISE EXCEPTION 'état M1 incomplet'; END IF;
END $$;

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261203070000_multitenant_m2';

COMMIT;
