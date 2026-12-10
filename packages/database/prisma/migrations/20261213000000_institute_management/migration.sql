BEGIN;
CREATE UNIQUE INDEX "TaxInvoice_tenantId_id_key" ON "TaxInvoice"("tenantId", "id");
CREATE UNIQUE INDEX "InstructorProfile_tenantId_id_key" ON "InstructorProfile"("tenantId", "id");
CREATE UNIQUE INDEX "Student_tenantId_id_key" ON "Student"("tenantId", "id");
CREATE UNIQUE INDEX "ClassBatch_tenantId_id_key" ON "ClassBatch"("tenantId", "id");
CREATE TABLE "InstituteCourseCategory" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  UNIQUE ("tenantId", "id"),
  CONSTRAINT "InstituteCourseCategory_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  UNIQUE ("tenantId", "name")
);
CREATE INDEX "InstituteCourseCategory_tenantId_createdAt_idx" ON "InstituteCourseCategory"("tenantId", "createdAt");
CREATE TABLE "InstituteCourse" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "name" TEXT NOT NULL,
  "categoryId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "hours" INTEGER NOT NULL,
  "durationDays" INTEGER NOT NULL,
  "feeMinor" INTEGER NOT NULL,
  "capacity" INTEGER NOT NULL,
  "instructorId" TEXT,
  "syllabus" TEXT NOT NULL,
  "materialUrl" TEXT,
  "imageUrl" TEXT,
  "requiredAttendance" INTEGER NOT NULL,
  "passPercent" INTEGER NOT NULL,
  "status" TEXT NOT NULL,
  CONSTRAINT "InstituteCourse_categoryId_fkey" FOREIGN KEY ("tenantId", "categoryId") REFERENCES "InstituteCourseCategory"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CHECK ("kind" IN ('GENERAL','YTTC')),
  CHECK ("hours" BETWEEN 1 AND 5000),
  CHECK ("durationDays" BETWEEN 1 AND 3650),
  CHECK ("feeMinor" BETWEEN 0 AND 100000000),
  CHECK ("capacity" BETWEEN 1 AND 100000),
  CONSTRAINT "InstituteCourse_instructorId_fkey" FOREIGN KEY ("tenantId", "instructorId") REFERENCES "InstructorProfile"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CHECK ("requiredAttendance" BETWEEN 0 AND 100),
  CHECK ("passPercent" BETWEEN 0 AND 100),
  CHECK ("status" IN ('DRAFT','OPEN','CLOSED','COMPLETED')),
  UNIQUE ("tenantId", "id"),
  CONSTRAINT "InstituteCourse_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "InstituteCourse_tenantId_createdAt_idx" ON "InstituteCourse"("tenantId", "createdAt");
CREATE TABLE "InstituteEnrollment" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "courseId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "batchId" TEXT,
  "trainingMinutes" INTEGER NOT NULL,
  "attendancePercent" INTEGER NOT NULL,
  "status" TEXT NOT NULL,
  CONSTRAINT "InstituteEnrollment_courseId_fkey" FOREIGN KEY ("tenantId", "courseId") REFERENCES "InstituteCourse"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "InstituteEnrollment_studentId_fkey" FOREIGN KEY ("tenantId", "studentId") REFERENCES "Student"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "InstituteEnrollment_batchId_fkey" FOREIGN KEY ("tenantId", "batchId") REFERENCES "ClassBatch"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CHECK ("trainingMinutes" BETWEEN 0 AND 300000),
  CHECK ("attendancePercent" BETWEEN 0 AND 100),
  CHECK ("status" IN ('ACTIVE','COMPLETED','WITHDRAWN')),
  UNIQUE ("tenantId", "id"),
  CONSTRAINT "InstituteEnrollment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  UNIQUE ("tenantId", "courseId", "studentId"),
  "invoiceId" TEXT,
  CONSTRAINT "InstituteEnrollment_invoiceId_fkey" FOREIGN KEY ("tenantId", "invoiceId") REFERENCES "TaxInvoice"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  UNIQUE ("tenantId", "invoiceId")
);
CREATE INDEX "InstituteEnrollment_tenantId_createdAt_idx" ON "InstituteEnrollment"("tenantId", "createdAt");
CREATE TABLE "InstituteAssignment" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "courseId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "instructions" TEXT NOT NULL,
  "dueDate" TEXT NOT NULL,
  CONSTRAINT "InstituteAssignment_courseId_fkey" FOREIGN KEY ("tenantId", "courseId") REFERENCES "InstituteCourse"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  UNIQUE ("tenantId", "id"),
  CONSTRAINT "InstituteAssignment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "InstituteAssignment_tenantId_createdAt_idx" ON "InstituteAssignment"("tenantId", "createdAt");
