-- When an attendance camera was running, so that students are marked absent only for classes it covered.
CREATE TABLE "CameraRun" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "teacherId" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CameraRun_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CameraRun_tenantId_branchId_lastSeenAt_idx" ON "CameraRun"("tenantId", "branchId", "lastSeenAt");

ALTER TABLE "CameraRun" ADD CONSTRAINT "CameraRun_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
