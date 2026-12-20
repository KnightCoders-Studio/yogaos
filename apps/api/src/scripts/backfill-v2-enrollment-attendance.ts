import {
  BatchEnrollmentStatus,
  PrismaClient,
  SessionAttendanceSource,
  SessionAttendanceStatus,
  prisma as defaultPrisma,
} from '@yogaos/database';

export interface HistoricalBackfillResult {
  dryRun: boolean;
  enrollmentsMigrated: number;
  enrollmentsSkippedExisting: number;
  enrollmentsSkippedUnmappable: number;
  attendanceMigrated: number;
  attendanceSkippedExisting: number;
  attendanceSkippedUnmappable: number;
  ambiguousBookingsPreserved: number;
}

function mapLegacyInstituteStatus(raw: string): BatchEnrollmentStatus | null {
  const norm = raw.trim().toUpperCase();
  if (norm === 'ACTIVE' || norm === 'ENROLLED') return BatchEnrollmentStatus.ACTIVE;
  if (norm === 'PAUSED') return BatchEnrollmentStatus.PAUSED;
  if (norm === 'COMPLETED') return BatchEnrollmentStatus.COMPLETED;
  if (norm === 'CANCELLED' || norm === 'DROPPED' || norm === 'WITHDRAWN') {
    return BatchEnrollmentStatus.CANCELLED;
  }
  return null;
}

export async function backfillV2EnrollmentsAndAttendance(
  db: PrismaClient = defaultPrisma,
  options: { tenantId?: string; dryRun?: boolean } = {}
): Promise<HistoricalBackfillResult> {
  const dryRun = Boolean(options.dryRun);
  const tenantFilter = options.tenantId ? { tenantId: options.tenantId } : {};

  const result: HistoricalBackfillResult = {
    dryRun,
    enrollmentsMigrated: 0,
    enrollmentsSkippedExisting: 0,
    enrollmentsSkippedUnmappable: 0,
    attendanceMigrated: 0,
    attendanceSkippedExisting: 0,
    attendanceSkippedUnmappable: 0,
    ambiguousBookingsPreserved: 0,
  };

  // 1. Safely migrate InstituteEnrollment rows with explicit batchId
  const legacyEnrollments = await db.instituteEnrollment.findMany({
    where: {
      ...tenantFilter,
      batchId: { not: null },
    },
    include: {
      rel_batchId: { select: { id: true, branchId: true } },
    },
    orderBy: { createdAt: 'asc' },
  });

  for (const ie of legacyEnrollments) {
    if (!ie.batchId || !ie.rel_batchId) {
      result.enrollmentsSkippedUnmappable++;
      continue;
    }

    const mappedStatus = mapLegacyInstituteStatus(ie.status);
    if (!mappedStatus) {
      result.enrollmentsSkippedUnmappable++;
      continue;
    }

    const existingByLegacy = await db.batchEnrollment.findFirst({
      where: {
        tenantId: ie.tenantId,
        legacySourceType: 'INSTITUTE_ENROLLMENT',
        legacySourceId: ie.id,
      },
      select: { id: true },
    });
    if (existingByLegacy) {
      result.enrollmentsSkippedExisting++;
      continue;
    }

    if (mappedStatus === BatchEnrollmentStatus.ACTIVE) {
      const existingActive = await db.batchEnrollment.findFirst({
        where: {
          tenantId: ie.tenantId,
          batchId: ie.batchId,
          studentId: ie.studentId,
          status: BatchEnrollmentStatus.ACTIVE,
        },
        select: { id: true },
      });
      if (existingActive) {
        result.enrollmentsSkippedExisting++;
        continue;
      }
    }

    if (!dryRun) {
      await db.batchEnrollment.create({
        data: {
          tenantId: ie.tenantId,
          branchId: ie.rel_batchId.branchId,
          batchId: ie.batchId,
          studentId: ie.studentId,
          status: mappedStatus,
          enrolledAt: ie.createdAt,
          completedAt: mappedStatus === BatchEnrollmentStatus.COMPLETED ? ie.updatedAt : null,
          cancelledAt: mappedStatus === BatchEnrollmentStatus.CANCELLED ? ie.updatedAt : null,
          pausedAt: mappedStatus === BatchEnrollmentStatus.PAUSED ? ie.updatedAt : null,
          legacySourceType: 'INSTITUTE_ENROLLMENT',
          legacySourceId: ie.id,
          notes: 'Migrated from historical InstituteEnrollment',
        },
      });
    }
    result.enrollmentsMigrated++;
  }

  // 2. Safely migrate AttendanceRecord rows linked to Booking + ClassSessionInstance
  const legacyAttendance = await db.attendanceRecord.findMany({
    where: tenantFilter,
    include: {
      booking: {
        include: {
          session: { select: { id: true, batchId: true } },
        },
      },
    },
    orderBy: { checkedInAt: 'asc' },
  });

  for (const ar of legacyAttendance) {
    const booking = ar.booking;
    const session = booking?.session;
    if (!booking || !session) {
      result.attendanceSkippedUnmappable++;
      continue;
    }

    const existing = await db.sessionAttendance.findFirst({
      where: {
        OR: [
          { legacyAttendanceRecordId: ar.id },
          { sessionInstanceId: session.id, studentId: booking.studentId },
        ],
      },
      select: { id: true },
    });
    if (existing) {
      result.attendanceSkippedExisting++;
      continue;
    }

    const matchingEnrollment = session.batchId
      ? await db.batchEnrollment.findFirst({
          where: {
            tenantId: ar.tenantId,
            batchId: session.batchId,
            studentId: booking.studentId,
          },
          orderBy: { enrolledAt: 'desc' },
          select: { id: true },
        })
      : null;

    if (!dryRun) {
      await db.sessionAttendance.create({
        data: {
          tenantId: ar.tenantId,
          sessionInstanceId: session.id,
          batchEnrollmentId: matchingEnrollment?.id ?? null,
          studentId: booking.studentId,
          status: SessionAttendanceStatus.PRESENT,
          source: SessionAttendanceSource.LEGACY_MIGRATION,
          recordedAt: ar.checkedInAt,
          recordedByUserId: ar.checkedInByUserId,
          notes: ar.notes ?? 'Migrated from historical Booking AttendanceRecord',
          legacyAttendanceRecordId: ar.id,
          legacyBookingId: booking.id,
        },
      });
    }
    result.attendanceMigrated++;
  }

  // 3. Count ambiguous standalone bookings that remain preserved untouched in legacy Booking table
  result.ambiguousBookingsPreserved = await db.booking.count({
    where: {
      ...tenantFilter,
      attendance: null,
    },
  });

  return result;
}

const isDirectExecution =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1]?.includes('backfill-v2-enrollment-attendance');

if (isDirectExecution) {
  const dryRun = process.argv.includes('--dry-run');
  backfillV2EnrollmentsAndAttendance(defaultPrisma, { dryRun })
    .then((summary) => {
      console.log('YogaOS V2 Historical Backfill Summary:', JSON.stringify(summary, null, 2));
      process.exit(0);
    })
    .catch((err) => {
      console.error('Backfill failed:', err);
      process.exit(1);
    });
}
