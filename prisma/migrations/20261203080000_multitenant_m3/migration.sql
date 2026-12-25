-- M3 — multi-espace (ADR 0001 §10.1) : phase de contraction. Retire le défaut de colonne
-- `workspaceId` (en saas, une écriture sans espace doit échouer, pas tomber dans default), supprime
-- l'unicité globale de Form.slug et les clés étrangères simples devenues redondantes (remplacées par
-- les clés composites de M2), ajoute le CHECK `Form_webhookUrl_default_only` (un espace saas ne peut
-- pas avoir d'URL libre signée avec le secret partagé) et met en place la RLS PostgreSQL avec un rôle
-- applicatif non propriétaire.
--
-- L'image antérieure (sans multi-tenant) ne doit plus être déployée après M3 : son schéma ignore
-- `workspaceId` et la RLS la priverait de toute ligne (elle ne pose pas `app.workspace_id`). Le
-- retour arrière passe par down.sql (précédé de la garde) et, le cas échéant, `rollback-check.ts`.

-- Retrait du défaut de colonne : le remplissage a été rejoué et rendu NOT NULL en M2 ; l'écriture
-- par l'image antérieure n'est plus prise en charge.
ALTER TABLE "Form"        ALTER COLUMN "workspaceId" DROP DEFAULT;
ALTER TABLE "FormVersion" ALTER COLUMN "workspaceId" DROP DEFAULT;
ALTER TABLE "Submission"  ALTER COLUMN "workspaceId" DROP DEFAULT;
ALTER TABLE "Attachment"  ALTER COLUMN "workspaceId" DROP DEFAULT;
ALTER TABLE "Delivery"    ALTER COLUMN "workspaceId" DROP DEFAULT;

-- Le slug n'est plus unique globalement (deux espaces peuvent chacun avoir un formulaire « contact »).
DROP INDEX "Form_slug_key";

-- Clés étrangères simples redondantes : la clé composite (workspaceId, id) de M2 les remplace et
-- garantit en plus l'espace. Les contraintes `Submission_idempotencyKey_key`, `Submission_externalId_key`
-- et `Attachment_storageKey_key` restent globalement uniques (ADR 0001 §4).
ALTER TABLE "FormVersion" DROP CONSTRAINT "FormVersion_formId_fkey";
ALTER TABLE "Submission"  DROP CONSTRAINT "Submission_formId_fkey",
                          DROP CONSTRAINT "Submission_formVersionId_fkey";
ALTER TABLE "Attachment"  DROP CONSTRAINT "Attachment_formId_fkey",
                          DROP CONSTRAINT "Attachment_submissionId_fkey";
ALTER TABLE "Delivery"    DROP CONSTRAINT "Delivery_submissionId_fkey";

-- Index simples remplacés par leurs équivalents composites.
DROP INDEX "Submission_formId_createdAt_idx";
DROP INDEX "Delivery_status_nextAttemptAt_idx";
CREATE INDEX "Submission_workspaceId_formId_createdAt_idx" ON "Submission"("workspaceId", "formId", "createdAt");
CREATE INDEX "Delivery_workspaceId_status_nextAttemptAt_idx" ON "Delivery"("workspaceId", "status", "nextAttemptAt");
CREATE INDEX "Delivery_workspaceId_webhookEndpointId_idx"  ON "Delivery"("workspaceId", "webhookEndpointId");
CREATE INDEX "Form_workspaceId_webhookEndpointId_idx"       ON "Form"("workspaceId", "webhookEndpointId");

-- `Form.webhookUrl` (URL historique signée avec WEBHOOK_SIGNING_SECRET) n'est admise que sur l'espace
-- default ; un espace saas doit passer par un point de terminaison de l'espace (secret chiffré en base).
ALTER TABLE "Form" ADD CONSTRAINT "Form_webhookUrl_default_only"
  CHECK ("webhookUrl" IS NULL OR "workspaceId" = '00000000-0000-4000-8000-000000000001');

-- --- RLS PostgreSQL (ADR 0001 §6.1.3) -----------------------------------------------------------
-- Rôle applicatif non propriétaire : l'application s'y connecte (DATABASE_URL) ; il ne possède
-- aucune table et n'a pas BYPASSRLS, donc les politiques s'appliquent toujours. L'octroi de LOGIN et
-- du mot de passe est un pas de déploiement (ALTER ROLE "trameforms_app" LOGIN PASSWORD '…'), jamais
-- un secret committé. Les migrations s'exécutent avec un rôle distinct et privilégié (contourne RLS).
CREATE ROLE "trameforms_app";
GRANT USAGE ON SCHEMA public TO "trameforms_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "trameforms_app";
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO "trameforms_app";

-- Politique par table à tenant : la transaction applicative pose `app.workspace_id` (set_config) ; en
-- son absence, `current_setting(…, true)` vaut NULL et aucune ligne n'est visible (échec fermé).
-- FORCE ROW LEVEL SECURITY soumet aussi le propriétaire (non-superutilisateur) à la politique.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'Form','FormVersion','Submission','Attachment','Delivery',
    'ApiKey','WebhookEndpoint','UsageCounter','AuditLog','Invitation','WorkspaceDomain'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING ("workspaceId" = current_setting(''app.workspace_id'', true)) WITH CHECK ("workspaceId" = current_setting(''app.workspace_id'', true))',
      t || '_tenant_isolation', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;
