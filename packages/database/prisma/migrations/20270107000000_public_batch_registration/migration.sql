-- AlterTable
ALTER TABLE "ClassBatch" ADD COLUMN "requiresApproval" BOOLEAN NOT NULL DEFAULT false;

-- CreateEnum
CREATE TYPE "PublicRegistrationStatus" AS ENUM ('PENDING_PAYMENT', 'PENDING_APPROVAL', 'APPROVED_ENROLLED', 'REJECTED', 'CANCELLED', 'PAYMENT_FAILED');

-- CreateTable
CREATE TABLE "PublicBatchRegistration" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "pricingPackageId" TEXT,
    "paymentTransactionId" TEXT,
    "batchEnrollmentId" TEXT,
    "registrationReference" TEXT NOT NULL,
    "registrationStatus" "PublicRegistrationStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "paymentRequired" BOOLEAN NOT NULL DEFAULT true,
    "requiresApproval" BOOLEAN NOT NULL DEFAULT false,
    "expectedAmount" DECIMAL(10,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "idempotencyKey" TEXT NOT NULL,
    "notes" TEXT,
    "ownerReviewNote" TEXT,
    "reviewedByUserId" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "enrolledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PublicBatchRegistration_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PublicBatchRegistration_paymentTransactionId_key" ON "PublicBatchRegistration"("paymentTransactionId");

-- CreateIndex
CREATE UNIQUE INDEX "PublicBatchRegistration_batchEnrollmentId_key" ON "PublicBatchRegistration"("batchEnrollmentId");

-- CreateIndex
CREATE UNIQUE INDEX "PublicBatchRegistration_registrationReference_key" ON "PublicBatchRegistration"("registrationReference");

-- CreateIndex
CREATE UNIQUE INDEX "PublicBatchRegistration_tenantId_idempotencyKey_key" ON "PublicBatchRegistration"("tenantId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "PublicBatchRegistration_tenantId_registrationStatus_idx" ON "PublicBatchRegistration"("tenantId", "registrationStatus");

-- CreateIndex
CREATE INDEX "PublicBatchRegistration_tenantId_batchId_idx" ON "PublicBatchRegistration"("tenantId", "batchId");

-- CreateIndex
CREATE INDEX "PublicBatchRegistration_tenantId_studentId_idx" ON "PublicBatchRegistration"("tenantId", "studentId");
