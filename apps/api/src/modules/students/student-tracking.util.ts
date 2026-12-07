import type {
  StudentTrackedBooking,
  StudentTrackingOutcome,
  StudentTrackingSummary,
} from '@yogaos/contracts';

export function resolveLiveRoomUrl(
  sessionId: string,
  deliveryMode?: string | null,
  meetingUrl?: string | null
): string | null {
  if (meetingUrl && meetingUrl.trim()) {
    return meetingUrl.trim();
  }
  if (deliveryMode === 'ONLINE' || deliveryMode === 'HYBRID') {
    return `https://meet.jit.si/YogaOS-${sessionId}`;
  }
  return null;
}

export function classifyBookingOutcome(
  booking: {
    status: string;
    attendanceMode?: string | null;
    attendance?: {
      completionStatus?: string | null;
      checkedOutAt?: Date | null;
      attendedMinutes?: number | null;
    } | null;
    session: {
      status: string;
      startTimestamp: Date;
      endTimestamp: Date;
      deliveryMode?: string | null;
    };
  },
  now: Date = new Date()
): { outcome: StudentTrackingOutcome; missReason: string | null; isLiveNow: boolean } {
  const isSessionCancelled = booking.session.status === 'CANCELLED';
  const isLiveNow =
    !isSessionCancelled &&
    booking.status !== 'CANCELLED' &&
    booking.status !== 'LATE_CANCEL' &&
    booking.session.status !== 'COMPLETED' &&
    now >= booking.session.startTimestamp &&
    now <= booking.session.endTimestamp;

  if (booking.status === 'CANCELLED' || isSessionCancelled) {
    return { outcome: 'CANCELLED', missReason: null, isLiveNow: false };
  }

  if (booking.status === 'NO_SHOW') {
    return { outcome: 'MISSED', missReason: 'Marked No-Show by studio', isLiveNow: false };
  }

  if (booking.status === 'LATE_CANCEL') {
    return { outcome: 'MISSED', missReason: 'Late cancellation', isLiveNow: false };
  }

  if (booking.status === 'ATTENDED') {
    const comp = booking.attendance?.completionStatus;
    const totalMins = Math.max(
      1,
      Math.round(
        (booking.session.endTimestamp.getTime() - booking.session.startTimestamp.getTime()) / 60000
      )
    );
    const attendedMins = booking.attendance?.attendedMinutes ?? 0;

    if (comp === 'LEFT_EARLY') {
      return {
        outcome: 'LEFT_EARLY',
        missReason: `Checked out early (${attendedMins} / ${totalMins} mins)`,
        isLiveNow,
      };
    }

    if (comp === 'IN_PROGRESS') {
      if (now <= booking.session.endTimestamp && booking.session.status !== 'COMPLETED') {
        return { outcome: 'IN_PROGRESS', missReason: null, isLiveNow };
      }
      // Class has already finished without check-out completion
      return {
        outcome: 'LEFT_EARLY',
        missReason: 'Checked in, did not complete / check out by class end',
        isLiveNow: false,
      };
    }

    return { outcome: 'ATTEMPTED', missReason: null, isLiveNow };
  }

  // Remaining status is BOOKED
  if (booking.session.status === 'COMPLETED' || booking.session.endTimestamp < now) {
    return {
      outcome: 'MISSED',
      missReason: 'Scheduled class ended without check-in',
      isLiveNow: false,
    };
  }

  return { outcome: 'UPCOMING', missReason: null, isLiveNow };
}

