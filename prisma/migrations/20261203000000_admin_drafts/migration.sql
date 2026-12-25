-- Administration : rattachement futur à un espace et cycle brouillon/publication.

-- AlterTable : espace propriétaire du formulaire. Aucune relation ni contrainte pour l'instant
-- (l'espace n'existe pas encore) ; NULL = instance mono-client, comme aujourd'hui.
ALTER TABLE "Form" ADD COLUMN "workspaceId" TEXT;

-- Au plus UN brouillon (version non publiée) par formulaire. L'unicité partielle n'est pas
-- exprimable dans le schéma Prisma : elle vit ici et dans la logique de src/lib/drafts.ts.
CREATE UNIQUE INDEX "FormVersion_single_draft" ON "FormVersion"("formId") WHERE "publishedAt" IS NULL;
