-- AlterTable
ALTER TABLE "StudentHealthDisclaimer"
ADD COLUMN IF NOT EXISTS "keyVersion" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE IF NOT EXISTS "EmailLoginChallenge" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "ipAddress" TEXT NOT NULL,
    "userAgent" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailLoginChallenge_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "EmailLoginChallenge_tokenHash_key" ON "EmailLoginChallenge"("tokenHash");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "EmailLoginChallenge_userId_expiresAt_idx" ON "EmailLoginChallenge"("userId", "expiresAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "EmailLoginChallenge_tokenHash_idx" ON "EmailLoginChallenge"("tokenHash");

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'EmailLoginChallenge_userId_fkey'
    ) THEN
        ALTER TABLE "EmailLoginChallenge"
        ADD CONSTRAINT "EmailLoginChallenge_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
