-- CreateTable
CREATE TABLE "StudioWebsite" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "draftConfig" JSONB NOT NULL,
    "publishedConfig" JSONB,
    "publishedAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 0,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudioWebsite_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StudioWebsite_tenantId_key" ON "StudioWebsite"("tenantId");

-- CreateIndex
CREATE INDEX "StudioWebsite_tenantId_idx" ON "StudioWebsite"("tenantId");

-- AddForeignKey
ALTER TABLE "StudioWebsite" ADD CONSTRAINT "StudioWebsite_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
