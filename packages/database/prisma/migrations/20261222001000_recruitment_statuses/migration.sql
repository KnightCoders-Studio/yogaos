ALTER TABLE "TeacherApplication"
  DROP CONSTRAINT "TeacherApplication_status_check",
  ADD CONSTRAINT "TeacherApplication_status_check"
    CHECK ("status" IN ('SUBMITTED', 'UNDER_REVIEW', 'SHORTLISTED',
      'INTERVIEW_SCHEDULED', 'APPROVED', 'REJECTED'));
