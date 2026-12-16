CREATE TABLE "ConductorV2Session" (
 "id" TEXT NOT NULL,"tenantId" TEXT NOT NULL,"sequenceVersionId" TEXT NOT NULL,"instructorId" TEXT NOT NULL,
 "status" TEXT NOT NULL DEFAULT 'READY',"positionMs" INTEGER NOT NULL DEFAULT 0,"accumulatedMs" INTEGER NOT NULL DEFAULT 0,
 "resumedAt" TIMESTAMP(3),"timelineSnapshot" JSONB NOT NULL,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMP(3) NOT NULL,CONSTRAINT "ConductorV2Session_pkey" PRIMARY KEY("id"),
 CONSTRAINT "ConductorV2Session_tenantId_fkey" FOREIGN KEY("tenantId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "ConductorV2Session_sequenceVersionId_fkey" FOREIGN KEY("sequenceVersionId") REFERENCES "SequenceVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "ConductorV2Session_instructorId_fkey" FOREIGN KEY("instructorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE TABLE "ConductorV2Event"("id" TEXT NOT NULL,"tenantId" TEXT NOT NULL,"sessionId" TEXT NOT NULL,"action" TEXT NOT NULL,"positionMs" INTEGER NOT NULL,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,CONSTRAINT "ConductorV2Event_pkey" PRIMARY KEY("id"),CONSTRAINT "ConductorV2Event_tenantId_fkey" FOREIGN KEY("tenantId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,CONSTRAINT "ConductorV2Event_sessionId_fkey" FOREIGN KEY("sessionId") REFERENCES "ConductorV2Session"("id") ON DELETE CASCADE ON UPDATE CASCADE);
CREATE INDEX "ConductorV2Session_tenantId_status_idx" ON "ConductorV2Session"("tenantId","status");
CREATE INDEX "ConductorV2Session_sequenceVersionId_idx" ON "ConductorV2Session"("sequenceVersionId");
CREATE INDEX "ConductorV2Event_sessionId_createdAt_idx" ON "ConductorV2Event"("sessionId","createdAt");
