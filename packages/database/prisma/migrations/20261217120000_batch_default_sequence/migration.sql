ALTER TABLE "ClassBatch" ADD COLUMN "defaultSequenceVersionId" TEXT;
CREATE INDEX "ClassBatch_defaultSequenceVersionId_idx" ON "ClassBatch"("defaultSequenceVersionId");
ALTER TABLE "ClassBatch" ADD CONSTRAINT "ClassBatch_defaultSequenceVersionId_fkey" FOREIGN KEY ("defaultSequenceVersionId") REFERENCES "SequenceVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;
