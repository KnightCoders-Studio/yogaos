-- What a library file is for, so product and website photos stay out of the syllabus and sequences.
CREATE TYPE "MediaPurpose" AS ENUM ('TEACHING', 'PRODUCT', 'WEBSITE');
ALTER TABLE "MediaAsset" ADD COLUMN "purpose" "MediaPurpose" NOT NULL DEFAULT 'TEACHING';
CREATE INDEX "MediaAsset_tenantId_purpose_isArchived_idx" ON "MediaAsset"("tenantId", "purpose", "isArchived");

-- Existing photos: by where they are shown now, unless a lesson or an asana already uses them.
UPDATE "MediaAsset" m SET "purpose" = 'WEBSITE'
WHERE m."mediaType" = 'IMAGE'
  AND EXISTS (SELECT 1 FROM "StudioWebsite" w WHERE w."tenantId" = m."tenantId" AND (strpos(w."draftConfig"::text, m."url") > 0 OR strpos(w."publishedConfig"::text, m."url") > 0))
  AND NOT EXISTS (SELECT 1 FROM "CourseLesson" l WHERE l."mediaAssetId" = m."id")
  AND NOT EXISTS (SELECT 1 FROM "AsanaMedia" a WHERE a."mediaAssetId" = m."id");
UPDATE "MediaAsset" m SET "purpose" = 'PRODUCT'
WHERE m."mediaType" = 'IMAGE'
  AND EXISTS (SELECT 1 FROM "InstituteProduct" p WHERE p."tenantId" = m."tenantId" AND p."imageUrl" = m."url")
  AND NOT EXISTS (SELECT 1 FROM "CourseLesson" l WHERE l."mediaAssetId" = m."id")
  AND NOT EXISTS (SELECT 1 FROM "AsanaMedia" a WHERE a."mediaAssetId" = m."id");
