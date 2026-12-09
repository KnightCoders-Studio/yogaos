-- P25a-1: Expand staff roles (THERAPIST, ACCOUNTANT), add User.isSuperAdmin, and TenantRole custom roles

ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'THERAPIST';
ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'ACCOUNTANT';

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "isSuperAdmin" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "TenantRole" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "baseRole" "UserRole" NOT NULL DEFAULT 'RECEPTIONIST',
    "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TenantRole_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "TenantRole_tenantId_slug_key" ON "TenantRole"("tenantId", "slug");
CREATE INDEX IF NOT EXISTS "TenantRole_tenantId_idx" ON "TenantRole"("tenantId");
CREATE INDEX IF NOT EXISTS "TenantRole_tenantId_baseRole_idx" ON "TenantRole"("tenantId", "baseRole");

ALTER TABLE "TenantRole" ADD CONSTRAINT "TenantRole_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "OrganizationMember" ADD COLUMN IF NOT EXISTS "customRoleId" TEXT;
CREATE INDEX IF NOT EXISTS "OrganizationMember_tenantId_customRoleId_idx" ON "OrganizationMember"("tenantId", "customRoleId");
CREATE INDEX IF NOT EXISTS "OrganizationMember_customRoleId_idx" ON "OrganizationMember"("customRoleId");
ALTER TABLE "OrganizationMember" ADD CONSTRAINT "OrganizationMember_customRoleId_fkey" FOREIGN KEY ("customRoleId") REFERENCES "TenantRole"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Invitation" ADD COLUMN IF NOT EXISTS "customRoleId" TEXT;
CREATE INDEX IF NOT EXISTS "Invitation_customRoleId_idx" ON "Invitation"("customRoleId");
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_customRoleId_fkey" FOREIGN KEY ("customRoleId") REFERENCES "TenantRole"("id") ON DELETE SET NULL ON UPDATE CASCADE;
