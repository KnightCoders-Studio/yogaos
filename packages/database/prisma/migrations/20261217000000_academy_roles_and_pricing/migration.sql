ALTER TABLE "User" ADD COLUMN "academyJourney" TEXT;
ALTER TABLE "User" ADD CONSTRAINT "User_academyJourney_check" CHECK ("academyJourney" IN ('student','training','careers'));
ALTER TABLE "Student" ADD COLUMN "academyUserId" TEXT;
ALTER TABLE "Student" ADD CONSTRAINT "Student_academyUserId_fkey" FOREIGN KEY ("academyUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE UNIQUE INDEX "Student_tenantId_academyUserId_key" ON "Student"("tenantId","academyUserId");
ALTER TABLE "StudentPortalSession" ADD COLUMN "academyJourney" TEXT NOT NULL DEFAULT 'student';
ALTER TABLE "StudentPortalSession" ADD CONSTRAINT "StudentPortalSession_academyJourney_check" CHECK ("academyJourney" IN ('student','training','careers'));
-- Existing account types inferred only from recorded applications, not browser preferences.
UPDATE "User" u SET "academyJourney" = CASE WHEN EXISTS (SELECT 1 FROM "TeacherApplication" a WHERE a."userId"=u.id) THEN 'careers' WHEN EXISTS (SELECT 1 FROM "CourseApplication" a JOIN "CourseOffering" o ON o.id=a."offeringId" JOIN "InstituteCourse" c ON c.id=o."courseId" WHERE a."userId"=u.id AND c.kind='YTTC') THEN 'training' ELSE 'student' END WHERE EXISTS (SELECT 1 FROM "TeacherApplication" a WHERE a."userId"=u.id) OR EXISTS (SELECT 1 FROM "CourseApplication" a WHERE a."userId"=u.id);
UPDATE "Session" SET "revokedAt"=CURRENT_TIMESTAMP WHERE portal='ACADEMY' AND "revokedAt" IS NULL;
UPDATE "StudentPortalSession" SET "revokedAt"=CURRENT_TIMESTAMP WHERE "revokedAt" IS NULL;
ALTER TABLE "TaxInvoice" ADD COLUMN "academyCourseApplicationId" TEXT;
CREATE UNIQUE INDEX "TaxInvoice_academyCourseApplicationId_key" ON "TaxInvoice"("academyCourseApplicationId");
ALTER TABLE "TaxInvoice" ADD CONSTRAINT "TaxInvoice_academyCourseApplicationId_fkey" FOREIGN KEY ("academyCourseApplicationId") REFERENCES "CourseApplication"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
