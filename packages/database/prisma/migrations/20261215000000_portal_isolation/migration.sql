ALTER TABLE "User" ADD COLUMN "canCreateStudio" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Session" ADD COLUMN "portal" TEXT NOT NULL DEFAULT 'LEGACY';
ALTER TABLE "Session" ADD CONSTRAINT "Session_portal_check" CHECK ("portal" IN ('LEGACY','ACADEMY','MANAGEMENT'));
UPDATE "User" SET "canCreateStudio" = true WHERE EXISTS (SELECT 1 FROM "OrganizationMember" m WHERE m."userId" = "User".id AND m.role = 'OWNER' AND m.status = 'ACTIVE');
