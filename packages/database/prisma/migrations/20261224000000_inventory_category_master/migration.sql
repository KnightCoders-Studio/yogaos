CREATE TABLE "InstituteProductCategory" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "InstituteProductCategory_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "InstituteProductCategory_tenantId_id_key" ON "InstituteProductCategory"("tenantId", "id");
CREATE UNIQUE INDEX "InstituteProductCategory_tenantId_code_key" ON "InstituteProductCategory"("tenantId", "code");
CREATE INDEX "InstituteProductCategory_tenantId_status_sortOrder_idx" ON "InstituteProductCategory"("tenantId", "status", "sortOrder");

ALTER TABLE "InstituteProductCategory" ADD CONSTRAINT "InstituteProductCategory_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "InstituteProductCategory" ("id", "tenantId", "createdAt", "updatedAt", "code", "name", "status", "sortOrder")
SELECT gen_random_uuid()::text, organization."id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP,
       defaults."code", defaults."name", 'ACTIVE', defaults."sortOrder"
FROM "Organization" AS organization
CROSS JOIN (VALUES
  ('MATS', 'Yoga mats', 10),
  ('BLOCKS', 'Yoga blocks', 20),
  ('BELTS', 'Yoga belts', 30),
  ('CLOTHING', 'Clothing', 40),
  ('BOOKS', 'Books', 50),
  ('MEDITATION', 'Meditation', 60),
  ('EQUIPMENT', 'Equipment', 70),
  ('OTHER', 'Other', 80)
) AS defaults("code", "name", "sortOrder")
ON CONFLICT ("tenantId", "code") DO NOTHING;

INSERT INTO "InstituteProductCategory" ("id", "tenantId", "createdAt", "updatedAt", "code", "name", "status", "sortOrder")
SELECT gen_random_uuid()::text, product."tenantId", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP,
       product."category", product."category", 'ACTIVE', 999
FROM (SELECT DISTINCT "tenantId", "category" FROM "InstituteProduct") AS product
ON CONFLICT ("tenantId", "code") DO NOTHING;

ALTER TABLE "InstituteProduct" ADD CONSTRAINT "InstituteProduct_tenantId_category_fkey"
  FOREIGN KEY ("tenantId", "category") REFERENCES "InstituteProductCategory"("tenantId", "code")
  ON DELETE RESTRICT ON UPDATE CASCADE;
