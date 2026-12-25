-- M2 — multi-espace (ADR 0001 §10.1) : contraintes de la phase d'expansion.
-- Renforce `workspaceId` en NOT NULL, rejoue le remplissage sous verrou (couvre toute écriture
-- explicite de NULL par l'image antérieure), pose les uniques composites (workspaceId, …) et les
-- clés étrangères composites (workspaceId, id) qui rendent impossible en base un rattachement entre
-- espaces, ainsi que la règle de destination unique du formulaire.
--
-- Non destructif et additif : les clés simples (Submission_formId_fkey…), l'unicité globale de
-- Form.slug et le défaut de colonne `workspaceId` restent en place (l'image antérieure continue
-- d'écrire). Leur retrait relève de M3.

-- Bloque toute écriture concurrente (lectures autorisées) sur les modèles existants jusqu'au COMMIT,
-- afin que le remplissage et le passage à NOT NULL se fassent sans ligne nulle (ADR 0001 §10.1).
LOCK TABLE "Form", "FormVersion", "Submission", "Attachment", "Delivery" IN SHARE ROW EXCLUSIVE MODE;

-- Rejeu du remplissage : couvre toute ligne nulle apparue depuis M1 (écriture explicite de NULL).
UPDATE "Form"        SET "workspaceId" = '00000000-0000-4000-8000-000000000001' WHERE "workspaceId" IS NULL;
UPDATE "FormVersion" SET "workspaceId" = '00000000-0000-4000-8000-000000000001' WHERE "workspaceId" IS NULL;
UPDATE "Submission"  SET "workspaceId" = '00000000-0000-4000-8000-000000000001' WHERE "workspaceId" IS NULL;
UPDATE "Attachment"  SET "workspaceId" = '00000000-0000-4000-8000-000000000001' WHERE "workspaceId" IS NULL;
UPDATE "Delivery"    SET "workspaceId" = '00000000-0000-4000-8000-000000000001' WHERE "workspaceId" IS NULL;

-- Contrôle préalable : un même legacyFormId ne peut exister deux fois dans un espace. À ce stade
-- seul l'espace default existe ; tout doublon annule la migration (message clair avant l'index).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "Form"
    WHERE "legacyFormId" IS NOT NULL
    GROUP BY "workspaceId", "legacyFormId"
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'M2 annulée : doublon de legacyFormId dans un même espace';
  END IF;
END $$;

-- Renforcement : plus aucune ligne sans espace. Le défaut de colonne (M1) reste posé.
ALTER TABLE "Form"        ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "FormVersion" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "Submission"  ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "Attachment"  ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "Delivery"    ALTER COLUMN "workspaceId" SET NOT NULL;

-- Uniques composites : le slug n'est plus unique globalement, mais par espace ; chaque `id` est
-- désigné par sa clé composite (cible des FK composites ci-dessous).
CREATE UNIQUE INDEX "Form_workspaceId_slug_key"         ON "Form"("workspaceId", "slug");
CREATE UNIQUE INDEX "Form_workspaceId_id_key"           ON "Form"("workspaceId", "id");
CREATE UNIQUE INDEX "Form_workspaceId_legacyFormId_key" ON "Form"("workspaceId", "legacyFormId");
CREATE UNIQUE INDEX "FormVersion_workspaceId_id_key"    ON "FormVersion"("workspaceId", "id");
CREATE UNIQUE INDEX "Submission_workspaceId_id_key"     ON "Submission"("workspaceId", "id");
CREATE UNIQUE INDEX "WebhookEndpoint_workspaceId_id_key" ON "WebhookEndpoint"("workspaceId", "id");

-- Clés étrangères composites : un enfant de l'espace B ne peut pointer vers un parent de l'espace A,
-- même si le code se trompe. `MATCH SIMPLE` (défaut) : une colonne nullable laisse la contrainte
-- inévaluée, ce qui est voulu (webhookEndpointId / submissionId nuls).
ALTER TABLE "FormVersion" ADD CONSTRAINT "FormVersion_workspaceId_formId_fkey"
  FOREIGN KEY ("workspaceId", "formId") REFERENCES "Form" ("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "Submission" ADD CONSTRAINT "Submission_workspaceId_formId_fkey"
  FOREIGN KEY ("workspaceId", "formId") REFERENCES "Form" ("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "Submission" ADD CONSTRAINT "Submission_workspaceId_formVersionId_fkey"
  FOREIGN KEY ("workspaceId", "formVersionId") REFERENCES "FormVersion" ("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_workspaceId_formId_fkey"
  FOREIGN KEY ("workspaceId", "formId") REFERENCES "Form" ("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_workspaceId_submissionId_fkey"
  FOREIGN KEY ("workspaceId", "submissionId") REFERENCES "Submission" ("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "Delivery" ADD CONSTRAINT "Delivery_workspaceId_submissionId_fkey"
  FOREIGN KEY ("workspaceId", "submissionId") REFERENCES "Submission" ("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "Delivery" ADD CONSTRAINT "Delivery_workspaceId_webhookEndpointId_fkey"
  FOREIGN KEY ("workspaceId", "webhookEndpointId") REFERENCES "WebhookEndpoint" ("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "Form" ADD CONSTRAINT "Form_workspaceId_webhookEndpointId_fkey"
  FOREIGN KEY ("workspaceId", "webhookEndpointId") REFERENCES "WebhookEndpoint" ("workspaceId", "id") ON DELETE RESTRICT;

-- Destination unique : au plus UNE de webhookEndpointId / webhookUrl (ADR 0001 §4).
ALTER TABLE "Form" ADD CONSTRAINT "Form_single_destination"
  CHECK ("webhookEndpointId" IS NULL OR "webhookUrl" IS NULL);

-- Les FK simples (Submission_formId_fkey…) et l'unicité globale Form_slug_key ne sont PAS supprimées ici.
