-- CreateTable
CREATE TABLE "StudentOtpChallenge" (
    "id" TEXT NOT NULL,
    "mobilePhone" TEXT NOT NULL,
    "tenantId" TEXT,
    "otpHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudentOtpChallenge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudentPortalSession" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudentPortalSession_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StudentOtpChallenge_mobilePhone_expiresAt_idx" ON "StudentOtpChallenge"("mobilePhone", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "StudentPortalSession_tokenHash_key" ON "StudentPortalSession"("tokenHash");

-- CreateIndex
CREATE INDEX "StudentPortalSession_studentId_idx" ON "StudentPortalSession"("studentId");

-- CreateIndex
CREATE INDEX "StudentPortalSession_expiresAt_idx" ON "StudentPortalSession"("expiresAt");

-- AddForeignKey
ALTER TABLE "StudentPortalSession" ADD CONSTRAINT "StudentPortalSession_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentPortalSession" ADD CONSTRAINT "StudentPortalSession_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
