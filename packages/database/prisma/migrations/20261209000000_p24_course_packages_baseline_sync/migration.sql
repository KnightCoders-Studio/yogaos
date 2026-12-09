-- P24: Synchronize Monthly Course Packages, Batch Linking & Showcase Metadata with schema.prisma

-- AlterEnum
ALTER TYPE "PlanType" ADD VALUE IF NOT EXISTS 'COURSE_PACKAGE';

-- AlterTable: MembershipPlan
ALTER TABLE "MembershipPlan"
  ADD COLUMN IF NOT EXISTS "batchId" TEXT,
  ADD COLUMN IF NOT EXISTS "autoEnrollClasses" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "yogaStyle" TEXT,
  ADD COLUMN IF NOT EXISTS "imageUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "includedYogaTopics" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'MembershipPlan_batchId_fkey'
  ) THEN
    ALTER TABLE "MembershipPlan"
      ADD CONSTRAINT "MembershipPlan_batchId_fkey"
      FOREIGN KEY ("batchId") REFERENCES "ClassBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "MembershipPlan_tenantId_batchId_idx"
  ON "MembershipPlan"("tenantId", "batchId");

-- AlterTable: StudentMembership
ALTER TABLE "StudentMembership"
  ADD COLUMN IF NOT EXISTS "batchIdSnapshot" TEXT,
  ADD COLUMN IF NOT EXISTS "autoEnrollSnapshot" BOOLEAN NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'StudentMembership_batchIdSnapshot_fkey'
  ) THEN
    ALTER TABLE "StudentMembership"
      ADD CONSTRAINT "StudentMembership_batchIdSnapshot_fkey"
      FOREIGN KEY ("batchIdSnapshot") REFERENCES "ClassBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "StudentMembership_tenantId_batchIdSnapshot_status_idx"
  ON "StudentMembership"("tenantId", "batchIdSnapshot", "status");
