CREATE TYPE "PlanAttendanceMode" AS ENUM ('OFFLINE', 'ONLINE');

ALTER TABLE "MembershipPlan" ADD COLUMN "attendanceMode" "PlanAttendanceMode";
ALTER TABLE "StudentMembership" ADD COLUMN "attendanceModeSnapshot" "PlanAttendanceMode";
