ALTER TABLE "Sequence" ADD COLUMN "timelineDraft" JSONB;
ALTER TABLE "Sequence" ADD COLUMN "builderVersion" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "SequenceVersion" ADD COLUMN "timelineSnapshot" JSONB;
ALTER TABLE "SequenceVersion" ADD COLUMN "builderVersion" INTEGER NOT NULL DEFAULT 1;
