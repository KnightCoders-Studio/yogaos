-- Safe additive migration for YogaOS V2 Batch Foundation & Pricing Packages
ALTER TYPE "BatchStatus" ADD VALUE IF NOT EXISTS 'PUBLISHED';

CREATE TYPE "BatchCategory" AS ENUM ('YTTC', 'PRACTICING', 'THERAPY', 'OTHER');
CREATE TYPE "BatchPricingInterval" AS ENUM ('MONTHLY', 'THREE_MONTH', 'YEARLY', 'CUSTOM');
CREATE TYPE "BatchDiscountType" AS ENUM ('NONE', 'PERCENT', 'FIXED');

ALTER TABLE "ClassBatch"
  DROP CONSTRAINT "ClassBatch_classTypeId_fkey",
  DROP CONSTRAINT "ClassBatch_roomId_fkey",
  DROP CONSTRAINT "ClassBatch_instructorId_fkey",
  ALTER COLUMN "classTypeId" DROP NOT NULL,
  ALTER COLUMN "roomId" DROP NOT NULL,
  ALTER COLUMN "instructorId" DROP NOT NULL,
  ALTER COLUMN "capacity" DROP NOT NULL,
  ALTER COLUMN "daysOfWeek" SET DEFAULT ARRAY[]::INTEGER[],
  ALTER COLUMN "startTime" DROP NOT NULL,
  ALTER COLUMN "endTime" DROP NOT NULL,
  ADD COLUMN "category" "BatchCategory" NOT NULL DEFAULT 'PRACTICING',
  ADD COLUMN "customCategoryLabel" TEXT,
  ADD COLUMN "batchModelVersion" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "ClassBatch"
  ADD CONSTRAINT "ClassBatch_classTypeId_fkey" FOREIGN KEY ("classTypeId") REFERENCES "ClassType"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "ClassBatch_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "ClassBatch_instructorId_fkey" FOREIGN KEY ("instructorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "ClassBatch_tenantId_category_idx" ON "ClassBatch"("tenantId", "category");

ALTER TABLE "ClassSessionInstance"
  DROP CONSTRAINT "ClassSessionInstance_classTypeId_fkey",
  DROP CONSTRAINT "ClassSessionInstance_roomId_fkey",
  ALTER COLUMN "classTypeId" DROP NOT NULL,
  ALTER COLUMN "roomId" DROP NOT NULL;

ALTER TABLE "ClassSessionInstance"
  ADD CONSTRAINT "ClassSessionInstance_classTypeId_fkey" FOREIGN KEY ("classTypeId") REFERENCES "ClassType"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "ClassSessionInstance_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "BatchPricingPackage" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "batchId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "intervalType" "BatchPricingInterval" NOT NULL,
  "durationDays" INTEGER NOT NULL,
  "price" DECIMAL(10,2) NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "discountType" "BatchDiscountType" NOT NULL DEFAULT 'NONE',
  "discountValue" DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  "effectivePrice" DECIMAL(10,2) NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "BatchPricingPackage_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "BatchPricingPackage_tenantId_batchId_isActive_idx" ON "BatchPricingPackage"("tenantId", "batchId", "isActive");
CREATE INDEX "BatchPricingPackage_batchId_sortOrder_idx" ON "BatchPricingPackage"("batchId", "sortOrder");

ALTER TABLE "BatchPricingPackage"
  ADD CONSTRAINT "BatchPricingPackage_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "BatchPricingPackage_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "ClassBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
