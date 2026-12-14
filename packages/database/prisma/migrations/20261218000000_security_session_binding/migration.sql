ALTER TABLE "StudentPortalSession" ADD COLUMN "parentSessionId" TEXT;
ALTER TABLE "StudentPortalSession" ADD CONSTRAINT "StudentPortalSession_parentSessionId_fkey" FOREIGN KEY ("parentSessionId") REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "StudentPortalSession_parentSessionId_idx" ON "StudentPortalSession"("parentSessionId");
-- Old student tokens did not carry their origin session. Require fresh login.
UPDATE "StudentPortalSession" SET "revokedAt"=CURRENT_TIMESTAMP WHERE "revokedAt" IS NULL;
ALTER TABLE "AttendanceRecord" ADD COLUMN "heartbeatSeconds" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "AttendanceRecord" ADD CONSTRAINT "AttendanceRecord_heartbeatSeconds_check" CHECK ("heartbeatSeconds" >= 0);
