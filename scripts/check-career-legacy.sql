-- Read-only upgrade preflight. Run against the existing V6 database before deploying V7.
-- Resolve any returned rows before replacing the running application.
BEGIN READ ONLY;
SELECT a.id AS admission_id, a."userId" AS user_id, u."academyJourney" AS account_type,
       c.kind AS course_type, a.status AS application_status,
       a."feeMinor" AS quoted_fee_minor, i.status AS invoice_status,
       a."enrollmentId" AS enrollment_id
FROM "CourseApplication" a
JOIN "User" u ON u.id = a."userId"
JOIN "CourseOffering" o ON o.id = a."offeringId" AND o."tenantId" = a."tenantId"
JOIN "InstituteCourse" c ON c.id = o."courseId" AND c."tenantId" = a."tenantId"
LEFT JOIN "TaxInvoice" i ON i."academyCourseApplicationId" = a.id OR i.id = a."paymentReference"
WHERE NOT ((COALESCE(u."academyJourney", '') = 'student' AND c.kind = 'GENERAL')
        OR (COALESCE(u."academyJourney", '') = 'training' AND c.kind = 'YTTC'))
  AND (a.status <> 'REJECTED' OR a."enrollmentId" IS NOT NULL OR i.id IS NOT NULL)
ORDER BY a."createdAt";
SELECT a.id AS teacher_application_id, a."userId" AS user_id, u."academyJourney" AS account_type, a.status
FROM "TeacherApplication" a JOIN "User" u ON u.id = a."userId"
WHERE COALESCE(u."academyJourney", '') <> 'careers' AND a.status <> 'REJECTED';
COMMIT;
