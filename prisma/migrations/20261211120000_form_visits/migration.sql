-- Visites du formulaire public (tableau de bord I6) : un « démarrage » par visiteur (clé opaque,
-- aucune donnée personnelle), la page la plus loin atteinte et l'envoi éventuel. Table additive :
-- aucune donnée existante ne change. Les droits applicatifs viennent des privilèges par défaut de
-- 20261203100000_post_m3_grants ; la RLS par espace est posée ici comme pour les autres tables à
-- tenant (M3).
CREATE TABLE "FormVisit" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "visitorKey" TEXT NOT NULL,
    "maxPage" INTEGER NOT NULL DEFAULT 0,
    "pageCount" INTEGER NOT NULL DEFAULT 1,
    "submitted" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FormVisit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FormVisit_workspaceId_formId_visitorKey_key" ON "FormVisit"("workspaceId", "formId", "visitorKey");

-- CreateIndex
CREATE INDEX "FormVisit_workspaceId_formId_createdAt_idx" ON "FormVisit"("workspaceId", "formId", "createdAt");

-- AddForeignKey
ALTER TABLE "FormVisit" ADD CONSTRAINT "FormVisit_workspaceId_formId_fkey" FOREIGN KEY ("workspaceId", "formId") REFERENCES "Form"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS par espace (même politique que les autres tables à tenant, M3).
ALTER TABLE "FormVisit" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "FormVisit_tenant_isolation" ON "FormVisit" USING ("workspaceId" = current_setting('app.workspace_id', true)) WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true));
ALTER TABLE "FormVisit" FORCE ROW LEVEL SECURITY;

ALTER TABLE "Delivery"
  ADD COLUMN "failedAttemptNumbers" INTEGER[] NOT NULL DEFAULT '{}',
  ADD COLUMN "failedAttemptsAt" TIMESTAMP(3)[] NOT NULL DEFAULT '{}',
  ADD COLUMN "replaysAt" TIMESTAMP(3)[] NOT NULL DEFAULT '{}';
