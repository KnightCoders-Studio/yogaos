import {
  prisma,
  Prisma,
  BookingStatus,
  BookingSource,
  DeliveryMode,
  MembershipStatus,
} from '@yogaos/database';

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

async function upsertAutoBookingForSession(
  db: DbClient,
  params: {
    tenantId: string;
    studentId: string;
    membershipId: string;
    sessionId: string;
    capacity: number;
    deliveryMode: DeliveryMode;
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
    select: { id: true, status: true },
  });

  if (
    existing &&
    (existing.status === BookingStatus.BOOKED || existing.status === BookingStatus.ATTENDED)
  ) {
    return false;
  }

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

  const attendanceMode: DeliveryMode =
    params.deliveryMode === DeliveryMode.ONLINE ? DeliveryMode.ONLINE : DeliveryMode.OFFLINE;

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
      attendanceMode,
      source: BookingSource.ONLINE,
      studentMembershipId: params.membershipId,
      isPassCreditDeducted: false,
      notes: `Auto-enrolled via package: ${params.planName}`,
    },
    update: {
      status: BookingStatus.BOOKED,
      attendanceMode,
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
  }
): Promise<{ enrolledCount: number }> {
  const windowStart = new Date(
    Math.max(params.startDate.getTime(), Date.now() - 60 * 60 * 1000)
  );

  const sessions = await db.classSessionInstance.findMany({
    where: {
      tenantId: params.tenantId,
      batchId: params.batchId,
      status: { in: ['SCHEDULED', 'IN_PROGRESS'] },
      startTimestamp: {
        gte: windowStart,
        lte: params.expiryDate,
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
    const enrolled = await upsertAutoBookingForSession(db, {
      tenantId: params.tenantId,
      studentId: params.studentId,
      membershipId: params.membershipId,
      sessionId: session.id,
      capacity: session.capacity,
      deliveryMode: session.deliveryMode,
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
    select: {
      id: true,
      studentId: true,
      planNameSnapshot: true,
      startDate: true,
      expiryDate: true,
    },
  });

  if (activeMemberships.length === 0) return { enrolledCount: 0 };

  const sessions = await prisma.classSessionInstance.findMany({
    where: {
      tenantId,
      id: { in: sessionIds },
      status: { in: ['SCHEDULED', 'IN_PROGRESS'] },
    },
    select: {
      id: true,
      capacity: true,
      deliveryMode: true,
      startTimestamp: true,
    },
    orderBy: { startTimestamp: 'asc' },
  });

  let enrolledCount = 0;
  for (const membership of activeMemberships) {
    for (const session of sessions) {
      if (
        session.startTimestamp < membership.startDate ||
        session.startTimestamp > membership.expiryDate
      ) {
        continue;
      }
      const enrolled = await upsertAutoBookingForSession(prisma, {
        tenantId,
        studentId: membership.studentId,
        membershipId: membership.id,
        sessionId: session.id,
        capacity: session.capacity,
        deliveryMode: session.deliveryMode,
        planName: membership.planNameSnapshot,
      });
      if (enrolled) enrolledCount++;
    }
  }

  return { enrolledCount };
}
