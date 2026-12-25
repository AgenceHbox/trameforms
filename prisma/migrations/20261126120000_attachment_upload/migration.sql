-- Aucune pièce jointe n'a pu être enregistrée avant cette migration (pas de route d'upload) : la table est vide.
-- DropForeignKey
ALTER TABLE "Attachment" DROP CONSTRAINT "Attachment_submissionId_fkey";

-- AlterTable
ALTER TABLE "Attachment" ADD COLUMN     "formId" TEXT NOT NULL,
ALTER COLUMN "submissionId" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "Attachment_submissionId_idx" ON "Attachment"("submissionId");

-- CreateIndex
CREATE INDEX "Attachment_formId_createdAt_idx" ON "Attachment"("formId", "createdAt");

-- AddForeignKey
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_formId_fkey" FOREIGN KEY ("formId") REFERENCES "Form"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "Submission"("id") ON DELETE SET NULL ON UPDATE CASCADE;

