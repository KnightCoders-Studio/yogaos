import {
  Injectable,
  NotFoundException,
  BadRequestException,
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
import { classifyBookingOutcome, resolveLiveRoomUrl } from '../students/student-tracking.util.js';
import {
  BranchScopeContext,
  assertBranchAllowed,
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
    branchScope?: BranchScopeContext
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

    assertBranchAllowed(booking.session.branchId, branchScope);

    if (booking.session.status === 'CANCELLED') {
      throw new BadRequestException('Cannot mark attendance for a cancelled session');
    }

    const targetStatus = data.status as BookingStatus;
    const checkInMethod = (data.checkInMethod as CheckInMethod) || CheckInMethod.FRONT_DESK_ROSTER;
    const resolvedAttendanceMode: DeliveryMode =
      (data.attendanceMode as DeliveryMode) ||
      (booking.attendanceMode === DeliveryMode.ONLINE || booking.session.deliveryMode === DeliveryMode.ONLINE
        ? DeliveryMode.ONLINE
        : DeliveryMode.OFFLINE);

    const now = new Date();
    const totalSessionMinutes = Math.max(
      1,
      Math.round((booking.session.endTimestamp.getTime() - booking.session.startTimestamp.getTime()) / 60000)
    );
    const hasSessionEnded = now >= booking.session.endTimestamp || booking.session.status === 'COMPLETED';
    const initialCompletion = hasSessionEnded
      ? AttendanceCompletionStatus.COMPLETED
      : AttendanceCompletionStatus.IN_PROGRESS;

    const record = await prisma.$transaction(async (tx) => {
      // 1. Handle Pass Credit Deduction / Refund
      let creditDeducted = booking.isPassCreditDeducted;
      if (targetStatus === BookingStatus.ATTENDED) {
        if (booking.studentMembershipId && !booking.isPassCreditDeducted) {
          await this.creditLedger.redeemCredit(
            tx,
            tenantId,
            booking.studentMembershipId,
            booking.id,
            userId
          );
          creditDeducted = true;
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

    assertBranchAllowed(booking.session.branchId, branchScope);

    const now = new Date();
    const attendedMinutes = Math.max(
      1,
      Math.round((now.getTime() - booking.attendance.checkedInAt.getTime()) / 60000)
    );
    const totalSessionMins = Math.max(
      1,
      Math.round(
        (booking.session.endTimestamp.getTime() - booking.session.startTimestamp.getTime()) / 60000
      )
    );
    const stayedNearEnd =
      now.getTime() >= booking.session.endTimestamp.getTime() - 10 * 60000;
    const completionStatus =
      stayedNearEnd || attendedMinutes >= totalSessionMins * 0.75
        ? AttendanceCompletionStatus.COMPLETED
        : AttendanceCompletionStatus.LEFT_EARLY;

    const updated = await prisma.attendanceRecord.update({
      where: { id: booking.attendance.id },
      data: {
        checkedOutAt: now,
        lastHeartbeatAt: now,
        attendedMinutes,
        completionStatus,
        notes: data.notes !== undefined ? data.notes : booking.attendance.notes,
      },
      include: {
        checkedInByUser: { select: { fullName: true } },
      },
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

    assertBranchAllowed(session.branchId, branchScope);

    const now = new Date();
    const totalSessionMins = Math.max(
      1,
      Math.round((session.endTimestamp.getTime() - session.startTimestamp.getTime()) / 60000)
    );

    let completedCount = 0;
    for (const b of session.bookings) {
      if (b.attendance && b.attendance.completionStatus === AttendanceCompletionStatus.IN_PROGRESS) {
        const mins = Math.max(
          totalSessionMins,
          Math.round((now.getTime() - b.attendance.checkedInAt.getTime()) / 60000)
        );
        await prisma.attendanceRecord.update({
          where: { id: b.attendance.id },
          data: {
            checkedOutAt: now,
            lastHeartbeatAt: now,
            attendedMinutes: mins,
            completionStatus: AttendanceCompletionStatus.COMPLETED,
          },
        });
        completedCount += 1;
      }
    }

    await this.audit.log({
      tenantId,
      userId,
      action: 'SESSION_ATTENDANCE_COMPLETED',
      resourceType: 'ClassSessionInstance',
      resourceId: sessionId,
      details: { completedCount },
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

    assertBranchAllowed(session.branchId, branchScope);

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
      meetingUrl: session.meetingUrl ?? null,
      liveRoomUrl: resolveLiveRoomUrl(session.id, session.deliveryMode, session.meetingUrl),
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
      select: { branchId: true },
    });
    if (!session) {
      throw new NotFoundException(`Class session with ID ${sessionId} not found`);
    }

    assertBranchAllowed(session.branchId, branchScope);

    const unchecked = await prisma.booking.findMany({
      where: {
        tenantId,
        sessionInstanceId: sessionId,
        status: BookingStatus.BOOKED,
      },
      select: { id: true },
    });

    for (const b of unchecked) {
      await this.markAttendance(
        tenantId,
        b.id,
        { status: 'NO_SHOW', checkInMethod: 'FRONT_DESK_ROSTER', notes: 'Marked missed / no-show' },
        userId,
        branchScope
      );
    }

    return { markedCount: unchecked.length };
  }
}