CREATE TABLE "InstituteSubmission" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "assignmentId" TEXT NOT NULL,
  "enrollmentId" TEXT NOT NULL,
  "answer" TEXT NOT NULL,
  "score" INTEGER NOT NULL,
  "status" TEXT NOT NULL,
  CONSTRAINT "InstituteSubmission_assignmentId_fkey" FOREIGN KEY ("tenantId", "assignmentId") REFERENCES "InstituteAssignment"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "InstituteSubmission_enrollmentId_fkey" FOREIGN KEY ("tenantId", "enrollmentId") REFERENCES "InstituteEnrollment"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CHECK ("score" BETWEEN 0 AND 100),
  CHECK ("status" IN ('SUBMITTED','PASSED','NEEDS_REVISION')),
  UNIQUE ("tenantId", "id"),
  CONSTRAINT "InstituteSubmission_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  UNIQUE ("tenantId", "assignmentId", "enrollmentId")
);
CREATE INDEX "InstituteSubmission_tenantId_createdAt_idx" ON "InstituteSubmission"("tenantId", "createdAt");
CREATE TABLE "InstituteExam" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "courseId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "examDate" TEXT NOT NULL,
  CONSTRAINT "InstituteExam_courseId_fkey" FOREIGN KEY ("tenantId", "courseId") REFERENCES "InstituteCourse"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CHECK ("kind" IN ('THEORY','PRACTICAL')),
  UNIQUE ("tenantId", "id"),
  CONSTRAINT "InstituteExam_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "InstituteExam_tenantId_createdAt_idx" ON "InstituteExam"("tenantId", "createdAt");
CREATE TABLE "InstituteResult" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "examId" TEXT NOT NULL,
  "enrollmentId" TEXT NOT NULL,
  "score" INTEGER NOT NULL,
  "remarks" TEXT,
  CONSTRAINT "InstituteResult_examId_fkey" FOREIGN KEY ("tenantId", "examId") REFERENCES "InstituteExam"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "InstituteResult_enrollmentId_fkey" FOREIGN KEY ("tenantId", "enrollmentId") REFERENCES "InstituteEnrollment"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CHECK ("score" BETWEEN 0 AND 100),
  UNIQUE ("tenantId", "id"),
  CONSTRAINT "InstituteResult_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  UNIQUE ("tenantId", "examId", "enrollmentId")
);
CREATE INDEX "InstituteResult_tenantId_createdAt_idx" ON "InstituteResult"("tenantId", "createdAt");
CREATE TABLE "InstitutePractice" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "enrollmentId" TEXT NOT NULL,
  "practiceDate" TEXT NOT NULL,
  "minutes" INTEGER NOT NULL,
  "notes" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  CONSTRAINT "InstitutePractice_enrollmentId_fkey" FOREIGN KEY ("tenantId", "enrollmentId") REFERENCES "InstituteEnrollment"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CHECK ("minutes" BETWEEN 1 AND 1440),
  CHECK ("status" IN ('PENDING','APPROVED','REJECTED')),
  UNIQUE ("tenantId", "id"),
  CONSTRAINT "InstitutePractice_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "InstitutePractice_tenantId_createdAt_idx" ON "InstitutePractice"("tenantId", "createdAt");
