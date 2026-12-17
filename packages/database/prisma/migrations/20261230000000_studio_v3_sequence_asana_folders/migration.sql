-- Additive Studio V3 folder/project organization for sequences and reusable Asanas.
CREATE TYPE "StudioFolderKind" AS ENUM ('SEQUENCE', 'ASANA');

CREATE TABLE "StudioFolder" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "kind" "StudioFolderKind" NOT NULL,
  "parentId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "StudioFolder_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Sequence" ADD COLUMN "folderId" TEXT;
ALTER TABLE "PracticeActivity" ADD COLUMN "folderId" TEXT;

CREATE INDEX "StudioFolder_tenantId_kind_parentId_idx" ON "StudioFolder"("tenantId", "kind", "parentId");
CREATE INDEX "Sequence_tenantId_folderId_idx" ON "Sequence"("tenantId", "folderId");
CREATE INDEX "PracticeActivity_tenantId_folderId_idx" ON "PracticeActivity"("tenantId", "folderId");

ALTER TABLE "StudioFolder" ADD CONSTRAINT "StudioFolder_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StudioFolder" ADD CONSTRAINT "StudioFolder_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "StudioFolder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Sequence" ADD CONSTRAINT "Sequence_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "StudioFolder"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PracticeActivity" ADD CONSTRAINT "PracticeActivity_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "StudioFolder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Keep pre-existing sequences reachable through the folder-first library.
INSERT INTO "StudioFolder" ("id", "tenantId", "name", "kind", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, "tenantId", 'Imported Sequences', 'SEQUENCE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Sequence"
WHERE "folderId" IS NULL AND "deletedAt" IS NULL
GROUP BY "tenantId";

UPDATE "Sequence" AS sequence
SET "folderId" = folder."id"
FROM "StudioFolder" AS folder
WHERE sequence."tenantId" = folder."tenantId"
  AND folder."kind" = 'SEQUENCE'
  AND folder."name" = 'Imported Sequences'
  AND sequence."folderId" IS NULL;
