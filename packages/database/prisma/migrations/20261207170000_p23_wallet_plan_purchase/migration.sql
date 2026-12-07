-- Add membershipPlanId on TaxInvoice so paying a plan challan auto-activates the StudentMembership + Credits Wallet
ALTER TABLE "TaxInvoice" ADD COLUMN "membershipPlanId" TEXT;

ALTER TABLE "TaxInvoice" ADD CONSTRAINT "TaxInvoice_membershipPlanId_fkey" FOREIGN KEY ("membershipPlanId") REFERENCES "MembershipPlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "TaxInvoice_tenantId_membershipPlanId_idx" ON "TaxInvoice"("tenantId", "membershipPlanId");
