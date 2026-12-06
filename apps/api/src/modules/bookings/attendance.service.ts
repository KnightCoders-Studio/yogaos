import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { prisma, BookingStatus, CheckInMethod } from '@yogaos/database';
import {
  MarkAttendanceRequest,
  AttendanceRecordDetails,
  SessionRoster,
  BookingDetails,
  WaitlistEntryDetails,
} from '@yogaos/contracts';
import { AuditService } from '../../common/services/audit.service.js';
import { CreditLedgerService } from '../student-plans/credit-ledger.service.js';
import { classifyBookingOutcome } from '../students/student-tracking.util.js';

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
    userId: string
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

    if (booking.session.status === 'CANCELLED') {
      throw new BadRequestException('Cannot mark attendance for a cancelled session');
    }

    const targetStatus = data.status as BookingStatus;
    const checkInMethod = (data.checkInMethod as CheckInMethod) || CheckInMethod.FRONT_DESK_ROSTER;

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
      } else {
        // If check-in is reverted and credits were deducted, restore them
        if (booking.studentMembershipId && booking.isPassCreditDeducted) {
          await this.creditLedger.refundCredit(
            tx,
            tenantId,
            booking.studentMembershipId,
            booking.id,
            userId,
            'Check-in reverted credit restore'
          );
          creditDeducted = false;
        }
      }

      // 2. Update Booking status & credit flag
      await tx.booking.update({
        where: { id: booking.id },
        data: {
          status: targetStatus,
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
            checkedInAt: new Date(),
            checkedInByUserId: userId,
            checkInMethod,
            notes: data.notes ?? null,
          },
          update: {
            checkedInAt: new Date(),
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
        // NO_SHOW, LATE_CANCEL, or BOOKED (reverted check-in)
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
      checkedInAt: record ? record.checkedInAt.toISOString() : new Date().toISOString(),
      checkedInByUserId: userId,
      checkedInByUserName: user?.fullName || 'Staff User',
      checkInMethod,
      notes: data.notes ?? null,
      createdAt: record ? record.createdAt.toISOString() : new Date().toISOString(),
      updatedAt: record ? record.updatedAt.toISOString() : new Date().toISOString(),
    };
  }

  async getSessionRoster(tenantId: string, sessionId: string): Promise<SessionRoster> {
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
              session: {
                select: {
                  status: true,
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
      const settled: Array<'ATTEMPTED' | 'MISSED'> = [];
      for (const h of list) {
        const { outcome } = classifyBookingOutcome(
          {
            status: h.status,
            session: {
              status: h.session.status,
              startTimestamp: h.session.startTimestamp,
              endTimestamp: h.session.endTimestamp,
            },
          },
          now
        );
        if (outcome === 'ATTEMPTED' || outcome === 'MISSED') {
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
    let summaryPending = 0;
    let summaryMissed = 0;

    const mappedBookings: BookingDetails[] = session.bookings.map((b) => {
      const hasCaution =
        !!b.student.healthDisclaimer?.injurySummary ||
        !!b.student.healthDisclaimer?.hasPregnancyAlert;

      const { outcome, missReason } = classifyBookingOutcome(
        {
          status: b.status,
          session: {
            status: session.status,
            startTimestamp: session.startTimestamp,
            endTimestamp: session.endTimestamp,
          },
        },
        now
      );

      if (outcome === 'ATTEMPTED') summaryAttempted += 1;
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
        checkedInByUserName: b.attendance?.checkedInByUser?.fullName || null,
        checkInMethod: b.attendance?.checkInMethod || null,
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
      meetingUrl: session.meetingUrl ?? null,
      trackingSummary: {
        totalBooked: activeBookings.length + summaryMissed,
        attemptedCount: summaryAttempted,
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
    userId: string
  ): Promise<{ markedCount: number }> {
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
        userId
      );
    }

    return { markedCount: unchecked.length };
  }
}
