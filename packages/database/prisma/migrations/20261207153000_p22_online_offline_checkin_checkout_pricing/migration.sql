-- CreateEnum
CREATE TYPE "DeliveryMode" AS ENUM ('OFFLINE', 'ONLINE', 'HYBRID');

-- CreateEnum
CREATE TYPE "AttendanceCompletionStatus" AS ENUM ('IN_PROGRESS', 'COMPLETED', 'LEFT_EARLY');

-- AlterTable
ALTER TABLE "Student" ADD COLUMN "portalPinHash" TEXT;

-- AlterTable
ALTER TABLE "ClassType"
ADD COLUMN "deliveryMode" "DeliveryMode" NOT NULL DEFAULT 'OFFLINE',
ADD COLUMN "dropInPrice" DECIMAL(10,2);

-- AlterTable
ALTER TABLE "ClassBatch"
ADD COLUMN "deliveryMode" "DeliveryMode" NOT NULL DEFAULT 'OFFLINE',
ADD COLUMN "dropInPrice" DECIMAL(10,2),
ADD COLUMN "meetingUrl" TEXT;

-- AlterTable
ALTER TABLE "ClassSessionInstance"
ADD COLUMN "deliveryMode" "DeliveryMode" NOT NULL DEFAULT 'OFFLINE',
ADD COLUMN "dropInPrice" DECIMAL(10,2);

-- AlterTable
ALTER TABLE "Booking"
ADD COLUMN "attendanceMode" "DeliveryMode" NOT NULL DEFAULT 'OFFLINE';

-- AlterTable
ALTER TABLE "AttendanceRecord"
ADD COLUMN "attendanceMode" "DeliveryMode" NOT NULL DEFAULT 'OFFLINE',
ADD COLUMN "checkedOutAt" TIMESTAMP(3),
ADD COLUMN "lastHeartbeatAt" TIMESTAMP(3),
ADD COLUMN "attendedMinutes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "completionStatus" "AttendanceCompletionStatus" NOT NULL DEFAULT 'COMPLETED';

-- Ensure future inserts default to IN_PROGRESS while historical records stay COMPLETED
ALTER TABLE "AttendanceRecord" ALTER COLUMN "completionStatus" SET DEFAULT 'IN_PROGRESS';
