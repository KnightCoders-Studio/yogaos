import { serializableTransaction } from '../../common/utils/serializable-transaction.js';
import {
  prisma,
  Prisma,
  BookingStatus,
  BookingSource,
  MembershipStatus,
} from '@yogaos/database';
import { classAttendanceModes, type ClassAttendanceMode } from '@yogaos/contracts';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function formatBatchScheduleLabel(
  batch?: {
    daysOfWeek?: number[] | null;
    startTime?: string | null;
    endTime?: string | null;
  } | null
): string | null {
  if (!batch) return null;
  const days = (batch.daysOfWeek || [])
    .filter((d) => d >= 0 && d <= 6)
    .map((d) => DAY_NAMES[d])
    .join(', ');
  const timeRange =
    batch.startTime && batch.endTime ? `${batch.startTime} - ${batch.endTime}` : batch.startTime || '';
  if (days && timeRange) return `${days} • ${timeRange}`;
  return days || timeRange || null;
}

export function normalizeYogaTopics(topics?: string[] | null): string[] {
  if (!topics || topics.length === 0) return [];
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const raw of topics) {
    const item = raw.trim();
    if (!item) continue;
    const key = item.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      cleaned.push(item);
    }
  }
  return cleaned;
}

export function mapPlanCourseMetadata(plan: any) {
  const classType = plan.batch?.classType;
  const resolvedStyle =
    plan.yogaStyle?.trim() || classType?.category || classType?.name || null;
  const customTopics = normalizeYogaTopics(plan.includedYogaTopics);
  const includedYogaTopics =
    customTopics.length > 0
      ? customTopics
      : classType?.name
      ? [classType.name, ...(classType.category && classType.category !== classType.name ? [classType.category] : [])]
      : [];

  return {
    batchId: plan.batchId ?? null,
    attendanceMode: plan.attendanceMode ?? (plan.batch?.deliveryMode === 'HYBRID' ? null : plan.batch?.deliveryMode) ?? null,
    batchName: plan.batch?.name || null,
    batchScheduleLabel: formatBatchScheduleLabel(plan.batch),
    autoEnrollClasses: Boolean(plan.autoEnrollClasses),
    yogaStyle: resolvedStyle,
    imageUrl: plan.imageUrl?.trim() || null,
    includedYogaTopics,
    classTypeName: classType?.name || null,
    courseLevel: classType?.level || null,
    instructorName: plan.batch?.instructor?.fullName || null,
  };
}

type DbClient = Prisma.TransactionClient | typeof prisma;
export const MEMBERSHIP_FREEZE_CANCELLATION = 'Membership frozen';

async function upsertAutoBookingForSession(
  db: DbClient,
  params: {
    tenantId: string;
    studentId: string;
    membershipId: string;
    sessionId: string;
    capacity: number;
    attendanceMode: ClassAttendanceMode;
    planName: string;
  }
): Promise<boolean> {
  const existing = await db.booking.findUnique({
    where: {
      tenantId_sessionInstanceId_studentId: {
        tenantId: params.tenantId,
        sessionInstanceId: params.sessionId,
        studentId: params.studentId,
      },
    },
    select: { id: true, status: true, studentMembershipId: true, cancellationReason: true },
  });

  if (existing && !(existing.status === BookingStatus.CANCELLED &&
      existing.studentMembershipId === params.membershipId &&
      existing.cancellationReason === MEMBERSHIP_FREEZE_CANCELLATION)) {
    return false;
  }

  const waiting = await db.waitlistEntry.count({
    where: { tenantId: params.tenantId, sessionInstanceId: params.sessionId, status: 'WAITING' },
  });
  if (waiting > 0) return false;

  const activeBookingsCount = await db.booking.count({
    where: {
      tenantId: params.tenantId,
      sessionInstanceId: params.sessionId,
      status: { in: [BookingStatus.BOOKED, BookingStatus.ATTENDED] },
    },
  });

  if (activeBookingsCount >= params.capacity) {
    return false;
  }

  await db.booking.upsert({
    where: {
      tenantId_sessionInstanceId_studentId: {
        tenantId: params.tenantId,
        sessionInstanceId: params.sessionId,
        studentId: params.studentId,
      },
    },
    create: {
      tenantId: params.tenantId,
      sessionInstanceId: params.sessionId,
      studentId: params.studentId,
      status: BookingStatus.BOOKED,
      attendanceMode: params.attendanceMode,
      source: BookingSource.ONLINE,
      studentMembershipId: params.membershipId,
      isPassCreditDeducted: false,
      notes: `Auto-enrolled via package: ${params.planName}`,
    },
    update: {
      status: BookingStatus.BOOKED,
      attendanceMode: params.attendanceMode,
      source: BookingSource.ONLINE,
      studentMembershipId: params.membershipId,
      isPassCreditDeducted: false,
      cancelledAt: null,
      cancellationReason: null,
      notes: `Auto-enrolled via package: ${params.planName}`,
    },
  });

  return true;
}

