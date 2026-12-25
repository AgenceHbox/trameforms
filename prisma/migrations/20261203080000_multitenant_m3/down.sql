-- Retour arrière de M3 (ADR 0001 §10.1) : rétablit exactement l'état M2. La garde de retour est
-- exécutée (refus sinon, même sans doublon de slug) ; la RLS est désactivée AVANT la garde pour que
-- celle-ci voie toutes les lignes quelle que soit la politique. Une garde refusée laisse la base
-- intacte (transaction annulée).

BEGIN;

-- --- Désactivation de la RLS (avant la garde, pour une visibilité complète) -----------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'Form','FormVersion','Submission','Attachment','Delivery',
    'ApiKey','WebhookEndpoint','UsageCounter','AuditLog','Invitation','WorkspaceDomain'
  ] LOOP
    EXECUTE format('ALTER TABLE %I NO FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_tenant_isolation', t);
    EXECUTE format('ALTER TABLE %I DISABLE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;

-- --- Garde de retour (rollback-guard.sql, identique en tête de down.sql M2) -----------------------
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

-- --- Retrait des objets posés par M3 (ordre inverse) ----------------------------------------------
DROP OWNED BY "trameforms_app";
DROP ROLE "trameforms_app";

ALTER TABLE "Form" DROP CONSTRAINT "Form_webhookUrl_default_only";

DROP INDEX "Form_workspaceId_webhookEndpointId_idx",
           "Delivery_workspaceId_webhookEndpointId_idx",
           "Delivery_workspaceId_status_nextAttemptAt_idx",
           "Submission_workspaceId_formId_createdAt_idx";

CREATE INDEX "Submission_formId_createdAt_idx" ON "Submission"("formId", "createdAt");
CREATE INDEX "Delivery_status_nextAttemptAt_idx" ON "Delivery"("status", "nextAttemptAt");

-- Restauration des clés étrangères simples (définitions d'origine : ON UPDATE CASCADE).
ALTER TABLE "FormVersion" ADD CONSTRAINT "FormVersion_formId_fkey" FOREIGN KEY ("formId") REFERENCES "Form"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Submission"  ADD CONSTRAINT "Submission_formId_fkey" FOREIGN KEY ("formId") REFERENCES "Form"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
                          ADD CONSTRAINT "Submission_formVersionId_fkey" FOREIGN KEY ("formVersionId") REFERENCES "FormVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Attachment"  ADD CONSTRAINT "Attachment_formId_fkey" FOREIGN KEY ("formId") REFERENCES "Form"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
                          ADD CONSTRAINT "Attachment_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "Submission"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Delivery"    ADD CONSTRAINT "Delivery_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "Submission"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Unicité globale du slug et défaut de colonne (état M2).
CREATE UNIQUE INDEX "Form_slug_key" ON "Form"("slug");
ALTER TABLE "Form"        ALTER COLUMN "workspaceId" SET DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "FormVersion" ALTER COLUMN "workspaceId" SET DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "Submission"  ALTER COLUMN "workspaceId" SET DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "Attachment"  ALTER COLUMN "workspaceId" SET DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "Delivery"    ALTER COLUMN "workspaceId" SET DEFAULT '00000000-0000-4000-8000-000000000001';

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261203080000_multitenant_m3';

COMMIT;