export function computeStudentTracking(
  bookings: Array<{
    id: string;
    sessionInstanceId: string;
    joinToken: string;
    status: string;
    attendanceMode?: string | null;
    attendance?: {
      checkedInAt: Date;
      checkedOutAt?: Date | null;
      attendedMinutes?: number;
      completionStatus?: string;
      checkInMethod: string;
    } | null;
    session: {
      id?: string;
      sessionDate: Date;
      startTimestamp: Date;
      endTimestamp: Date;
      status: string;
      deliveryMode?: string;
      dropInPrice?: any;
      meetingUrl: string | null;
      classType: { name: string };
      branch: { name: string };
      room: { name: string };
      instructor: { fullName: string };
    };
  }>,
  now: Date = new Date()
): {
  tracking: StudentTrackingSummary;
  records: StudentTrackedBooking[];
} {
  const sortedAsc = [...bookings].sort(
    (a, b) => a.session.startTimestamp.getTime() - b.session.startTimestamp.getTime()
  );

  let attendedCount = 0;
  let inProgressCount = 0;
  let leftEarlyCount = 0;
  let missedCount = 0;
  let upcomingCount = 0;
  let cancelledCount = 0;
  let bestStreak = 0;
  let runningStreak = 0;

  const settledOutcomes: Array<'ATTEMPTED' | 'MISSED' | 'LEFT_EARLY'> = [];
  const recordsAsc: StudentTrackedBooking[] = [];

  for (const b of sortedAsc) {
    const { outcome, missReason, isLiveNow } = classifyBookingOutcome(b, now);

    if (outcome === 'ATTEMPTED') {
      attendedCount += 1;
      runningStreak += 1;
      if (runningStreak > bestStreak) bestStreak = runningStreak;
      settledOutcomes.push('ATTEMPTED');
    } else if (outcome === 'LEFT_EARLY') {
      leftEarlyCount += 1;
      runningStreak = 0;
      settledOutcomes.push('LEFT_EARLY');
    } else if (outcome === 'MISSED') {
      missedCount += 1;
      runningStreak = 0;
      settledOutcomes.push('MISSED');
    } else if (outcome === 'IN_PROGRESS') {
      inProgressCount += 1;
    } else if (outcome === 'UPCOMING') {
      upcomingCount += 1;
    } else {
      cancelledCount += 1;
    }

    const deliveryMode = (b.session.deliveryMode as any) || 'OFFLINE';
    const attendanceMode =
      (b.attendanceMode as any) ||
      (deliveryMode === 'ONLINE' ? 'ONLINE' : 'OFFLINE');

    recordsAsc.push({
      bookingId: b.id,
      sessionInstanceId: b.sessionInstanceId,
      joinToken: b.joinToken,
      className: b.session.classType.name,
      branchName: b.session.branch.name,
      roomName: b.session.room.name,
      instructorName: b.session.instructor.fullName,
      sessionDate: b.session.sessionDate.toISOString().slice(0, 10),
      startTimestamp: b.session.startTimestamp.toISOString(),
      endTimestamp: b.session.endTimestamp.toISOString(),
      sessionStatus: b.session.status,
      bookingStatus: b.status,
      deliveryMode,
      attendanceMode,
      dropInPrice:
        b.session.dropInPrice !== null && b.session.dropInPrice !== undefined
          ? Number(b.session.dropInPrice)
          : null,
      trackingOutcome: outcome,
      missReason,
      isLiveNow,
      checkedInAt: b.attendance?.checkedInAt?.toISOString() ?? null,
      checkedOutAt: b.attendance?.checkedOutAt?.toISOString() ?? null,
      attendedMinutes: b.attendance?.attendedMinutes ?? 0,
      completionStatus: b.attendance?.completionStatus ?? null,
      checkInMethod: b.attendance?.checkInMethod ?? null,
      meetingUrl: b.session.meetingUrl ?? null,
      liveRoomUrl: resolveLiveRoomUrl(
        b.sessionInstanceId,
        deliveryMode,
        b.session.meetingUrl
      ),
    });
  }

  let currentStreak = 0;
  for (let i = settledOutcomes.length - 1; i >= 0; i -= 1) {
    if (settledOutcomes[i] === 'ATTEMPTED') {
      currentStreak += 1;
    } else {
      break;
    }
  }

  const settledTotal = attendedCount + leftEarlyCount + missedCount;
  const attendanceRate =
    settledTotal > 0 ? Math.round((attendedCount / settledTotal) * 100) : 0;

  return {
    tracking: {
      currentStreak,
      bestStreak,
      attendedCount,
      inProgressCount,
      leftEarlyCount,
      missedCount,
      upcomingCount,
      cancelledCount,
      totalScheduledCount:
        attendedCount + inProgressCount + leftEarlyCount + missedCount + upcomingCount,
      attendanceRate,
    },
    records: recordsAsc.reverse(),
  };
}
