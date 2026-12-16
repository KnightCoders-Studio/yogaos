CREATE TYPE "PracticeActivityCategory" AS ENUM ('ASANA','WARM_UP','DYNAMIC_MOVEMENT','PRANAYAMA','MEDITATION','RELAXATION','CUSTOM');
CREATE TABLE "PracticeActivity" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "createdById" TEXT,
  "asanaId" TEXT,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "category" "PracticeActivityCategory" NOT NULL DEFAULT 'CUSTOM',
  "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "durationMs" INTEGER NOT NULL DEFAULT 0,
  "timeline" JSONB NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "isArchived" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PracticeActivity_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PracticeActivity_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "PracticeActivity_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "PracticeActivity_asanaId_fkey" FOREIGN KEY ("asanaId") REFERENCES "Asana"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "PracticeActivity_tenantId_category_isArchived_idx" ON "PracticeActivity"("tenantId","category","isArchived");
CREATE INDEX "PracticeActivity_tenantId_updatedAt_idx" ON "PracticeActivity"("tenantId","updatedAt");