/**
 * Auto-enrolls a student with an active Course Package into all upcoming
 * sessions of the linked batch within [startDate, expiryDate].
 */
export async function autoEnrollMembershipInBatchSessions(
  db: DbClient,
  params: {
    tenantId: string;
    studentId: string;
    membershipId: string;
    batchId: string;
    startDate: Date;
    expiryDate: Date;
    planName: string;
    sessionIds?: string[];
  }
): Promise<{ enrolledCount: number }> {
  const membership = await db.studentMembership.findFirst({
    where: {
      id: params.membershipId, tenantId: params.tenantId, studentId: params.studentId,
      status: 'ACTIVE', deletedAt: null, autoEnrollSnapshot: true, batchIdSnapshot: params.batchId,
      planTypeSnapshot: { in: ['COURSE_PACKAGE', 'TIME_UNLIMITED'] },
      student: { status: 'ACTIVE', deletedAt: null },
    },
    select: { homeBranchId: true, isMultiBranchSnapshot: true, startDate: true, expiryDate: true, attendanceModeSnapshot: true },
  });
  if (!membership || (!membership.isMultiBranchSnapshot && !membership.homeBranchId)) {
    return { enrolledCount: 0 };
  }

  const sessions = await db.classSessionInstance.findMany({
    where: {
      tenantId: params.tenantId,
      batchId: params.batchId,
      ...(params.sessionIds ? { id: { in: params.sessionIds } } : {}),
      status: 'SCHEDULED',
      branch: { isActive: true, deletedAt: null },
      ...(membership.isMultiBranchSnapshot ? {} : { branchId: membership.homeBranchId! }),
      startTimestamp: {
        gte: new Date(Math.max(membership.startDate.getTime(), Date.now())),
        lte: membership.expiryDate,
      },
    },
    select: {
      id: true,
      capacity: true,
      deliveryMode: true,
    },
    orderBy: { startTimestamp: 'asc' },
  });

  let enrolledCount = 0;
  for (const session of sessions) {
    const [attendanceMode] = classAttendanceModes(session.deliveryMode, membership.attendanceModeSnapshot);
    if (!attendanceMode) continue;
    const enrolled = await upsertAutoBookingForSession(db, {
      tenantId: params.tenantId,
      studentId: params.studentId,
      membershipId: params.membershipId,
      sessionId: session.id,
      capacity: session.capacity,
      attendanceMode,
      planName: params.planName,
    });
    if (enrolled) enrolledCount++;
  }

  return { enrolledCount };
}

/**
 * When new recurring sessions are generated for a batch, auto-enroll any active
 * Course Package subscribers whose validity covers each session date.
 */
export async function autoEnrollNewBatchSessionsForMemberships(
  tenantId: string,
  batchId: string,
  sessionIds: string[]
): Promise<{ enrolledCount: number }> {
  if (sessionIds.length === 0) return { enrolledCount: 0 };

  const now = new Date();
  const activeMemberships = await prisma.studentMembership.findMany({
    where: {
      tenantId,
      batchIdSnapshot: batchId,
      autoEnrollSnapshot: true,
      status: MembershipStatus.ACTIVE,
      deletedAt: null,
      expiryDate: { gte: now },
    },
    orderBy: [{ startDate: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      studentId: true,
      planNameSnapshot: true,
      startDate: true,
      expiryDate: true,
    },
  });

  let enrolledCount = 0;
  for (const membership of activeMemberships) {
    try {
      const result = await serializableTransaction((tx) => autoEnrollMembershipInBatchSessions(tx, {
        tenantId,
        studentId: membership.studentId,
        membershipId: membership.id,
        batchId,
        startDate: membership.startDate,
        expiryDate: membership.expiryDate,
        planName: membership.planNameSnapshot,
        sessionIds,
      }));
      enrolledCount += result.enrolledCount;
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) ||
          !['P2002', 'P2034'].includes(error.code)) throw error;
    }
  }

  return { enrolledCount };
}
