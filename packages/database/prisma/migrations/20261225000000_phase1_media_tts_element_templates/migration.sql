-- CreateEnum
CREATE TYPE "MediaSourceKind" AS ENUM ('UPLOAD', 'EXTERNAL_URL', 'TTS_GENERATED');

-- CreateEnum
CREATE TYPE "ElementType" AS ENUM ('VOICEOVER', 'TIMER', 'REPETITION_LOOP', 'SUPPORTING_AUDIO');

-- AlterTable
ALTER TABLE "MediaAsset" ADD COLUMN     "sourceKind" "MediaSourceKind" NOT NULL DEFAULT 'UPLOAD',
ADD COLUMN     "ttsConfig" JSONB;

-- CreateTable
CREATE TABLE "ElementTemplate" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "createdByUserId" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "elementType" "ElementType" NOT NULL,
    "config" JSONB NOT NULL,
    "defaultDurationMs" INTEGER NOT NULL,
    "mediaAssetId" TEXT,
    "phaseAAudioMediaId" TEXT,
    "phaseBAudioMediaId" TEXT,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "ElementTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ElementTemplate_tenantId_elementType_isArchived_idx" ON "ElementTemplate"("tenantId", "elementType", "isArchived");

-- CreateIndex
CREATE INDEX "ElementTemplate_tenantId_createdAt_idx" ON "ElementTemplate"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "MediaAsset_tenantId_sourceKind_isArchived_idx" ON "MediaAsset"("tenantId", "sourceKind", "isArchived");

-- AddForeignKey
ALTER TABLE "ElementTemplate" ADD CONSTRAINT "ElementTemplate_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ElementTemplate" ADD CONSTRAINT "ElementTemplate_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ElementTemplate" ADD CONSTRAINT "ElementTemplate_mediaAssetId_fkey" FOREIGN KEY ("mediaAssetId") REFERENCES "MediaAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ElementTemplate" ADD CONSTRAINT "ElementTemplate_phaseAAudioMediaId_fkey" FOREIGN KEY ("phaseAAudioMediaId") REFERENCES "MediaAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ElementTemplate" ADD CONSTRAINT "ElementTemplate_phaseBAudioMediaId_fkey" FOREIGN KEY ("phaseBAudioMediaId") REFERENCES "MediaAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;
