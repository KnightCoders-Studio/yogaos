ALTER TABLE "ClassSessionInstance" ADD COLUMN "recurrenceDate" TIMESTAMP(3);

CREATE UNIQUE INDEX "ClassSessionInstance_batchId_recurrenceDate_key"
  ON "ClassSessionInstance"("batchId", "recurrenceDate");
