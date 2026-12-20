-- Additive migration for Phase 5E: Student Portal Activation & PIN Reset Tokens
CREATE TABLE IF NOT EXISTS "StudentActivationToken" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "initiatedById" TEXT NOT NULL,
    "purpose" TEXT NOT NULL DEFAULT 'ACTIVATE',
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "failedAttempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "deliveryStatus" TEXT NOT NULL DEFAULT 'DELIVERY_NOT_CONFIGURED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudentActivationToken_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "StudentActivationToken_tokenHash_key" ON "StudentActivationToken"("tokenHash");
CREATE INDEX IF NOT EXISTS "StudentActivationToken_tenantId_studentId_idx" ON "StudentActivationToken"("tenantId", "studentId");
CREATE INDEX IF NOT EXISTS "StudentActivationToken_expiresAt_idx" ON "StudentActivationToken"("expiresAt");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'StudentActivationToken_tenantId_fkey'
    ) THEN
        ALTER TABLE "StudentActivationToken"
        ADD CONSTRAINT "StudentActivationToken_tenantId_fkey"
        FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'StudentActivationToken_studentId_fkey'
    ) THEN
        ALTER TABLE "StudentActivationToken"
        ADD CONSTRAINT "StudentActivationToken_studentId_fkey"
        FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
