-- CreateEnum
CREATE TYPE "BatchEnrollmentStatus" AS ENUM ('ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SessionAttendanceStatus" AS ENUM ('PRESENT', 'ABSENT', 'LATE', 'EXCUSED');

-- CreateEnum
CREATE TYPE "SessionAttendanceSource" AS ENUM ('ROSTER', 'ADMIN_CORRECTION', 'LEGACY_MIGRATION');

-- CreateTable
CREATE TABLE "BatchEnrollment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "pricingPackageId" TEXT,
    "status" "BatchEnrollmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "enrolledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startDate" TIMESTAMP(3),
    "endDate" TIMESTAMP(3),
    "pausedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancellationReason" TEXT,
    "notes" TEXT,
    "createdByUserId" TEXT,
    "legacySourceType" TEXT,
    "legacySourceId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BatchEnrollment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SessionAttendance" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "sessionInstanceId" TEXT NOT NULL,
    "batchEnrollmentId" TEXT,
    "studentId" TEXT NOT NULL,
    "status" "SessionAttendanceStatus" NOT NULL,
    "source" "SessionAttendanceSource" NOT NULL DEFAULT 'ROSTER',
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recordedByUserId" TEXT,
    "notes" TEXT,
    "legacyAttendanceRecordId" TEXT,
    "legacyBookingId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SessionAttendance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BatchEnrollment_tenantId_batchId_status_idx" ON "BatchEnrollment"("tenantId", "batchId", "status");

-- CreateIndex
CREATE INDEX "BatchEnrollment_tenantId_studentId_status_idx" ON "BatchEnrollment"("tenantId", "studentId", "status");

-- CreateIndex
CREATE INDEX "BatchEnrollment_tenantId_branchId_idx" ON "BatchEnrollment"("tenantId", "branchId");

-- CreateIndex
CREATE INDEX "BatchEnrollment_pricingPackageId_idx" ON "BatchEnrollment"("pricingPackageId");

-- CreateIndex
CREATE INDEX "BatchEnrollment_legacySourceType_legacySourceId_idx" ON "BatchEnrollment"("legacySourceType", "legacySourceId");

-- Partial unique index: prevent duplicate ACTIVE enrollment for the same student and Batch while preserving history
CREATE UNIQUE INDEX "BatchEnrollment_active_batch_student_key"
  ON "BatchEnrollment"("tenantId", "batchId", "studentId")
  WHERE "status" = 'ACTIVE';

-- CreateIndex
CREATE UNIQUE INDEX "SessionAttendance_legacyAttendanceRecordId_key" ON "SessionAttendance"("legacyAttendanceRecordId");

-- CreateIndex
CREATE INDEX "SessionAttendance_tenantId_sessionInstanceId_idx" ON "SessionAttendance"("tenantId", "sessionInstanceId");

-- CreateIndex
CREATE INDEX "SessionAttendance_tenantId_studentId_idx" ON "SessionAttendance"("tenantId", "studentId");

-- CreateIndex
CREATE INDEX "SessionAttendance_batchEnrollmentId_idx" ON "SessionAttendance"("batchEnrollmentId");

-- CreateIndex
CREATE UNIQUE INDEX "SessionAttendance_sessionInstanceId_studentId_key" ON "SessionAttendance"("sessionInstanceId", "studentId");

-- AddForeignKey
ALTER TABLE "BatchEnrollment" ADD CONSTRAINT "BatchEnrollment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BatchEnrollment" ADD CONSTRAINT "BatchEnrollment_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BatchEnrollment" ADD CONSTRAINT "BatchEnrollment_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "ClassBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BatchEnrollment" ADD CONSTRAINT "BatchEnrollment_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BatchEnrollment" ADD CONSTRAINT "BatchEnrollment_pricingPackageId_fkey" FOREIGN KEY ("pricingPackageId") REFERENCES "BatchPricingPackage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BatchEnrollment" ADD CONSTRAINT "BatchEnrollment_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionAttendance" ADD CONSTRAINT "SessionAttendance_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionAttendance" ADD CONSTRAINT "SessionAttendance_sessionInstanceId_fkey" FOREIGN KEY ("sessionInstanceId") REFERENCES "ClassSessionInstance"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionAttendance" ADD CONSTRAINT "SessionAttendance_batchEnrollmentId_fkey" FOREIGN KEY ("batchEnrollmentId") REFERENCES "BatchEnrollment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionAttendance" ADD CONSTRAINT "SessionAttendance_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionAttendance" ADD CONSTRAINT "SessionAttendance_recordedByUserId_fkey" FOREIGN KEY ("recordedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
