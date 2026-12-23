-- AlterTable
ALTER TABLE "InstituteProduct" ADD COLUMN     "description" TEXT,
ADD COLUMN     "imageUrl" TEXT,
ADD COLUMN     "keepForStudio" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "usage" TEXT NOT NULL DEFAULT 'SALE';

-- AlterTable
ALTER TABLE "InstituteStoreOrder" ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "customerName" TEXT,
ADD COLUMN     "handedOverAt" TIMESTAMP(3),
ADD COLUMN     "onlineTestPaid" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "paidAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "paymentChoice" TEXT,
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'COUNTER',
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'HANDED_OVER',
ALTER COLUMN "paymentMode" DROP NOT NULL;

-- CreateTable
CREATE TABLE "InstituteKitIssue" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "productId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "note" TEXT,
    "issuedByUserId" TEXT,
    "returnedAt" TIMESTAMP(3),

    CONSTRAINT "InstituteKitIssue_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InstituteKitIssue_tenantId_createdAt_idx" ON "InstituteKitIssue"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "InstituteKitIssue_tenantId_studentId_idx" ON "InstituteKitIssue"("tenantId", "studentId");

-- CreateIndex
CREATE INDEX "InstituteStoreOrder_tenantId_status_idx" ON "InstituteStoreOrder"("tenantId", "status");

-- AddForeignKey
ALTER TABLE "InstituteKitIssue" ADD CONSTRAINT "InstituteKitIssue_tenantId_productId_fkey" FOREIGN KEY ("tenantId", "productId") REFERENCES "InstituteProduct"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstituteKitIssue" ADD CONSTRAINT "InstituteKitIssue_tenantId_studentId_fkey" FOREIGN KEY ("tenantId", "studentId") REFERENCES "Student"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstituteKitIssue" ADD CONSTRAINT "InstituteKitIssue_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Sales recorded before this change were paid and handed over when they were created.
UPDATE "InstituteStoreOrder" SET "paidAt" = "createdAt", "handedOverAt" = "createdAt";
