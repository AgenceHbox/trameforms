-- Retour arrière de M1 (facultatif) : rétablit exactement l'état avant l'expansion (tables et
-- colonnes ajoutées supprimées, enums retirés). Les lignes des modèles existants ne sont pas
-- modifiées : seule la colonne `workspaceId` (et les colonnes ajoutées) disparaît.
--
-- La ligne `_prisma_migrations` de M1 est retirée à la fin (ADR 0001 §10.1) : un `prisma migrate
-- deploy` ultérieur (image antérieure, ou re-application) doit repartir d'un état propre et rejouer
-- M1, jamais croire qu'elle est déjà appliquée alors que son schéma a été retiré. Le tout dans une
-- seule transaction (BEGIN/COMMIT) : un échec intermédiaire laisse la base intacte.

BEGIN;

ALTER TABLE "Membership" DROP CONSTRAINT "Membership_workspaceId_fkey";
ALTER TABLE "Membership" DROP CONSTRAINT "Membership_userId_fkey";
ALTER TABLE "WorkspaceDomain" DROP CONSTRAINT "WorkspaceDomain_workspaceId_fkey";
ALTER TABLE "ApiKey" DROP CONSTRAINT "ApiKey_workspaceId_fkey";
ALTER TABLE "WebhookEndpoint" DROP CONSTRAINT "WebhookEndpoint_workspaceId_fkey";
ALTER TABLE "Subscription" DROP CONSTRAINT "Subscription_workspaceId_fkey";
ALTER TABLE "UsageCounter" DROP CONSTRAINT "UsageCounter_workspaceId_fkey";
ALTER TABLE "AuditLog" DROP CONSTRAINT "AuditLog_workspaceId_fkey";

DROP TABLE "AltchaReplay";
DROP TABLE "AuditLog";
DROP TABLE "UsageCounter";
DROP TABLE "Subscription";
DROP TABLE "WebhookEndpoint";
DROP TABLE "ApiKey";
DROP TABLE "WorkspaceDomain";
DROP TABLE "Invitation";
DROP TABLE "Membership";
DROP TABLE "User";
DROP TABLE "Workspace";

ALTER TABLE "Delivery" DROP COLUMN "workspaceId", DROP COLUMN "webhookEndpointId";
ALTER TABLE "Attachment" DROP COLUMN "workspaceId", DROP COLUMN "storageLayout";
ALTER TABLE "Submission" DROP COLUMN "workspaceId", DROP COLUMN "privacyNoticeHash";
ALTER TABLE "FormVersion" DROP COLUMN "workspaceId";
-- Form.workspaceId préexistait (20261203000000_admin_drafts) : on ne retire que le défaut posé par
-- M1, jamais la colonne elle-même.
ALTER TABLE "Form" ALTER COLUMN "workspaceId" DROP DEFAULT;
ALTER TABLE "Form" DROP COLUMN "webhookEndpointId";

DROP TYPE "SubscriptionStatus";
DROP TYPE "BillingProvider";
DROP TYPE "MemberRole";
DROP TYPE "WorkspaceStatus";
DROP TYPE "StorageLayout";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261203060000_multitenant_m1';

COMMIT;
