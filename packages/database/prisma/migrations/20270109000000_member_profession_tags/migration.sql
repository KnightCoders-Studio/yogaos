-- AlterTable
ALTER TABLE "OrganizationMember" ADD COLUMN "professionTags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
