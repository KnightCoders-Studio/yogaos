-- Read only: psql -v invoice_id='internal-invoice-uuid' -f scripts/check-package-payments.sql
-- Do not run with public credentials or disclose output publicly.
SELECT i.id AS invoice_id, i."invoiceNumber", i.status AS invoice_status,
       i."totalAmount", i."amountPaid", i."balanceDue",
       i."membershipPlanId", i."studentMembershipId", i."studentId",
       (s."academyUserId" IS NOT NULL) AS academy_account_linked,
       m."planNameSnapshot", m.status AS membership_status, m."startDate", m."expiryDate",
       CASE WHEN i."membershipPlanId" IS NULL AND i."studentMembershipId" IS NULL THEN 'GENERIC INVOICE - REVIEW'
            WHEN i.status = 'PAID' AND i."studentMembershipId" IS NULL THEN 'PAID WITHOUT MEMBERSHIP - REVIEW'
            WHEN m.id IS NOT NULL AND m."membershipPlanId" IS DISTINCT FROM i."membershipPlanId" AND i."membershipPlanId" IS NOT NULL THEN 'PLAN LINK MISMATCH - REVIEW'
            ELSE 'CHECK STATUS AND ACCOUNT LINK' END AS diagnosis
FROM "TaxInvoice" i
JOIN "Student" s ON s.id=i."studentId" AND s."tenantId"=i."tenantId"
LEFT JOIN "StudentMembership" m ON m.id=i."studentMembershipId" AND m."tenantId"=i."tenantId" AND m."studentId"=i."studentId"
WHERE i.id=:'invoice_id';
