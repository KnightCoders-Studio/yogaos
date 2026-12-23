-- Code a student shows when collecting an order. Kept apart from the order so staff lists never contain it.
CREATE TABLE "InstituteOrderPickup" (
  "checkoutId" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "failedAttempts" INTEGER NOT NULL DEFAULT 0,
  "lockedUntil" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InstituteOrderPickup_pkey" PRIMARY KEY ("checkoutId")
);
CREATE INDEX "InstituteOrderPickup_tenantId_idx" ON "InstituteOrderPickup"("tenantId");
ALTER TABLE "InstituteOrderPickup" ADD CONSTRAINT "InstituteOrderPickup_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Orders already on their way get a code too
INSERT INTO "InstituteOrderPickup" ("checkoutId", "tenantId", "code")
SELECT o."checkoutId", o."tenantId", lpad((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 7))::bit(28)::int % 1000000)::text, 6, '0')
FROM (SELECT DISTINCT "checkoutId", "tenantId" FROM "InstituteStoreOrder" WHERE "source" = 'STUDENT' AND "status" IN ('PENDING', 'CONFIRMED')) o;

-- Refund asked for by a student and answered by the studio
CREATE TABLE "InstituteRefundRequest" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "checkoutId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "lineIds" TEXT[],
  "issue" TEXT NOT NULL,
  "photos" TEXT[],
  "amountMinor" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "refundMode" TEXT,
  "reference" TEXT,
  "staffNote" TEXT,
  "restocked" BOOLEAN,
  "decidedAt" TIMESTAMP(3),
  "decidedByUserId" TEXT,
  CONSTRAINT "InstituteRefundRequest_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "InstituteRefundRequest_tenantId_status_idx" ON "InstituteRefundRequest"("tenantId", "status");
CREATE INDEX "InstituteRefundRequest_tenantId_checkoutId_idx" ON "InstituteRefundRequest"("tenantId", "checkoutId");
ALTER TABLE "InstituteRefundRequest" ADD CONSTRAINT "InstituteRefundRequest_tenantId_studentId_fkey" FOREIGN KEY ("tenantId", "studentId") REFERENCES "Student"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InstituteRefundRequest" ADD CONSTRAINT "InstituteRefundRequest_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
