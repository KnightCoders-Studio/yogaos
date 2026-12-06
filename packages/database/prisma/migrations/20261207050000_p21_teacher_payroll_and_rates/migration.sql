-- CreateEnum
CREATE TYPE "InstructorPayModel" AS ENUM ('PER_SESSION', 'HOURLY', 'FIXED_MONTHLY');

-- CreateEnum
CREATE TYPE "PayrollStatus" AS ENUM ('DRAFT', 'APPROVED', 'PAID', 'CANCELLED');

-- AlterTable
ALTER TABLE "InstructorProfile"
ADD COLUMN "payModel" "InstructorPayModel" NOT NULL DEFAULT 'PER_SESSION',
ADD COLUMN "perSessionRate" DECIMAL(10,2),
ADD COLUMN "monthlySalary" DECIMAL(10,2),
ADD COLUMN "bankAccountHint" TEXT;

-- CreateTable
CREATE TABLE "TeacherPayout" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "instructorId" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "payModelSnapshot" "InstructorPayModel" NOT NULL,
    "rateSnapshot" DECIMAL(10,2) NOT NULL,
    "sessionsCount" INTEGER NOT NULL DEFAULT 0,
    "totalHours" DECIMAL(8,2) NOT NULL DEFAULT 0.00,
    "baseAmount" DECIMAL(10,2) NOT NULL,
    "bonusAmount" DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    "deductionAmount" DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    "netAmount" DECIMAL(10,2) NOT NULL,
    "status" "PayrollStatus" NOT NULL DEFAULT 'DRAFT',
    "paymentMode" "PaymentMode",
    "payoutReference" TEXT,
    "paidAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "paidByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TeacherPayout_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TeacherPayout_tenantId_periodStart_periodEnd_idx" ON "TeacherPayout"("tenantId", "periodStart", "periodEnd");

-- CreateIndex
CREATE INDEX "TeacherPayout_tenantId_instructorId_status_idx" ON "TeacherPayout"("tenantId", "instructorId", "status");

-- AddForeignKey
ALTER TABLE "TeacherPayout" ADD CONSTRAINT "TeacherPayout_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeacherPayout" ADD CONSTRAINT "TeacherPayout_instructorId_fkey" FOREIGN KEY ("instructorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
