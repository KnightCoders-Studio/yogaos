CREATE TABLE "CourseOffering" (
 "id" TEXT PRIMARY KEY, "tenantId" TEXT NOT NULL, "courseId" TEXT NOT NULL, "batchId" TEXT NOT NULL,
 "opensAt" TIMESTAMP(3) NOT NULL, "closesAt" TIMESTAMP(3) NOT NULL, "status" TEXT NOT NULL DEFAULT 'DRAFT',
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "CourseOffering_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "CourseOffering_tenantId_courseId_fkey" FOREIGN KEY ("tenantId","courseId") REFERENCES "InstituteCourse"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "CourseOffering_tenantId_batchId_fkey" FOREIGN KEY ("tenantId","batchId") REFERENCES "ClassBatch"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "CourseOffering_tenantId_id_key" ON "CourseOffering"("tenantId","id");
CREATE UNIQUE INDEX "CourseOffering_tenantId_courseId_batchId_key" ON "CourseOffering"("tenantId","courseId","batchId");
CREATE INDEX "CourseOffering_tenantId_status_idx" ON "CourseOffering"("tenantId","status");
CREATE TABLE "CourseApplication" (
 "id" TEXT PRIMARY KEY, "tenantId" TEXT NOT NULL, "offeringId" TEXT NOT NULL,"userId" TEXT NOT NULL,
 "fullName" TEXT NOT NULL,"phone" TEXT NOT NULL,"emergencyName" TEXT NOT NULL,"emergencyPhone" TEXT NOT NULL,"emergencyRelation" TEXT NOT NULL,"experience" TEXT NOT NULL,
 "feeMinor" INTEGER NOT NULL,"status" TEXT NOT NULL DEFAULT 'SUBMITTED',"reviewNote" TEXT,"paymentReference" TEXT,"confirmedAt" TIMESTAMP(3),"studentId" TEXT,"enrollmentId" TEXT,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "CourseApplication_tenantId_offeringId_fkey" FOREIGN KEY ("tenantId","offeringId") REFERENCES "CourseOffering"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "CourseApplication_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "CourseApplication_tenantId_enrollmentId_key" ON "CourseApplication"("tenantId","enrollmentId");
CREATE UNIQUE INDEX "CourseApplication_offeringId_userId_key" ON "CourseApplication"("offeringId","userId");
CREATE INDEX "CourseApplication_tenantId_status_idx" ON "CourseApplication"("tenantId","status");
CREATE INDEX "CourseApplication_userId_idx" ON "CourseApplication"("userId");
CREATE TABLE "TeacherVacancy" (
 "id" TEXT PRIMARY KEY,"tenantId" TEXT NOT NULL,"branchId" TEXT NOT NULL,"title" TEXT NOT NULL,"description" TEXT NOT NULL,"status" TEXT NOT NULL DEFAULT 'DRAFT',
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "TeacherVacancy_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "TeacherVacancy_tenantId_id_key" ON "TeacherVacancy"("tenantId","id");
CREATE INDEX "TeacherVacancy_tenantId_status_idx" ON "TeacherVacancy"("tenantId","status");
CREATE TABLE "TeacherApplication" (
 "id" TEXT PRIMARY KEY,"tenantId" TEXT NOT NULL,"vacancyId" TEXT NOT NULL,"userId" TEXT NOT NULL,"experience" TEXT NOT NULL,"qualifications" TEXT NOT NULL,"availability" TEXT NOT NULL,"status" TEXT NOT NULL DEFAULT 'SUBMITTED',"reviewNote" TEXT,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "TeacherApplication_tenantId_vacancyId_fkey" FOREIGN KEY ("tenantId","vacancyId") REFERENCES "TeacherVacancy"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "TeacherApplication_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "TeacherApplication_vacancyId_userId_key" ON "TeacherApplication"("vacancyId","userId");
CREATE INDEX "TeacherApplication_tenantId_status_idx" ON "TeacherApplication"("tenantId","status");
CREATE INDEX "TeacherApplication_userId_idx" ON "TeacherApplication"("userId");

CREATE UNIQUE INDEX "Branch_tenantId_id_key" ON "Branch"("tenantId","id");
ALTER TABLE "TeacherVacancy" ADD CONSTRAINT "TeacherVacancy_tenantId_branchId_fkey" FOREIGN KEY ("tenantId","branchId") REFERENCES "Branch"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CourseApplication" ADD CONSTRAINT "CourseApplication_tenantId_studentId_fkey" FOREIGN KEY ("tenantId","studentId") REFERENCES "Student"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CourseApplication" ADD CONSTRAINT "CourseApplication_tenantId_enrollmentId_fkey" FOREIGN KEY ("tenantId","enrollmentId") REFERENCES "InstituteEnrollment"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CourseOffering" ADD CONSTRAINT "CourseOffering_window_check" CHECK ("opensAt" < "closesAt"), ADD CONSTRAINT "CourseOffering_status_check" CHECK ("status" IN ('DRAFT','PUBLISHED','CLOSED'));
ALTER TABLE "CourseApplication" ADD CONSTRAINT "CourseApplication_fee_check" CHECK ("feeMinor" >= 0), ADD CONSTRAINT "CourseApplication_status_check" CHECK ("status" IN ('SUBMITTED','UNDER_REVIEW','WAITLISTED','APPROVED','CONFIRMED','REJECTED')), ADD CONSTRAINT "CourseApplication_confirmed_check" CHECK ("status" <> 'CONFIRMED' OR ("studentId" IS NOT NULL AND "enrollmentId" IS NOT NULL AND "confirmedAt" IS NOT NULL));
ALTER TABLE "TeacherVacancy" ADD CONSTRAINT "TeacherVacancy_status_check" CHECK ("status" IN ('DRAFT','PUBLISHED','CLOSED'));
ALTER TABLE "TeacherApplication" ADD CONSTRAINT "TeacherApplication_status_check" CHECK ("status" IN ('SUBMITTED','UNDER_REVIEW','APPROVED','REJECTED'));
