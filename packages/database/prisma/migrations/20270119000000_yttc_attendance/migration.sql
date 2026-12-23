-- YTTC hours come from the attendance a teacher takes for each class, not from trainees marking lessons done
ALTER TABLE "CourseLessonProgress" ADD COLUMN "attendance" TEXT,
ADD COLUMN "attendedOn" TEXT;
-- Lessons the studio had verified were attended; a trainee's own "done" mark does not count
UPDATE "CourseLessonProgress" p SET "attendance" = 'PRESENT',
  "attendedOn" = to_char((COALESCE(p."doneAt", p."verifiedAt") AT TIME ZONE 'UTC') AT TIME ZONE o."timezone", 'YYYY-MM-DD')
FROM "Organization" o WHERE o."id" = p."tenantId" AND p."verifiedAt" IS NOT NULL;
