-- Profile photo a student adds to their own profile. A small copy, kept apart so student lists never load it.
CREATE TABLE "StudentPhoto" (
  "studentId" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "data" BYTEA NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "StudentPhoto_pkey" PRIMARY KEY ("studentId")
);
CREATE INDEX "StudentPhoto_tenantId_idx" ON "StudentPhoto"("tenantId");
ALTER TABLE "StudentPhoto" ADD CONSTRAINT "StudentPhoto_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StudentPhoto" ADD CONSTRAINT "StudentPhoto_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;
