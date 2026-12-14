ALTER TABLE "TaxInvoice" ADD COLUMN "razorpayOrderId" TEXT, ADD COLUMN "razorpayAmountMinor" INTEGER, ADD COLUMN "razorpayKeyId" TEXT;
CREATE UNIQUE INDEX "TaxInvoice_razorpayOrderId_key" ON "TaxInvoice"("razorpayOrderId");
