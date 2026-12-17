CREATE TYPE "MediaFolderCategory" AS ENUM ('VISUALS', 'VOICEOVERS', 'SUPPORTING_AUDIO', 'ELEMENTS');

CREATE TABLE "MediaFolder" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "parentId" TEXT,
  "category" "MediaFolderCategory" NOT NULL,
  "name" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MediaFolder_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "MediaAsset" ADD COLUMN "folderId" TEXT;
ALTER TABLE "ElementTemplate" ADD COLUMN "folderId" TEXT;
CREATE INDEX "MediaFolder_tenantId_category_parentId_idx" ON "MediaFolder"("tenantId","category","parentId");
CREATE UNIQUE INDEX "MediaFolder_sibling_name_key" ON "MediaFolder"("tenantId","category",COALESCE("parentId",''),lower("name"));
CREATE INDEX "MediaAsset_tenantId_folderId_idx" ON "MediaAsset"("tenantId","folderId");
CREATE INDEX "ElementTemplate_tenantId_folderId_idx" ON "ElementTemplate"("tenantId","folderId");
ALTER TABLE "MediaFolder" ADD CONSTRAINT "MediaFolder_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MediaFolder" ADD CONSTRAINT "MediaFolder_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "MediaFolder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "MediaFolder"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ElementTemplate" ADD CONSTRAINT "ElementTemplate_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "MediaFolder"("id") ON DELETE SET NULL ON UPDATE CASCADE;
