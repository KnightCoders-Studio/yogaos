-- Product details for stock keeping
ALTER TABLE "InstituteProduct" ADD COLUMN "costMinor" INTEGER,
ADD COLUMN "unit" TEXT NOT NULL DEFAULT 'pcs',
ADD COLUMN "supplier" TEXT,
ADD COLUMN "barcode" TEXT;

-- Why stock moved, what it cost and who recorded it
ALTER TABLE "InstituteStockMovement" ADD COLUMN "type" TEXT NOT NULL DEFAULT 'ADJUSTMENT',
ADD COLUMN "unitCostMinor" INTEGER,
ADD COLUMN "userId" TEXT;
UPDATE "InstituteStockMovement" SET "type" = CASE
  WHEN "reason" LIKE 'Sold ·%' OR "reason" LIKE 'Counter sale ·%' THEN 'SALE'
  WHEN "reason" LIKE 'Returned ·%' THEN 'RETURN'
  WHEN "reason" LIKE 'YTTC kit%' THEN 'KIT'
  WHEN "reason" LIKE 'Opening%' THEN 'OPENING'
  ELSE 'ADJUSTMENT' END;
CREATE INDEX "InstituteStockMovement_tenantId_productId_idx" ON "InstituteStockMovement"("tenantId", "productId");

-- A checkout holds one or more order lines; earlier orders had exactly one
ALTER TABLE "InstituteStoreOrder" ADD COLUMN "checkoutId" TEXT;
UPDATE "InstituteStoreOrder" SET "checkoutId" = "id";
ALTER TABLE "InstituteStoreOrder" ALTER COLUMN "checkoutId" SET NOT NULL;
CREATE INDEX "InstituteStoreOrder_tenantId_checkoutId_idx" ON "InstituteStoreOrder"("tenantId", "checkoutId");
