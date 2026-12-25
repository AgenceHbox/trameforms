-- Brouillons répondants (« Reprendre plus tard », V2.2) : sauvegarde temporaire de la saisie d'un
-- visiteur, adressée par un jeton aléatoire signé à TTL court. Seule l'empreinte SHA-256 du jeton est
-- stockée. Table additive : aucune donnée existante ne change. Les droits applicatifs viennent des
-- privilèges par défaut de 20261203100000_post_m3_grants ; la RLS par espace est posée ici comme pour
-- les autres tables à tenant (M3). Purge des lignes expirées dans le cron POST /api/outbox/run.
CREATE TABLE "FormDraft" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FormDraft_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FormDraft_tokenHash_key" ON "FormDraft"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "FormDraft_workspaceId_id_key" ON "FormDraft"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "FormDraft_workspaceId_expiresAt_idx" ON "FormDraft"("workspaceId", "expiresAt");

-- AddForeignKey
ALTER TABLE "FormDraft" ADD CONSTRAINT "FormDraft_workspaceId_formId_fkey" FOREIGN KEY ("workspaceId", "formId") REFERENCES "Form"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS par espace (même politique que les autres tables à tenant, M3).
ALTER TABLE "FormDraft" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "FormDraft_tenant_isolation" ON "FormDraft" USING ("workspaceId" = current_setting('app.workspace_id', true)) WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true));
ALTER TABLE "FormDraft" FORCE ROW LEVEL SECURITY;
