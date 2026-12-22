-- AlterTable
ALTER TABLE "PaymentTransaction" ADD COLUMN     "batchEnrollmentId" TEXT,
ADD COLUMN     "periodEnd" TIMESTAMP(3),
ADD COLUMN     "periodStart" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "PaymentTransaction_tenantId_batchEnrollmentId_idx" ON "PaymentTransaction"("tenantId", "batchEnrollmentId");

-- AddForeignKey
ALTER TABLE "PaymentTransaction" ADD CONSTRAINT "PaymentTransaction_batchEnrollmentId_fkey" FOREIGN KEY ("batchEnrollmentId") REFERENCES "BatchEnrollment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