CREATE TABLE "InstituteCertificate" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "enrollmentId" TEXT NOT NULL,
  "signatureName" TEXT NOT NULL,
  "completionDate" TEXT NOT NULL,
  "number" TEXT NOT NULL UNIQUE,
  "studentName" TEXT NOT NULL,
  "courseName" TEXT NOT NULL,
  "trainingHours" INTEGER NOT NULL,
  "instituteName" TEXT NOT NULL,
  CONSTRAINT "InstituteCertificate_enrollmentId_fkey" FOREIGN KEY ("tenantId", "enrollmentId") REFERENCES "InstituteEnrollment"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  UNIQUE ("tenantId", "id"),
  CONSTRAINT "InstituteCertificate_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  UNIQUE ("tenantId", "enrollmentId")
);
CREATE INDEX "InstituteCertificate_tenantId_createdAt_idx" ON "InstituteCertificate"("tenantId", "createdAt");
CREATE TABLE "InstituteProgram" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "name" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "location" TEXT NOT NULL,
  "startDate" TEXT NOT NULL,
  "endDate" TEXT NOT NULL,
  "instructorId" TEXT,
  "schedule" TEXT NOT NULL,
  "accommodation" TEXT,
  "mealPlan" TEXT,
  "imageUrl" TEXT,
  "capacity" INTEGER NOT NULL,
  "feeMinor" INTEGER NOT NULL,
  "status" TEXT NOT NULL,
  CHECK ("kind" IN ('RETREAT','WORKSHOP','EVENT','CORPORATE','CAMP')),
  CONSTRAINT "InstituteProgram_instructorId_fkey" FOREIGN KEY ("tenantId", "instructorId") REFERENCES "InstructorProfile"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CHECK ("capacity" BETWEEN 1 AND 100000),
  CHECK ("feeMinor" BETWEEN 0 AND 100000000),
  CHECK ("status" IN ('DRAFT','OPEN','CLOSED','COMPLETED')),
  UNIQUE ("tenantId", "id"),
  CONSTRAINT "InstituteProgram_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "InstituteProgram_tenantId_createdAt_idx" ON "InstituteProgram"("tenantId", "createdAt");
CREATE TABLE "InstituteProgramBooking" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "programId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  CONSTRAINT "InstituteProgramBooking_programId_fkey" FOREIGN KEY ("tenantId", "programId") REFERENCES "InstituteProgram"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "InstituteProgramBooking_studentId_fkey" FOREIGN KEY ("tenantId", "studentId") REFERENCES "Student"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CHECK ("status" IN ('CONFIRMED','CANCELLED','ATTENDED')),
  UNIQUE ("tenantId", "id"),
  CONSTRAINT "InstituteProgramBooking_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  UNIQUE ("tenantId", "programId", "studentId"),
  "invoiceId" TEXT,
  CONSTRAINT "InstituteProgramBooking_invoiceId_fkey" FOREIGN KEY ("tenantId", "invoiceId") REFERENCES "TaxInvoice"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  UNIQUE ("tenantId", "invoiceId")
);
CREATE INDEX "InstituteProgramBooking_tenantId_createdAt_idx" ON "InstituteProgramBooking"("tenantId", "createdAt");
CREATE TABLE "InstituteProduct" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "sku" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "priceMinor" INTEGER NOT NULL,
  "reorderLevel" INTEGER NOT NULL,
  "status" TEXT NOT NULL,
  CHECK ("category" IN ('MATS','BLOCKS','BELTS','CLOTHING','BOOKS','MEDITATION','EQUIPMENT','OTHER')),
  CHECK ("priceMinor" BETWEEN 0 AND 100000000),
  CHECK ("reorderLevel" BETWEEN 0 AND 100000000),
  CHECK ("status" IN ('ACTIVE','INACTIVE')),
  UNIQUE ("tenantId", "id"),
  CONSTRAINT "InstituteProduct_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  UNIQUE ("tenantId", "sku")
);
CREATE INDEX "InstituteProduct_tenantId_createdAt_idx" ON "InstituteProduct"("tenantId", "createdAt");
CREATE TABLE "InstituteStockMovement" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "productId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  CONSTRAINT "InstituteStockMovement_productId_fkey" FOREIGN KEY ("tenantId", "productId") REFERENCES "InstituteProduct"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CHECK ("kind" IN ('IN','OUT')),
  CHECK ("quantity" BETWEEN 1 AND 100000),
  UNIQUE ("tenantId", "id"),
  CONSTRAINT "InstituteStockMovement_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "InstituteStockMovement_tenantId_createdAt_idx" ON "InstituteStockMovement"("tenantId", "createdAt");
