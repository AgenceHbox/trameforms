ALTER TABLE "Form"
  ADD COLUMN "crmMapping" JSONB,
  ADD COLUMN "crmMappingRevision" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "Delivery"
  ADD COLUMN "crmMapping" JSONB,
  ADD COLUMN "crmMappingRevision" INTEGER;
