-- The superadmin can suspend a studio and bring it back later.
ALTER TABLE "Organization" ADD COLUMN "suspendedAt" TIMESTAMP(3);
