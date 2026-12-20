import { serializableTransaction } from '../../common/utils/serializable-transaction.js';
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import {
  prisma,
  BookingStatus,
  CheckInMethod,
  DeliveryMode,
  AttendanceCompletionStatus,
} from '@yogaos/database';
import {
  MarkAttendanceRequest,
  CheckOutAttendanceRequest,
  AttendanceRecordDetails,
  SessionRoster,
  BookingDetails,
  WaitlistEntryDetails,
} from '@yogaos/contracts';
import { AuditService } from '../../common/services/audit.service.js';
import { CreditLedgerService } from '../student-plans/credit-ledger.service.js';
import { classifyBookingOutcome } from '../students/student-tracking.util.js';
import { ATTENDANCE_GRACE_MS, onlineClassIsOpen, studioCheckInIsOpen } from '../../common/security/class-pass-policy.js';
import {
  BranchScopeContext,
  assertSessionAccess,
} from '../../common/utils/branch-scope.util.js';

@Injectable()
export class AttendanceService {
  private readonly creditLedger: CreditLedgerService;

  constructor(
    private readonly audit: AuditService,
    creditLedgerService?: CreditLedgerService
  ) {
    this.creditLedger = creditLedgerService ?? new CreditLedgerService(audit);
  }

  async markAttendance(
    tenantId: string,
    bookingId: string,
    data: MarkAttendanceRequest,
    userId: string,
    branchScope?: BranchScopeContext,
    onlineParticipantVerified = false,
  ): Promise<AttendanceRecordDetails> {
    const booking = await prisma.booking.findFirst({
      where: { id: bookingId, tenantId },
      include: {
        session: true,
        attendance: true,
      },
    });

    if (!booking) {
      throw new NotFoundException(`Booking with ID ${bookingId} not found`);
    }

    assertSessionAccess(booking.session, branchScope);

    if (booking.session.status === 'CANCELLED') {
      throw new BadRequestException('Cannot mark attendance for a cancelled session');
    }

    const targetStatus = data.status as BookingStatus;
    const checkInMethod = (data.checkInMethod as CheckInMethod) || CheckInMethod.FRONT_DESK_ROSTER;
    const resolvedAttendanceMode = booking.attendanceMode;
    const now = new Date();
    if (targetStatus === 'NO_SHOW' && now.getTime() < booking.session.endTimestamp.getTime() + ATTENDANCE_GRACE_MS) {
      throw new BadRequestException('No-shows can be finalized 15 minutes after a class ends');
    }
    if (data.attendanceMode && data.attendanceMode !== resolvedAttendanceMode) {
      throw new BadRequestException('Attendance mode must match the booking');
    }
    if (checkInMethod === CheckInMethod.ONLINE_TOKEN && !onlineParticipantVerified) {
      throw new BadRequestException('Online presence must be verified by the video classroom');
    }
    if (targetStatus === 'ATTENDED') {
      if (booking.status === 'CANCELLED' || booking.status === 'LATE_CANCEL') {
        throw new BadRequestException('The booking has been cancelled');
      }
      if (checkInMethod === CheckInMethod.MANUAL_OVERRIDE) {
        if (now < booking.session.endTimestamp) throw new BadRequestException('Attendance corrections are for finished classes only');
        if (!data.notes?.trim()) throw new BadRequestException('Enter a reason for the attendance correction');
      } else if (resolvedAttendanceMode === 'ONLINE') {
        if (!onlineParticipantVerified || !onlineClassIsOpen(booking.session, now)) {
          throw new BadRequestException('Online check-in requires a connection during the scheduled class');
        }
      } else if (booking.session.deliveryMode === 'ONLINE' || !studioCheckInIsOpen(booking.session, now)) {
        throw new BadRequestException('Studio check-in opens 15 minutes before the class and closes at class end');
      }
    }
    const totalSessionMinutes = Math.max(
      1,
      Math.round((booking.session.endTimestamp.getTime() - booking.session.startTimestamp.getTime()) / 60000)
    );
    const hasSessionEnded = now >= booking.session.endTimestamp || booking.session.status === 'COMPLETED';
    const initialCompletion = hasSessionEnded
      ? AttendanceCompletionStatus.COMPLETED
      : AttendanceCompletionStatus.IN_PROGRESS;

    const record = await serializableTransaction(async (tx) => {
      const current=await tx.booking.findFirst({where:{id:booking.id,tenantId}});
      if(!current||current.status!==booking.status||current.isPassCreditDeducted!==booking.isPassCreditDeducted)throw new BadRequestException('Booking changed. Refresh and retry.');
      // 1. Handle Pass Credit Deduction / Refund
      let creditDeducted = booking.isPassCreditDeducted;
      if (targetStatus === BookingStatus.ATTENDED) {
        if (booking.studentMembershipId && !booking.isPassCreditDeducted) {
          const redemption=await this.creditLedger.redeemCredit(
            tx,
            tenantId,
            booking.studentMembershipId,
            booking.id,
            userId
          );
          creditDeducted = redemption.remainingCredits!==null;
        }
      } else if (targetStatus === BookingStatus.LATE_CANCEL) {
        if (booking.studentMembershipId && booking.isPassCreditDeducted) {
          await this.creditLedger.refundCredit(
            tx,
            tenantId,
            booking.studentMembershipId,
            booking.id,
            userId,
            'Late cancel credit restore'
          );
          creditDeducted = false;
        }
      }

      // 2. Update Booking status & mode
      await tx.booking.update({
        where: { id: booking.id },
        data: {
          status: targetStatus,
          attendanceMode: resolvedAttendanceMode,
          isPassCreditDeducted: creditDeducted,
        },
      });

      // 3. Handle AttendanceRecord
      if (targetStatus === BookingStatus.ATTENDED) {
        const attendanceRecord = await tx.attendanceRecord.upsert({
          where: { bookingId: booking.id },
          create: {
            tenantId,
            bookingId: booking.id,
            attendanceMode: resolvedAttendanceMode,
            checkedInAt: now,
            checkedOutAt: hasSessionEnded ? now : null,
            lastHeartbeatAt: now,
            attendedMinutes: hasSessionEnded ? totalSessionMinutes : 0,
            completionStatus: initialCompletion,
            checkedInByUserId: userId,
            checkInMethod,
            notes: data.notes ?? null,
          },
          update: {
            attendanceMode: resolvedAttendanceMode,
            checkedInAt: booking.attendance?.checkedInAt ?? now,
            lastHeartbeatAt: now,
            completionStatus: booking.attendance?.completionStatus ?? initialCompletion,
            checkedInByUserId: userId,
            checkInMethod,
            notes: data.notes !== undefined ? data.notes : undefined,
          },
          include: {
            checkedInByUser: { select: { fullName: true } },
          },
        });
        return attendanceRecord;
      } else {
        if (booking.attendance) {
          await tx.attendanceRecord.delete({
            where: { bookingId: booking.id },
          });
        }
        return null;
      }
    });

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { fullName: true },
    });

    const action =
      targetStatus === BookingStatus.ATTENDED
        ? 'ATTENDANCE_CHECKED_IN'
        : targetStatus === BookingStatus.BOOKED
        ? 'ATTENDANCE_CORRECTED'
        : 'ATTENDANCE_STATUS_UPDATED';

    await this.audit.log({
      tenantId,
      userId,
      action,
      resourceType: 'AttendanceRecord',
      resourceId: record?.id || booking.id,
      details: {
        bookingId: booking.id,
        sessionInstanceId: booking.sessionInstanceId,
        studentId: booking.studentId,
        newStatus: targetStatus,
        previousStatus: booking.status,
      },
    });

    return {
      id: record?.id || booking.id,
      tenantId,
      bookingId: booking.id,
      status: targetStatus,
      attendanceMode: record?.attendanceMode ?? resolvedAttendanceMode,
      checkedInAt: record ? record.checkedInAt.toISOString() : new Date().toISOString(),
      checkedOutAt: record?.checkedOutAt ? record.checkedOutAt.toISOString() : null,
      attendedMinutes: record?.attendedMinutes ?? 0,
      completionStatus: record?.completionStatus ?? initialCompletion,
      checkedInByUserId: userId,
      checkedInByUserName: user?.fullName || 'Staff User',
      checkInMethod,
      notes: data.notes ?? null,
      createdAt: record ? record.createdAt.toISOString() : new Date().toISOString(),
      updatedAt: record ? record.updatedAt.toISOString() : new Date().toISOString(),
    };
  }

  async checkOutAttendance(
    tenantId: string,
    bookingId: string,
    userId: string,
    data: CheckOutAttendanceRequest = {},
    branchScope?: BranchScopeContext
  ): Promise<AttendanceRecordDetails> {
    const booking = await prisma.booking.findFirst({
      where: { id: bookingId, tenantId },
      include: {
        session: true,
        attendance: {
          include: {
            checkedInByUser: { select: { fullName: true } },
          },
        },
      },
    });

    if (!booking || !booking.attendance) {
      throw new BadRequestException('Student must check in before checking out.');
    }

    assertSessionAccess(booking.session, branchScope);

    const now = new Date();
    if (booking.attendance.checkedOutAt) throw new BadRequestException('Attendance already checked out');
    if (booking.session.status === 'CANCELLED' || !['ATTENDED', 'BOOKED'].includes(booking.status)) {
      throw new BadRequestException('This booking is no longer eligible for check-out');
    }
    const onlinePass=booking.attendance.checkInMethod===CheckInMethod.ONLINE_TOKEN;
    if (!onlinePass && now.getTime() >= booking.session.endTimestamp.getTime() + ATTENDANCE_GRACE_MS) {
      throw new BadRequestException('Studio check-out has closed. Ask staff to review the attendance record.');
    }
    const durationMs = booking.session.endTimestamp.getTime() - booking.session.startTimestamp.getTime();
    const attendedMs = onlinePass ? booking.attendance.heartbeatSeconds * 1000 : Math.max(0,
      Math.min(now.getTime(), booking.session.endTimestamp.getTime()) -
      Math.max(booking.attendance.checkedInAt.getTime(), booking.session.startTimestamp.getTime()));
    const attendedMinutes = Math.floor(attendedMs / 60000);
    const completionStatus =
      attendedMs >= durationMs * 0.75
        ? AttendanceCompletionStatus.COMPLETED
        : AttendanceCompletionStatus.LEFT_EARLY;

    const result = await prisma.attendanceRecord.updateMany({
      where: { id: booking.attendance.id, checkedOutAt: null, lastHeartbeatAt: booking.attendance.lastHeartbeatAt },
      data: {
        checkedOutAt: onlinePass && now > booking.session.endTimestamp ? booking.session.endTimestamp : now,
        lastHeartbeatAt: now,
        attendedMinutes,
        completionStatus,
        notes: data.notes !== undefined ? data.notes : booking.attendance.notes,
      },
    });
    if (!result.count) throw new ConflictException('Attendance changed. Refresh and try again.');
    const updated = await prisma.attendanceRecord.findUniqueOrThrow({
      where: { id: booking.attendance.id },
      include: { checkedInByUser: { select: { fullName: true } } },
    });

    await this.audit.log({
      tenantId,
      userId,
      action: 'ATTENDANCE_CHECKED_OUT',
      resourceType: 'AttendanceRecord',
      resourceId: updated.id,
      details: {
        bookingId: booking.id,
        attendedMinutes,
        completionStatus,
      },
    });

    return {
      id: updated.id,
      tenantId,
      bookingId: booking.id,
      status: booking.status,
      attendanceMode: updated.attendanceMode,
      checkedInAt: updated.checkedInAt.toISOString(),
      checkedOutAt: updated.checkedOutAt ? updated.checkedOutAt.toISOString() : null,
      attendedMinutes: updated.attendedMinutes,
      completionStatus: updated.completionStatus,
      checkedInByUserId: updated.checkedInByUserId,
      checkedInByUserName: updated.checkedInByUser?.fullName || 'Staff User',
      checkInMethod: updated.checkInMethod,
      notes: updated.notes ?? null,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  async completeSessionAttendance(
    tenantId: string,
    sessionId: string,
    userId: string,
    branchScope?: BranchScopeContext
  ): Promise<{ completedCount: number }> {
    const session = await prisma.classSessionInstance.findFirst({
      where: { id: sessionId, tenantId },
      include: {
        bookings: {
          where: { status: BookingStatus.ATTENDED },
          include: { attendance: true },
        },
      },
    });

    if (!session) {
      throw new NotFoundException(`Class session with ID ${sessionId} not found`);
    }

    assertSessionAccess(session, branchScope);

    const now = new Date();
    if (session.status === 'CANCELLED' || now < session.endTimestamp) {
      throw new BadRequestException('Attendance can be finalized after the class ends');
    }
    const totalSessionMins = Math.max(
      1,
      Math.round((session.endTimestamp.getTime() - session.startTimestamp.getTime()) / 60000)
    );

    let completedCount = 0;
    let partialCount = 0;
    for (const b of session.bookings) {
      if (b.attendance && b.attendance.completionStatus === AttendanceCompletionStatus.IN_PROGRESS) {
        const minutes = b.attendance.checkInMethod === CheckInMethod.ONLINE_TOKEN
          ? Math.min(totalSessionMins, Math.floor(b.attendance.heartbeatSeconds / 60))
          : Math.max(0, Math.floor((session.endTimestamp.getTime() -
              Math.max(session.startTimestamp.getTime(), b.attendance.checkedInAt.getTime())) / 60000));
        const completed = minutes >= totalSessionMins * 0.75;
        const updated = await prisma.attendanceRecord.updateMany({
          where: { id: b.attendance.id, completionStatus: AttendanceCompletionStatus.IN_PROGRESS },
          data: {
            checkedOutAt: now,
            lastHeartbeatAt: now,
            attendedMinutes: minutes,
            completionStatus: completed ? AttendanceCompletionStatus.COMPLETED : AttendanceCompletionStatus.LEFT_EARLY,
          },
        });
        if (completed) completedCount += updated.count;
        else partialCount += updated.count;
      }
    }

    await this.audit.log({
      tenantId,
      userId,
      action: 'SESSION_ATTENDANCE_COMPLETED',
      resourceType: 'ClassSessionInstance',
      resourceId: sessionId,
      details: { completedCount, partialCount },
    });

    return { completedCount };
  }

  async getSessionRoster(
    tenantId: string,
    sessionId: string,
    branchScope?: BranchScopeContext
  ): Promise<SessionRoster> {
    const session = await prisma.classSessionInstance.findFirst({
      where: { id: sessionId, tenantId },
      include: {
        classType: { select: { name: true } },
        batch: { select: { name: true } },
        organization: { select: { timezone: true } },
        branch: { select: { name: true } },
        room: { select: { name: true } },
        instructor: { select: { fullName: true } },
        bookings: {
          include: {
            student: {
              include: {
                healthDisclaimer: {
                  select: {
                    injurySummary: true,
                    hasPregnancyAlert: true,
                  },
                },
              },
            },
            attendance: {
              include: {
                checkedInByUser: { select: { fullName: true } },
              },
            },
          },
          orderBy: { bookedAt: 'asc' },
        },
        waitlistEntries: {
          where: { status: 'WAITING' },
          include: {
            student: {
              select: {
                fullName: true,
                mobilePhone: true,
              },
            },
          },
          orderBy: { priorityRank: 'asc' },
        },
      },
    });

    if (!session) {
      throw new NotFoundException(`Class session with ID ${sessionId} not found`);
    }

    assertSessionAccess(session, branchScope);

    const activeBookings = session.bookings.filter(
      (b) => b.status === BookingStatus.BOOKED || b.status === BookingStatus.ATTENDED
    );
    const attendedCount = session.bookings.filter(
      (b) => b.status === BookingStatus.ATTENDED
    ).length;

    const now = new Date();
    const studentIds = Array.from(new Set(session.bookings.map((b) => b.studentId)));
    const studentHistories =
      studentIds.length > 0
        ? await prisma.booking.findMany({
            where: {
              tenantId,
              studentId: { in: studentIds },
              status: { not: BookingStatus.CANCELLED },
            },
            include: {
              attendance: {
                select: {
                  completionStatus: true,
                  checkedOutAt: true,
                  attendedMinutes: true,
                },
              },
              session: {
                select: {
                  status: true,
                  deliveryMode: true,
                  startTimestamp: true,
                  endTimestamp: true,
                },
              },
            },
            orderBy: { session: { startTimestamp: 'asc' } },
          })
        : [];

    const streakByStudent = new Map<string, number>();
    for (const sid of studentIds) {
      const list = studentHistories.filter((h) => h.studentId === sid);
      const settled: Array<'ATTEMPTED' | 'MISSED' | 'LEFT_EARLY'> = [];
      for (const h of list) {
        const { outcome } = classifyBookingOutcome(
          {
            status: h.status,
            attendanceMode: h.attendanceMode,
            attendance: h.attendance,
            session: {
              status: h.session.status,
              deliveryMode: h.session.deliveryMode,
              startTimestamp: h.session.startTimestamp,
              endTimestamp: h.session.endTimestamp,
            },
          },
          now
        );
        if (outcome === 'ATTEMPTED' || outcome === 'MISSED' || outcome === 'LEFT_EARLY') {
          settled.push(outcome);
        }
      }
      let s = 0;
      for (let i = settled.length - 1; i >= 0; i -= 1) {
        if (settled[i] === 'ATTEMPTED') s += 1;
        else break;
      }
      streakByStudent.set(sid, s);
    }

    let summaryAttempted = 0;
    let summaryInProgress = 0;
    let summaryLeftEarly = 0;
    let summaryPending = 0;
    let summaryMissed = 0;

    const mappedBookings: BookingDetails[] = session.bookings.map((b) => {
      const hasCaution =
        !!b.student.healthDisclaimer?.injurySummary ||
        !!b.student.healthDisclaimer?.hasPregnancyAlert;

      const { outcome, missReason } = classifyBookingOutcome(
        {
          status: b.status,
          attendanceMode: b.attendanceMode,
          attendance: b.attendance,
          session: {
            status: session.status,
            deliveryMode: session.deliveryMode,
            startTimestamp: session.startTimestamp,
            endTimestamp: session.endTimestamp,
          },
        },
        now
      );

      if (outcome === 'ATTEMPTED') summaryAttempted += 1;
      else if (outcome === 'IN_PROGRESS') summaryInProgress += 1;
      else if (outcome === 'LEFT_EARLY') summaryLeftEarly += 1;
      else if (outcome === 'MISSED') summaryMissed += 1;
      else if (outcome === 'UPCOMING') summaryPending += 1;

      return {
        id: b.id,
        tenantId: b.tenantId,
        sessionInstanceId: b.sessionInstanceId,
        studentId: b.studentId,
        studentName: b.student.fullName,
        studentPhone: b.student.mobilePhone,
        studentEmail: b.student.email,
        hasHealthCaution: hasCaution,
        status: b.status,
        source: b.source,
        bookedAt: b.bookedAt.toISOString(),
        cancelledAt: b.cancelledAt ? b.cancelledAt.toISOString() : null,
        cancellationReason: b.cancellationReason,
        notes: b.notes,
        checkedInAt: b.attendance?.checkedInAt?.toISOString() || null,
        checkedOutAt: b.attendance?.checkedOutAt?.toISOString() || null,
        attendedMinutes: b.attendance?.attendedMinutes ?? 0,
        completionStatus: (b.attendance?.completionStatus as any) ?? null,
        checkedInByUserName: b.attendance?.checkedInByUser?.fullName || null,
        checkInMethod: b.attendance?.checkInMethod || null,
        attendanceMode: (b.attendanceMode as any) || 'OFFLINE',
        deliveryMode: (session.deliveryMode as any) || 'OFFLINE',
        dropInPrice:
          session.dropInPrice !== null && session.dropInPrice !== undefined
            ? Number(session.dropInPrice)
            : null,
        joinToken: b.joinToken,
        meetingUrl: session.meetingUrl ?? null,
        trackingOutcome: outcome,
        missReason,
        studentCurrentStreak: streakByStudent.get(b.studentId) ?? 0,
        className: session.classType.name,
        sessionDate: session.sessionDate.toISOString().slice(0, 10),
        sessionStart: session.startTimestamp.toISOString(),
        sessionEnd: session.endTimestamp.toISOString(),
        roomName: session.room.name,
        instructorName: session.instructor.fullName,
        createdAt: b.createdAt.toISOString(),
        updatedAt: b.updatedAt.toISOString(),
      };
    });

    const mappedWaitlist: WaitlistEntryDetails[] = session.waitlistEntries.map((w) => ({
      id: w.id,
      tenantId: w.tenantId,
      sessionInstanceId: w.sessionInstanceId,
      studentId: w.studentId,
      studentName: w.student.fullName,
      studentPhone: w.student.mobilePhone,
      priorityRank: w.priorityRank,
      status: w.status,
      promotedToBookingId: w.promotedToBookingId,
      notes: w.notes,
      createdAt: w.createdAt.toISOString(),
      updatedAt: w.updatedAt.toISOString(),
    }));

    return {
      sessionId: session.id,
      timezone: session.organization.timezone,
      className: session.classType.name,
      batchName: session.batch?.name || null,
      branchName: session.branch.name,
      roomName: session.room.name,
      instructorName: session.instructor.fullName,
      sessionDate: session.sessionDate.toISOString().slice(0, 10),
      startTimestamp: session.startTimestamp.toISOString(),
      endTimestamp: session.endTimestamp.toISOString(),
      capacity: session.capacity,
      bookedCount: activeBookings.length,
      availableCapacity: Math.max(0, session.capacity - activeBookings.length),
      attendedCount,
      waitlistCount: mappedWaitlist.length,
      status: session.status,
      deliveryMode: session.deliveryMode as any,
      dropInPrice:
        session.dropInPrice !== null && session.dropInPrice !== undefined
          ? Number(session.dropInPrice)
          : null,
      meetingUrl: null,
      liveRoomUrl: null,
      trackingSummary: {
        totalBooked: activeBookings.length + summaryMissed,
        attemptedCount: summaryAttempted,
        inProgressCount: summaryInProgress,
        leftEarlyCount: summaryLeftEarly,
        pendingCount: summaryPending,
        missedCount: summaryMissed,
      },
      bookings: mappedBookings,
      waitlist: mappedWaitlist,
    };
  }

  async finalizeMissedAttendance(
    tenantId: string,
    sessionId: string,
    userId: string,
    branchScope?: BranchScopeContext
  ): Promise<{ markedCount: number }> {
    const session = await prisma.classSessionInstance.findFirst({
      where: { id: sessionId, tenantId },
      select: { branchId: true, instructorId: true, status: true, endTimestamp: true },
    });
    if (!session) {
      throw new NotFoundException(`Class session with ID ${sessionId} not found`);
    }

    assertSessionAccess(session, branchScope);

    const cutoff = new Date(Date.now() - ATTENDANCE_GRACE_MS);
    if (session.status === 'CANCELLED' || session.endTimestamp > cutoff) {
      throw new BadRequestException('No-shows can be finalized 15 minutes after a class ends');
    }
    const result = await prisma.booking.updateMany({
      where: {
        tenantId,
        sessionInstanceId: sessionId,
        status: BookingStatus.BOOKED,
        session: { status: { not: 'CANCELLED' }, endTimestamp: { lte: cutoff } },
      },
      data: { status: BookingStatus.NO_SHOW },
    });

    await this.audit.log({
      tenantId, userId, branchId: session.branchId, action: 'SESSION_NO_SHOWS_FINALIZED',
      resourceType: 'ClassSessionInstance', resourceId: sessionId, details: { markedCount: result.count },
    });
    return { markedCount: result.count };
  }
}
