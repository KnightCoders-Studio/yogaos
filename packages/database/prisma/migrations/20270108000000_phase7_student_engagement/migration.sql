-- AlterTable
ALTER TABLE "Branch"
  ADD COLUMN "locationAttendanceEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "latitude" DOUBLE PRECISION,
  ADD COLUMN "longitude" DOUBLE PRECISION,
  ADD COLUMN "attendanceRadiusMeters" INTEGER NOT NULL DEFAULT 150,
  ADD COLUMN "maxAccuracyMeters" INTEGER NOT NULL DEFAULT 100;

-- CreateEnum
CREATE TYPE "ClassRecordingStatus" AS ENUM ('PROCESSING', 'READY', 'FAILED', 'DELETED');
CREATE TYPE "ClassRecordingVisibility" AS ENUM ('ENROLLED_STUDENTS', 'TEACHERS_ONLY', 'PRIVATE');
CREATE TYPE "LocationCheckInOutcome" AS ENUM (
  'VERIFIED_PRESENT',
  'OUTSIDE_RADIUS',
  'LOW_ACCURACY',
  'OUTSIDE_WINDOW',
  'DUPLICATE_IGNORED',
  'MANUAL_OVERRIDE_PRESENT',
  'MANUAL_OVERRIDE_ABSENT',
  'NOT_ENABLED'
);

-- CreateTable
CREATE TABLE "ClassRecording" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "batchId" TEXT,
  "sessionInstanceId" TEXT NOT NULL,
  "instructorId" TEXT,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "durationSeconds" INTEGER,
  "mediaUrl" TEXT,
  "storageKey" TEXT,
  "egressId" TEXT,
  "status" "ClassRecordingStatus" NOT NULL DEFAULT 'PROCESSING',
  "visibility" "ClassRecordingVisibility" NOT NULL DEFAULT 'ENROLLED_STUDENTS',
  "consentAcknowledged" BOOLEAN NOT NULL DEFAULT false,
  "consentAcknowledgedAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3),
  "failureReason" TEXT,
  "createdByUserId" TEXT,
  "deletedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ClassRecording_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StudentPracticeLog" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "practiceDate" TEXT NOT NULL,
  "durationMinutes" INTEGER NOT NULL,
  "practiceType" TEXT NOT NULL DEFAULT 'SELF_PRACTICE',
  "title" TEXT NOT NULL,
  "notes" TEXT,
  "sequenceId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "StudentPracticeLog_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LocationCheckInLog" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "sessionInstanceId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "distanceMeters" DOUBLE PRECISION,
  "accuracyMeters" DOUBLE PRECISION,
  "outcome" "LocationCheckInOutcome" NOT NULL,
  "isException" BOOLEAN NOT NULL DEFAULT false,
  "reviewNote" TEXT,
  "reviewedByUserId" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LocationCheckInLog_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StudentRewardAward" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "badgeCode" TEXT NOT NULL,
  "badgeTitle" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "metricValue" INTEGER NOT NULL DEFAULT 0,
  "awardedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StudentRewardAward_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ClassRecording_tenantId_sessionInstanceId_idx" ON "ClassRecording"("tenantId", "sessionInstanceId");
CREATE INDEX "ClassRecording_tenantId_batchId_status_idx" ON "ClassRecording"("tenantId", "batchId", "status");
CREATE INDEX "ClassRecording_tenantId_status_idx" ON "ClassRecording"("tenantId", "status");
CREATE INDEX "StudentPracticeLog_tenantId_studentId_practiceDate_idx" ON "StudentPracticeLog"("tenantId", "studentId", "practiceDate");
CREATE INDEX "LocationCheckInLog_tenantId_sessionInstanceId_idx" ON "LocationCheckInLog"("tenantId", "sessionInstanceId");
CREATE INDEX "LocationCheckInLog_tenantId_isException_idx" ON "LocationCheckInLog"("tenantId", "isException");
CREATE INDEX "LocationCheckInLog_tenantId_studentId_idx" ON "LocationCheckInLog"("tenantId", "studentId");
CREATE UNIQUE INDEX "StudentRewardAward_tenantId_studentId_badgeCode_key" ON "StudentRewardAward"("tenantId", "studentId", "badgeCode");
CREATE INDEX "StudentRewardAward_tenantId_studentId_idx" ON "StudentRewardAward"("tenantId", "studentId");
