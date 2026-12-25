-- Monthly leaderboard of a batch: a discount on the next fee for places 1, 2 and 3, and the prizes students won.
ALTER TABLE "ClassBatch" ADD COLUMN "leaderboardPercents" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];
ALTER TABLE "ClassBatch" ADD COLUMN "leaderboardClosedMonth" TEXT;

CREATE TABLE "LeaderboardPrize" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "batchEnrollmentId" TEXT NOT NULL,
  "month" TEXT NOT NULL,
  "rank" INTEGER NOT NULL,
  "percent" INTEGER NOT NULL,
  "minutes" INTEGER NOT NULL,
  "usedAt" TIMESTAMP(3),
  "paymentId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LeaderboardPrize_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LeaderboardPrize_batchEnrollmentId_month_key" ON "LeaderboardPrize"("batchEnrollmentId", "month");
CREATE INDEX "LeaderboardPrize_tenantId_createdAt_idx" ON "LeaderboardPrize"("tenantId", "createdAt");
ALTER TABLE "LeaderboardPrize" ADD CONSTRAINT "LeaderboardPrize_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LeaderboardPrize" ADD CONSTRAINT "LeaderboardPrize_batchEnrollmentId_fkey" FOREIGN KEY ("batchEnrollmentId") REFERENCES "BatchEnrollment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
