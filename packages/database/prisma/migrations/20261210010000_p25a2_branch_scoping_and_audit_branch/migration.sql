-- P25a-2: Branch Scoping Infrastructure, OrganizationMemberBranch, Invitation Branch Access & AuditLog.branchId

ALTER TABLE "OrganizationMember"
  ADD COLUMN IF NOT EXISTS "allBranches" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS "OrganizationMemberBranch" (
  "id" TEXT NOT NULL,
  "memberId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "OrganizationMemberBranch_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "OrganizationMemberBranch_memberId_branchId_key"
  ON "OrganizationMemberBranch"("memberId", "branchId");
CREATE INDEX IF NOT EXISTS "OrganizationMemberBranch_branchId_idx"
  ON "OrganizationMemberBranch"("branchId");

ALTER TABLE "OrganizationMemberBranch"
  ADD CONSTRAINT "OrganizationMemberBranch_memberId_fkey"
  FOREIGN KEY ("memberId") REFERENCES "OrganizationMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "OrganizationMemberBranch"
  ADD CONSTRAINT "OrganizationMemberBranch_branchId_fkey"
  FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Invitation"
  ADD COLUMN IF NOT EXISTS "allBranches" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "allowedBranchIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "AuditLog"
  ADD COLUMN IF NOT EXISTS "branchId" TEXT;

CREATE INDEX IF NOT EXISTS "AuditLog_tenantId_branchId_createdAt_idx"
  ON "AuditLog"("tenantId", "branchId", "createdAt");

ALTER TABLE "AuditLog"
  ADD CONSTRAINT "AuditLog_branchId_fkey"
  FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Legacy OrganizationMember.branchScope (Json?) backfill:
-- Only valid, active (non-deleted) Branch IDs belonging to the SAME tenantId are migrated.
-- Rows with NULL, '[]', non-array JSON, OWNER role, or only invalid/cross-tenant IDs keep allBranches = true.
WITH valid_scope AS (
  SELECT DISTINCT
    m."id" AS "memberId",
    b."id" AS "branchId"
  FROM "OrganizationMember" m
  CROSS JOIN LATERAL jsonb_array_elements_text(
    CASE
      WHEN m."branchScope" IS NOT NULL
        AND jsonb_typeof(m."branchScope"::jsonb) = 'array'
        AND jsonb_array_length(m."branchScope"::jsonb) > 0
      THEN m."branchScope"::jsonb
      ELSE '[]'::jsonb
    END
  ) AS elem(val)
  INNER JOIN "Branch" b
    ON b."id" = elem.val
    AND b."tenantId" = m."tenantId"
    AND b."deletedAt" IS NULL
  WHERE m."role" <> 'OWNER'
),
inserted AS (
  INSERT INTO "OrganizationMemberBranch" ("id", "memberId", "branchId", "createdAt")
  SELECT
    gen_random_uuid()::text,
    vs."memberId",
    vs."branchId",
    CURRENT_TIMESTAMP
  FROM valid_scope vs
  ON CONFLICT ("memberId", "branchId") DO NOTHING
  RETURNING "memberId"
)
UPDATE "OrganizationMember" m
SET "allBranches" = false
WHERE EXISTS (
  SELECT 1 FROM "OrganizationMemberBranch" omb WHERE omb."memberId" = m."id"
);
