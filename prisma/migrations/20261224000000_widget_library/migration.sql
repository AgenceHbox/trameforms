-- Bibliothèque de widgets (ADR 0003) : un widget par espace et ses versions. Tables additives, aucune
-- donnée existante ne change. Les droits applicatifs viennent des privilèges par défaut de
-- 20261203100000_post_m3_grants ; la RLS par espace est posée ici comme pour les autres tables à
-- tenant (M3).
CREATE TYPE "WidgetOrigin" AS ENUM ('CREATED', 'IMPORTED');
CREATE TYPE "WidgetStatus" AS ENUM ('DRAFT', 'ACTIVE', 'DISABLED');

CREATE TABLE "Widget" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "category" TEXT NOT NULL,
    "icon" TEXT NOT NULL,
    "origin" "WidgetOrigin" NOT NULL DEFAULT 'CREATED',
    "author" TEXT NOT NULL,
    "status" "WidgetStatus" NOT NULL DEFAULT 'DRAFT',
    "activeVersion" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Widget_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "WidgetVersion" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "widgetId" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "manifest" JSONB NOT NULL,
    "source" JSONB NOT NULL,
    "checksum" TEXT NOT NULL,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WidgetVersion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Widget_workspaceId_id_key" ON "Widget"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Widget_workspaceId_key_key" ON "Widget"("workspaceId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "WidgetVersion_workspaceId_id_key" ON "WidgetVersion"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "WidgetVersion_widgetId_version_key" ON "WidgetVersion"("widgetId", "version");

-- Au plus un brouillon par widget (index partiel, non exprimable dans le schéma Prisma).
CREATE UNIQUE INDEX "WidgetVersion_single_draft" ON "WidgetVersion"("widgetId") WHERE "publishedAt" IS NULL;

-- AddForeignKey
ALTER TABLE "Widget" ADD CONSTRAINT "Widget_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WidgetVersion" ADD CONSTRAINT "WidgetVersion_workspaceId_widgetId_fkey" FOREIGN KEY ("workspaceId", "widgetId") REFERENCES "Widget"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Une version publiée est immuable, quel que soit le code qui écrit. Sa suppression reste possible :
-- avec le widget (si aucun formulaire publié ne l'épingle) ou à la purge de l'espace.
CREATE FUNCTION "widget_version_immutable"() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD."publishedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'WidgetVersion % : une version publiée est immuable', OLD."id";
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "WidgetVersion_immutable" BEFORE UPDATE ON "WidgetVersion"
  FOR EACH ROW EXECUTE FUNCTION "widget_version_immutable"();

-- RLS par espace (même politique que les autres tables à tenant, M3).
ALTER TABLE "Widget" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Widget_tenant_isolation" ON "Widget" USING ("workspaceId" = current_setting('app.workspace_id', true)) WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true));
ALTER TABLE "Widget" FORCE ROW LEVEL SECURITY;
ALTER TABLE "WidgetVersion" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "WidgetVersion_tenant_isolation" ON "WidgetVersion" USING ("workspaceId" = current_setting('app.workspace_id', true)) WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true));
ALTER TABLE "WidgetVersion" FORCE ROW LEVEL SECURITY;
