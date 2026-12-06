import type {
  StudentTrackedBooking,
  StudentTrackingOutcome,
  StudentTrackingSummary,
} from '@yogaos/contracts';

export function classifyBookingOutcome(
  booking: {
    status: string;
    session: {
      status: string;
      startTimestamp: Date;
      endTimestamp: Date;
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

  if (booking.status === 'ATTENDED') {
    return { outcome: 'ATTEMPTED', missReason: null, isLiveNow };
  }

  if (booking.status === 'CANCELLED' || isSessionCancelled) {
    return { outcome: 'CANCELLED', missReason: null, isLiveNow: false };
  }

  if (booking.status === 'NO_SHOW') {
    return { outcome: 'MISSED', missReason: 'Marked No-Show by studio', isLiveNow: false };
  }

  if (booking.status === 'LATE_CANCEL') {
    return { outcome: 'MISSED', missReason: 'Late cancellation', isLiveNow: false };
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
    attendance?: {
      checkedInAt: Date;
      checkInMethod: string;
    } | null;
    session: {
      sessionDate: Date;
      startTimestamp: Date;
      endTimestamp: Date;
      status: string;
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
  // Sort chronologically ascending for accurate streak computation
  const sortedAsc = [...bookings].sort(
    (a, b) => a.session.startTimestamp.getTime() - b.session.startTimestamp.getTime()
  );

  let attendedCount = 0;
  let missedCount = 0;
  let upcomingCount = 0;
  let cancelledCount = 0;
  let bestStreak = 0;
  let runningStreak = 0;

  const settledOutcomes: Array<'ATTEMPTED' | 'MISSED'> = [];
  const recordsAsc: StudentTrackedBooking[] = [];

  for (const b of sortedAsc) {
    const { outcome, missReason, isLiveNow } = classifyBookingOutcome(b, now);

    if (outcome === 'ATTEMPTED') {
      attendedCount += 1;
      runningStreak += 1;
      if (runningStreak > bestStreak) bestStreak = runningStreak;
      settledOutcomes.push('ATTEMPTED');
    } else if (outcome === 'MISSED') {
      missedCount += 1;
      runningStreak = 0;
      settledOutcomes.push('MISSED');
    } else if (outcome === 'UPCOMING') {
      upcomingCount += 1;
    } else {
      cancelledCount += 1;
    }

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
      trackingOutcome: outcome,
      missReason,
      isLiveNow,
      checkedInAt: b.attendance?.checkedInAt?.toISOString() ?? null,
      checkInMethod: b.attendance?.checkInMethod ?? null,
      meetingUrl: b.session.meetingUrl ?? null,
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

  const settledTotal = attendedCount + missedCount;
  const attendanceRate =
    settledTotal > 0 ? Math.round((attendedCount / settledTotal) * 100) : 0;

  return {
    tracking: {
      currentStreak,
      bestStreak,
      attendedCount,
      missedCount,
      upcomingCount,
      cancelledCount,
      totalScheduledCount: attendedCount + missedCount + upcomingCount,
      attendanceRate,
    },
    // Most recent first for UI display
    records: recordsAsc.reverse(),
  };
}
