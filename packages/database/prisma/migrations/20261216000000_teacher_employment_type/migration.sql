-- Existing published roles stay valid; their employment type was not specified.
ALTER TABLE "TeacherVacancy" ADD COLUMN "employmentType" TEXT;
ALTER TABLE "TeacherVacancy" ADD CONSTRAINT "TeacherVacancy_employmentType_check" CHECK ("employmentType" IS NULL OR "employmentType" IN ('FULL_TIME','PART_TIME','CONTRACT','FREELANCE','VISITING'));