CREATE TABLE "InstituteStoreOrder" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "productId" TEXT NOT NULL,
  "studentId" TEXT,
  "quantity" INTEGER NOT NULL,
  "paymentMode" TEXT NOT NULL,
  "reference" TEXT,
  "unitPriceMinor" INTEGER NOT NULL,
  "totalMinor" INTEGER NOT NULL,
  CONSTRAINT "InstituteStoreOrder_productId_fkey" FOREIGN KEY ("tenantId", "productId") REFERENCES "InstituteProduct"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "InstituteStoreOrder_studentId_fkey" FOREIGN KEY ("tenantId", "studentId") REFERENCES "Student"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CHECK ("quantity" BETWEEN 1 AND 100000),
  CHECK ("paymentMode" IN ('CASH','UPI','BANK_TRANSFER','CARD')),
  UNIQUE ("tenantId", "id"),
  CONSTRAINT "InstituteStoreOrder_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "InstituteStoreOrder_tenantId_createdAt_idx" ON "InstituteStoreOrder"("tenantId", "createdAt");
CREATE TABLE "InstituteExpense" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "title" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "amountMinor" INTEGER NOT NULL,
  "expenseDate" TEXT NOT NULL,
  "reference" TEXT,
  CHECK ("amountMinor" BETWEEN 1 AND 100000000),
  UNIQUE ("tenantId", "id"),
  CONSTRAINT "InstituteExpense_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "InstituteExpense_tenantId_createdAt_idx" ON "InstituteExpense"("tenantId", "createdAt");
CREATE TABLE "InstituteStaffSalary" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "staffName" TEXT NOT NULL,
  "period" TEXT NOT NULL,
  "amountMinor" INTEGER NOT NULL,
  "status" TEXT NOT NULL,
  "reference" TEXT,
  CHECK ("amountMinor" BETWEEN 1 AND 100000000),
  CHECK ("status" IN ('PENDING','PAID')),
  UNIQUE ("tenantId", "id"),
  CONSTRAINT "InstituteStaffSalary_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  UNIQUE ("tenantId", "staffName", "period")
);
CREATE INDEX "InstituteStaffSalary_tenantId_createdAt_idx" ON "InstituteStaffSalary"("tenantId", "createdAt");
CREATE TABLE "InstituteFeedback" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "studentId" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "rating" INTEGER NOT NULL,
  "message" TEXT NOT NULL,
  CONSTRAINT "InstituteFeedback_studentId_fkey" FOREIGN KEY ("tenantId", "studentId") REFERENCES "Student"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CHECK ("rating" BETWEEN 1 AND 5),
  UNIQUE ("tenantId", "id"),
  CONSTRAINT "InstituteFeedback_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "InstituteFeedback_tenantId_createdAt_idx" ON "InstituteFeedback"("tenantId", "createdAt");
CREATE TABLE "InstitutePage" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "slug" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "imageUrl" TEXT,
  "status" TEXT NOT NULL,
  CHECK ("slug" IN ('home','about','teachers','gallery','testimonials','blog','contact','faq','admission')),
  CHECK ("status" IN ('DRAFT','PUBLISHED')),
  UNIQUE ("tenantId", "id"),
  CONSTRAINT "InstitutePage_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  UNIQUE ("tenantId", "slug")
);
CREATE INDEX "InstitutePage_tenantId_createdAt_idx" ON "InstitutePage"("tenantId", "createdAt");
COMMIT;
