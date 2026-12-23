-- Camera attendance: marks made by face recognition, and the encrypted face numbers of each student.
ALTER TYPE "SessionAttendanceSource" ADD VALUE IF NOT EXISTS 'FACE';

CREATE TABLE "StudentFace" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "modelId" TEXT NOT NULL,
    "encrypted" JSONB NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudentFace_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StudentFace_studentId_key" ON "StudentFace"("studentId");
CREATE INDEX "StudentFace_tenantId_modelId_idx" ON "StudentFace"("tenantId", "modelId");

ALTER TABLE "StudentFace" ADD CONSTRAINT "StudentFace_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StudentFace" ADD CONSTRAINT "StudentFace_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;
