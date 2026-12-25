-- Suppression d'un espace (ADR 0001 §13) : une ligne par demande. Elle porte l'échéance des 30 jours
-- de grâce, permet de reprendre une purge interrompue, et reste après l'effacement comme preuve de
-- suppression (le journal de l'espace disparaît avec lui). D'où l'absence volontaire de clé étrangère
-- vers "Workspace". Table globale, hors RLS, comme "Workspace" et "Subscription" : elle doit rester
-- lisible quand l'espace n'existe plus. Table additive : aucune donnée existante ne change. Les droits
-- applicatifs viennent des privilèges par défaut de 20261203100000_post_m3_grants.
CREATE TABLE "WorkspaceDeletion" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "workspaceSlug" TEXT NOT NULL,
    "requestedById" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "purgeAfter" TIMESTAMP(3) NOT NULL,
    "cancelledAt" TIMESTAMP(3),
    "purgeStartedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "purgedSubmissions" INTEGER NOT NULL DEFAULT 0,
    "purgedAttachments" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "WorkspaceDeletion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WorkspaceDeletion_workspaceId_idx" ON "WorkspaceDeletion"("workspaceId");

-- CreateIndex
CREATE INDEX "WorkspaceDeletion_workspaceSlug_idx" ON "WorkspaceDeletion"("workspaceSlug");

-- Au plus une demande ouverte par espace (index partiel, non exprimable dans le schéma Prisma).
CREATE UNIQUE INDEX "WorkspaceDeletion_one_open_per_workspace" ON "WorkspaceDeletion"("workspaceId")
  WHERE "cancelledAt" IS NULL AND "completedAt" IS NULL;
