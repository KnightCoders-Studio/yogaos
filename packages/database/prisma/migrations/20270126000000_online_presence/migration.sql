-- How long each person was connected to the video room of an online class, added up over every join.
CREATE TABLE "OnlinePresence" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "sessionInstanceId" TEXT NOT NULL,
  "identity" TEXT NOT NULL,
  "joinedAt" TIMESTAMP(3) NOT NULL,
  "lastSeenAt" TIMESTAMP(3) NOT NULL,
  "activeMs" INTEGER NOT NULL DEFAULT 0,
  "joins" INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT "OnlinePresence_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OnlinePresence_sessionInstanceId_identity_key" ON "OnlinePresence"("sessionInstanceId", "identity");
CREATE INDEX "OnlinePresence_lastSeenAt_idx" ON "OnlinePresence"("lastSeenAt");
ALTER TABLE "OnlinePresence" ADD CONSTRAINT "OnlinePresence_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OnlinePresence" ADD CONSTRAINT "OnlinePresence_sessionInstanceId_fkey" FOREIGN KEY ("sessionInstanceId") REFERENCES "ClassSessionInstance"("id") ON DELETE CASCADE ON UPDATE CASCADE;
