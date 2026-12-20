-- CreateTable
CREATE TABLE "BatchWeeklySlot" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "dayOfWeek" INTEGER NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "instructorId" TEXT,
    "inheritDefaultSequence" BOOLEAN NOT NULL DEFAULT true,
    "defaultSequenceVersionId" TEXT,
    "title" TEXT,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BatchWeeklySlot_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "ClassSessionInstance"
    ADD COLUMN "sourceWeeklySlotId" TEXT,
    ADD COLUMN "title" TEXT,
    ADD COLUMN "description" TEXT,
    ADD COLUMN "isManualOverride" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "overriddenFields" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN "isMakeup" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "originalSessionId" TEXT;

-- Drop legacy unique constraint preventing multiple classes per day on a Batch
DROP INDEX IF EXISTS "ClassSessionInstance_batchId_recurrenceDate_key";

-- Preserve idempotency for legacy V1 recurring batches without weekly slot linkage
CREATE UNIQUE INDEX "ClassSessionInstance_v1_batchId_recurrenceDate_key"
    ON "ClassSessionInstance"("batchId", "recurrenceDate")
    WHERE "sourceWeeklySlotId" IS NULL AND "isMakeup" = false AND "batchId" IS NOT NULL;

-- CreateIndex
CREATE INDEX "BatchWeeklySlot_tenantId_batchId_dayOfWeek_idx" ON "BatchWeeklySlot"("tenantId", "batchId", "dayOfWeek");
CREATE INDEX "BatchWeeklySlot_tenantId_instructorId_idx" ON "BatchWeeklySlot"("tenantId", "instructorId");
CREATE INDEX "BatchWeeklySlot_batchId_isActive_idx" ON "BatchWeeklySlot"("batchId", "isActive");

CREATE INDEX "ClassSessionInstance_sourceWeeklySlotId_idx" ON "ClassSessionInstance"("sourceWeeklySlotId");
CREATE INDEX "ClassSessionInstance_originalSessionId_idx" ON "ClassSessionInstance"("originalSessionId");
CREATE UNIQUE INDEX "ClassSessionInstance_sourceWeeklySlotId_recurrenceDate_key" ON "ClassSessionInstance"("sourceWeeklySlotId", "recurrenceDate");

-- AddForeignKey
ALTER TABLE "BatchWeeklySlot" ADD CONSTRAINT "BatchWeeklySlot_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BatchWeeklySlot" ADD CONSTRAINT "BatchWeeklySlot_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "ClassBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BatchWeeklySlot" ADD CONSTRAINT "BatchWeeklySlot_instructorId_fkey" FOREIGN KEY ("instructorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "BatchWeeklySlot" ADD CONSTRAINT "BatchWeeklySlot_defaultSequenceVersionId_fkey" FOREIGN KEY ("defaultSequenceVersionId") REFERENCES "SequenceVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ClassSessionInstance" ADD CONSTRAINT "ClassSessionInstance_sourceWeeklySlotId_fkey" FOREIGN KEY ("sourceWeeklySlotId") REFERENCES "BatchWeeklySlot"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ClassSessionInstance" ADD CONSTRAINT "ClassSessionInstance_originalSessionId_fkey" FOREIGN KEY ("originalSessionId") REFERENCES "ClassSessionInstance"("id") ON DELETE SET NULL ON UPDATE CASCADE;
