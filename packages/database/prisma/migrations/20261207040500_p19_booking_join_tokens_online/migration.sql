-- AlterEnum
ALTER TYPE "CheckInMethod" ADD VALUE 'ONLINE_TOKEN';

-- AlterTable
ALTER TABLE "ClassSessionInstance" ADD COLUMN "meetingUrl" TEXT;

-- AlterTable
ALTER TABLE "Booking" ADD COLUMN "joinToken" TEXT;
UPDATE "Booking" SET "joinToken" = gen_random_uuid()::text WHERE "joinToken" IS NULL;
ALTER TABLE "Booking" ALTER COLUMN "joinToken" SET NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "Booking_joinToken_key" ON "Booking"("joinToken");
