import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import {
  prisma,
  BookingStatus,
  BookingSource,
  WaitlistStatus,
  DeliveryMode,
  AttendanceCompletionStatus,
} from '@yogaos/database';
import {
  CreateBookingRequest,
  CancelBookingRequest,
  BookingDetails,
  BookingListQuery,
  PublicJoinInfo,
} from '@yogaos/contracts';
import { AuditService } from '../../common/services/audit.service.js';
import { EligibilityService } from '../student-plans/eligibility.service.js';
import { CreditLedgerService } from '../student-plans/credit-ledger.service.js';
import { resolveLiveRoomUrl } from '../students/student-tracking.util.js';
import {
  BranchScopeContext,
  applyBranchFilter,
  assertBranchAllowed,
  resolveEffectiveBranchScope,
} from '../../common/utils/branch-scope.util.js';

@Injectable()
export class BookingsService {
  private readonly eligibility: EligibilityService;
  private readonly creditLedger: CreditLedgerService;

  constructor(
    private readonly audit: AuditService,
    eligibilityService?: EligibilityService,
    creditLedgerService?: CreditLedgerService
  ) {
    this.eligibility = eligibilityService ?? new EligibilityService();
    this.creditLedger = creditLedgerService ?? new CreditLedgerService(audit);
  }

  private mapBookingToDetails(booking: any): BookingDetails {
    const hasCaution =
      !!booking.student.healthDisclaimer?.injurySummary ||
      !!booking.student.healthDisclaimer?.hasPregnancyAlert;

    return {
      id: booking.id,
      tenantId: booking.tenantId,
      sessionInstanceId: booking.sessionInstanceId,
      studentId: booking.studentId,
      studentName: booking.student.fullName,
      studentPhone: booking.student.mobilePhone,
      studentEmail: booking.student.email,
      hasHealthCaution: hasCaution,
      status: booking.status,
      source: booking.source,
      bookedAt: booking.bookedAt.toISOString(),
      cancelledAt: booking.cancelledAt ? booking.cancelledAt.toISOString() : null,
      cancellationReason: booking.cancellationReason,
      notes: booking.notes,
      checkedInAt: booking.attendance?.checkedInAt?.toISOString() || null,
      checkedOutAt: booking.attendance?.checkedOutAt?.toISOString() || null,
      attendedMinutes: booking.attendance?.attendedMinutes ?? 0,
      completionStatus: booking.attendance?.completionStatus || null,
      checkedInByUserName: booking.attendance?.checkedInByUser?.fullName || null,
      checkInMethod: booking.attendance?.checkInMethod || null,
      attendanceMode: booking.attendance?.attendanceMode ?? booking.attendanceMode,
      deliveryMode: booking.session.deliveryMode,
      dropInPrice: booking.session.dropInPrice != null ? Number(booking.session.dropInPrice) : null,
      joinToken: booking.joinToken,
      meetingUrl: resolveLiveRoomUrl(
        booking.sessionInstanceId,
        booking.session.deliveryMode,
        booking.session.meetingUrl
      ),
      className: booking.session.classType.name,
      sessionDate: booking.session.sessionDate.toISOString().slice(0, 10),
      sessionStart: booking.session.startTimestamp.toISOString(),
      sessionEnd: booking.session.endTimestamp.toISOString(),
      roomName: booking.session.room.name,
      instructorName: booking.session.instructor.fullName,
      createdAt: booking.createdAt.toISOString(),
      updatedAt: booking.updatedAt.toISOString(),
    };
  }

  async createBooking(
    tenantId: string,
    data: CreateBookingRequest,
    userId: string,
    options?: { requireActivePass?: boolean },
    branchScope?: BranchScopeContext
  ): Promise<BookingDetails> {
    // 1. Validate student exists in tenant and is ACTIVE
    const student = await prisma.student.findFirst({
      where: { id: data.studentId, tenantId, deletedAt: null },
      include: { healthDisclaimer: true },
    });
    if (!student) {
      throw new NotFoundException(`Student with ID ${data.studentId} not found`);
    }
    if (student.status !== 'ACTIVE') {
      throw new BadRequestException(`Cannot book class for inactive student (status: ${student.status})`);
    }

    // 2. Validate session exists in tenant and is SCHEDULED
    const session = await prisma.classSessionInstance.findFirst({
      where: { id: data.sessionInstanceId, tenantId },
      include: {
        classType: { select: { name: true } },
        room: { select: { name: true, maxMatCapacity: true } },
        instructor: { select: { fullName: true } },
      },
    });
    if (!session) {
      throw new NotFoundException(`Class session with ID ${data.sessionInstanceId} not found`);
    }
    assertBranchAllowed(session.branchId, branchScope);
    if (session.status === 'CANCELLED') {
      throw new BadRequestException('Cannot book into a cancelled session');
    }
    if (session.status === 'COMPLETED') {
      throw new BadRequestException('Cannot book into a completed past session');
    }

    // 3. Check for existing active booking
    const existing = await prisma.booking.findUnique({
      where: {
        tenantId_sessionInstanceId_studentId: {
          tenantId,
          sessionInstanceId: data.sessionInstanceId,
          studentId: data.studentId,
        },
      },
    });

    if (existing && (existing.status === BookingStatus.BOOKED || existing.status === BookingStatus.ATTENDED)) {
      throw new ConflictException('Student already has an active booking for this session');
    }

    // 4. Check for student membership / pass eligibility
    const eligibility = await this.eligibility.checkEligibility(
      tenantId,
      data.studentId,
      data.sessionInstanceId
    );
    const courseIncluded = !!(options?.requireActivePass && session.batchId && await prisma.instituteEnrollment.findFirst({where:{tenantId,studentId:data.studentId,batchId:session.batchId,status:'ACTIVE'},select:{id:true}}));
    if (options?.requireActivePass && !eligibility.eligible && !courseIncluded) {
      throw new BadRequestException(
        eligibility.reason === 'Class pass has 0 remaining credits'
          ? 'You have 0 credits left in your Credits Wallet. Buy a plan to book more classes.'
          : 'You need an active Membership Plan or Class Credits in your Wallet to book this session. Go to Plans & Pricing to buy a plan.'
      );
    }
    const linkedMembershipId = !courseIncluded && eligibility.eligible ? eligibility.studentMembershipId : null;

    // 5. Enforce capacity transactionally
    const booking = await prisma.$transaction(async (tx) => {
      if (courseIncluded && !await tx.instituteEnrollment.findFirst({where:{tenantId,studentId:data.studentId,batchId:session.batchId!,status:'ACTIVE'},select:{id:true}})) throw new BadRequestException('Course enrollment is no longer active');
      // Query current active bookings with lock or transactional count
      const activeBookingsCount = await tx.booking.count({
        where: {
          tenantId,
          sessionInstanceId: data.sessionInstanceId,
          status: { in: [BookingStatus.BOOKED, BookingStatus.ATTENDED] },
        },
      });

      if (activeBookingsCount >= session.capacity) {
        throw new ConflictException(
          `Class session is at full capacity (${activeBookingsCount}/${session.capacity}). Student must be placed on the waitlist.`
        );
      }

      // Upsert booking
      const resolvedAttendanceMode: DeliveryMode =
        session.deliveryMode === DeliveryMode.ONLINE
          ? DeliveryMode.ONLINE
          : session.deliveryMode === DeliveryMode.HYBRID && data.attendanceMode === 'ONLINE'
          ? DeliveryMode.ONLINE
          : DeliveryMode.OFFLINE;

      let created = await tx.booking.upsert({
        where: {
          tenantId_sessionInstanceId_studentId: {
            tenantId,
            sessionInstanceId: data.sessionInstanceId,
            studentId: data.studentId,
          },
        },
        create: {
          tenantId,
          sessionInstanceId: data.sessionInstanceId,
          studentId: data.studentId,
          status: BookingStatus.BOOKED,
          attendanceMode: resolvedAttendanceMode,
          source: (data.source as BookingSource) || BookingSource.FRONT_DESK,
          studentMembershipId: linkedMembershipId,
          isPassCreditDeducted: false,
          notes: data.notes ?? null,
        },
        update: {
          status: BookingStatus.BOOKED,
          attendanceMode: resolvedAttendanceMode,
          source: (data.source as BookingSource) || BookingSource.FRONT_DESK,
          studentMembershipId: linkedMembershipId,
          isPassCreditDeducted: false,
          cancelledAt: null,
          cancellationReason: null,
          notes: data.notes !== undefined ? data.notes : undefined,
        },
        include: {
          student: {
            select: {
              fullName: true,
              mobilePhone: true,
              email: true,
              healthDisclaimer: {
                select: {
                  injurySummary: true,
                  hasPregnancyAlert: true,
                },
              },
            },
          },
          session: {
            select: {
              sessionDate: true,
              startTimestamp: true,
              endTimestamp: true,
              deliveryMode: true,
              dropInPrice: true,
              meetingUrl: true,
              classType: { select: { name: true } },
              room: { select: { name: true } },
              instructor: { select: { fullName: true } },
            },
          },
          attendance: {
            include: {
              checkedInByUser: { select: { fullName: true } },
            },
          },
        },
      });

      // Reserve / deduct 1 credit immediately at booking time so credit pack limits are strictly enforced
      if (linkedMembershipId) {
        await this.creditLedger.redeemCredit(
          tx,
          tenantId,
          linkedMembershipId,
          created.id,
          userId,
          `Class booked: ${session.classType.name}`
        );
        created = await tx.booking.update({
          where: { id: created.id },
          data: { isPassCreditDeducted: true },
          include: {
            student: {
              select: {
                fullName: true,
                mobilePhone: true,
                email: true,
                healthDisclaimer: {
                  select: {
                    injurySummary: true,
                    hasPregnancyAlert: true,
                  },
                },
              },
            },
            session: {
              select: {
                sessionDate: true,
                startTimestamp: true,
                endTimestamp: true,
                deliveryMode: true,
                dropInPrice: true,
                meetingUrl: true,
                classType: { select: { name: true } },
                room: { select: { name: true } },
                instructor: { select: { fullName: true } },
              },
            },
            attendance: {
              include: {
                checkedInByUser: { select: { fullName: true } },
              },
            },
          },
        });
      }

      // If student was on waitlist in WAITING status, mark waitlist entry as PROMOTED
      await tx.waitlistEntry.updateMany({
        where: {
          tenantId,
          sessionInstanceId: data.sessionInstanceId,
          studentId: data.studentId,
          status: WaitlistStatus.WAITING,
        },
        data: {
          status: WaitlistStatus.PROMOTED,
          promotedToBookingId: created.id,
        },
      });

      return created;
    });

    await this.audit.log({
      tenantId,
      userId,
      action: 'BOOKING_CREATED',
      resourceType: 'Booking',
      resourceId: booking.id,
      details: {
        studentId: data.studentId,
        sessionInstanceId: data.sessionInstanceId,
        source: booking.source,
      },
    });

    return this.mapBookingToDetails(booking);
  }

  async cancelBooking(
    tenantId: string,
    id: string,
    data: CancelBookingRequest = {},
    userId: string,
    branchScope?: BranchScopeContext
  ): Promise<BookingDetails> {
    const existing = await prisma.booking.findFirst({
      where: { id, tenantId },
      include: {
        session: {
          include: {
            classType: { select: { name: true } },
            room: { select: { name: true } },
            instructor: { select: { fullName: true } },
          },
        },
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
    });

    if (!existing) {
      throw new NotFoundException(`Booking with ID ${id} not found`);
    }

    assertBranchAllowed(existing.session.branchId, branchScope);

    if (existing.status === BookingStatus.CANCELLED) {
      return this.mapBookingToDetails(existing);
    }

    // Cancel booking and auto-promote waitlist entry if queue exists
    const updated = await prisma.$transaction(async (tx) => {
      // Refund credit if it was previously deducted
      if (existing.isPassCreditDeducted && existing.studentMembershipId) {
        await this.creditLedger.refundCredit(
          tx,
          tenantId,
          existing.studentMembershipId,
          existing.id,
          userId,
          'Booking cancellation credit restore'
        );
      }

      const cancelledBooking = await tx.booking.update({
        where: { id: existing.id },
        data: {
          status: BookingStatus.CANCELLED,
          cancelledAt: new Date(),
          cancellationReason: data.cancellationReason ?? 'Cancelled by request',
          isPassCreditDeducted: false,
        },
        include: {
          session: {
            include: {
              classType: { select: { name: true } },
              room: { select: { name: true } },
              instructor: { select: { fullName: true } },
            },
          },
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
      });

      // Check FIFO Waitlist for next student (FR-BKG-03: Cancellation & Auto-Promotion)
      const nextWaitlisted = await tx.waitlistEntry.findFirst({
        where: {
          tenantId,
          sessionInstanceId: existing.sessionInstanceId,
          status: WaitlistStatus.WAITING,
        },
        orderBy: { priorityRank: 'asc' },
      });

      if (nextWaitlisted) {
        // Promote next waitlisted student to BOOKED
        const promotedBooking = await tx.booking.upsert({
          where: {
            tenantId_sessionInstanceId_studentId: {
              tenantId,
              sessionInstanceId: existing.sessionInstanceId,
              studentId: nextWaitlisted.studentId,
            },
          },
          create: {
            tenantId,
            sessionInstanceId: existing.sessionInstanceId,
            studentId: nextWaitlisted.studentId,
            status: BookingStatus.BOOKED,
            source: BookingSource.FRONT_DESK,
            notes: 'Auto-promoted from waitlist upon spot cancellation',
          },
          update: {
            status: BookingStatus.BOOKED,
            source: BookingSource.FRONT_DESK,
            cancelledAt: null,
            cancellationReason: null,
            notes: 'Auto-promoted from waitlist upon spot cancellation',
          },
        });

        await tx.waitlistEntry.update({
          where: { id: nextWaitlisted.id },
          data: {
            status: WaitlistStatus.PROMOTED,
            promotedToBookingId: promotedBooking.id,
          },
        });
      }

      return cancelledBooking;
    });

    await this.audit.log({
      tenantId,
      userId,
      action: 'BOOKING_CANCELLED',
      resourceType: 'Booking',
      resourceId: updated.id,
      details: {
        reason: data.cancellationReason,
        sessionInstanceId: updated.sessionInstanceId,
        studentId: updated.studentId,
      },
    });

    return this.mapBookingToDetails(updated);
  }

  async getBooking(
    tenantId: string,
    id: string,
    branchScope?: BranchScopeContext
  ): Promise<BookingDetails> {
    const booking = await prisma.booking.findFirst({
      where: { id, tenantId },
      include: {
        session: {
          include: {
            classType: { select: { name: true } },
            room: { select: { name: true } },
            instructor: { select: { fullName: true } },
          },
        },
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
    });

    if (!booking) {
      throw new NotFoundException(`Booking with ID ${id} not found`);
    }

    assertBranchAllowed(booking.session.branchId, branchScope);

    return this.mapBookingToDetails(booking);
  }

  async getBookings(
    tenantId: string,
    query: BookingListQuery = { page: 1, limit: 50 },
    branchScope?: BranchScopeContext
  ): Promise<{ bookings: BookingDetails[]; total: number; page: number; limit: number }> {
    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 50));
    const skip = (page - 1) * limit;

    const scope = resolveEffectiveBranchScope(branchScope);
    const where: any = { tenantId };
    if (query.sessionInstanceId) where.sessionInstanceId = query.sessionInstanceId;
    if (query.studentId) where.studentId = query.studentId;
    if (query.status) where.status = query.status as BookingStatus;
    if (!scope.allBranches) {
      where.session = applyBranchFilter('branchId', undefined, scope);
    }

    const [total, bookings] = await Promise.all([
      prisma.booking.count({ where }),
      prisma.booking.findMany({
        where,
        include: {
          session: {
            include: {
              classType: { select: { name: true } },
              room: { select: { name: true } },
              instructor: { select: { fullName: true } },
            },
          },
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
        orderBy: { bookedAt: 'desc' },
        skip,
        take: limit,
      }),
    ]);

    const mapped: BookingDetails[] = bookings.map((b) => this.mapBookingToDetails(b));

    return { bookings: mapped, total, page, limit };
  }

  async getStudentBookings(
    tenantId: string,
    studentId: string,
    branchScope?: BranchScopeContext
  ): Promise<BookingDetails[]> {
    const student = await prisma.student.findFirst({
      where: { id: studentId, tenantId, deletedAt: null },
    });
    if (!student) {
      throw new NotFoundException(`Student with ID ${studentId} not found`);
    }

    const scope = resolveEffectiveBranchScope(branchScope);
    const where: any = { tenantId, studentId };
    if (!scope.allBranches) {
      where.session = applyBranchFilter('branchId', undefined, scope);
    }

    const bookings = await prisma.booking.findMany({
      where,
      include: {
        session: {
          include: {
            classType: { select: { name: true } },
            room: { select: { name: true } },
            instructor: { select: { fullName: true } },
          },
        },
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
      orderBy: { session: { startTimestamp: 'desc' } },
    });

    return bookings.map((b) => this.mapBookingToDetails(b));
  }

  async getPublicJoinInfo(joinToken: string): Promise<PublicJoinInfo> {
    const cleanToken = joinToken?.trim();
    if (!cleanToken) {
      throw new NotFoundException('Invalid join token');
    }

    const booking = await prisma.booking.findUnique({
      where: { joinToken: cleanToken },
      include: {
        organization: {
          select: { name: true, slug: true, timezone: true, deletedAt: true },
        },
        student: {
          select: {
            fullName: true,
            healthDisclaimer: {
              select: { injurySummary: true, hasPregnancyAlert: true },
            },
          },
        },
        attendance: {
          select: {
            checkedInAt: true,
            checkedOutAt: true,
            attendedMinutes: true,
            completionStatus: true,
            attendanceMode: true,
            checkInMethod: true,
          },
        },
        session: {
          include: {
            classType: { select: { name: true } },
            branch: { select: { name: true } },
            room: { select: { name: true } },
            instructor: { select: { fullName: true } },
            conductorSession: {
              include: {
                sequenceVersion: {
                  include: {
                    sequence: { select: { title: true } },
                    steps: {
                      include: {
                        asana: true,
                        referenceImageMedia: true,
                        demoVideoMedia: true,
                        voiceAudioMedia: true,
                      },
                      orderBy: { stepOrder: 'asc' },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!booking || booking.organization.deletedAt) {
      throw new NotFoundException('Class pass or magic join link was not found');
    }

    const hasHealthCaution =
      !!booking.student.healthDisclaimer?.injurySummary ||
      !!booking.student.healthDisclaimer?.hasPregnancyAlert;

    const cs = booking.session.conductorSession;
    let conductor: PublicJoinInfo['conductor'] = null;

    if (cs) {
      const steps = cs.sequenceVersion?.steps || [];
      const activeStep = steps[cs.currentStepIndex] || null;
      const contentMode = activeStep
        ? activeStep.demoVideoMedia || activeStep.demoVideoMediaId
          ? 'VIDEO'
          : (activeStep.referenceImageMedia || activeStep.referenceImageMediaId) &&
            (activeStep.voiceAudioMedia || activeStep.voiceAudioMediaId)
          ? 'IMAGE_WITH_VOICE'
          : activeStep.referenceImageMedia || activeStep.referenceImageMediaId
          ? 'IMAGE'
          : activeStep.voiceAudioMedia || activeStep.voiceAudioMediaId
          ? 'AUDIO_ONLY'
          : 'NONE'
        : 'NONE';

      conductor = {
        status: cs.status,
        sequenceTitle: cs.sequenceVersion?.sequence?.title || 'Guided Practice',
        currentStepIndex: cs.currentStepIndex,
        currentPhase: cs.currentPhase,
        totalSteps: steps.length,
        completedStepsCount: cs.completedStepsCount,
        addedTimeSeconds: cs.addedTimeSeconds,
        actualStartedAt: cs.actualStartedAt ? cs.actualStartedAt.toISOString() : null,
        lastHeartbeatAt: cs.lastHeartbeatAt ? cs.lastHeartbeatAt.toISOString() : null,
        currentStep: activeStep
          ? {
              stepOrder: activeStep.stepOrder,
              asanaName:
                activeStep.asanaNameSnapshot || activeStep.asana?.englishName || 'Yoga Posture',
              sanskritName:
                activeStep.sanskritNameSnapshot || activeStep.asana?.sanskritNameIast || null,
              durationSeconds: activeStep.durationSeconds,
              restIntervalSeconds: activeStep.restIntervalSeconds,
              isBilateral: activeStep.isBilateral,
              cues: activeStep.cues ?? null,
              teacherNotes: activeStep.teacherNotes ?? null,
              transitionNotes: activeStep.transitionNotes ?? null,
              contentMode,
              referenceImageUrl: activeStep.referenceImageMedia?.url ?? null,
              demoVideoUrl: activeStep.demoVideoMedia?.url ?? null,
              voiceAudioUrl: activeStep.voiceAudioMedia?.url ?? null,
            }
          : null,
        steps: steps.map((s) => ({
          stepOrder: s.stepOrder,
          asanaName: s.asanaNameSnapshot || s.asana?.englishName || 'Posture',
          durationSeconds: s.durationSeconds,
          isBilateral: s.isBilateral,
        })),
      };
    }

    const now = new Date();
    const totalSessionMinutes = Math.max(
      1,
      Math.round(
        (booking.session.endTimestamp.getTime() - booking.session.startTimestamp.getTime()) / 60000
      )
    );
    const sessionDurationMs = Math.max(
      1,
      booking.session.endTimestamp.getTime() - booking.session.startTimestamp.getTime()
    );
    const sessionProgressPercent = Math.min(
      100,
      Math.max(
        0,
        Math.round(
          ((now.getTime() - booking.session.startTimestamp.getTime()) / sessionDurationMs) * 100
        )
      )
    );

    const checkedInAt = booking.attendance?.checkedInAt ?? null;
    const checkedOutAt = booking.attendance?.checkedOutAt ?? null;
    const elapsedMinutes = checkedInAt
      ? checkedOutAt
        ? booking.attendance?.attendedMinutes ?? 0
        : Math.max(
            0,
            Math.round((Math.min(now.getTime(), booking.session.endTimestamp.getTime()) - checkedInAt.getTime()) / 60000)
          )
      : 0;

    const effectiveAttendanceMode =
      (booking.attendance?.attendanceMode as any) ||
      (booking.attendanceMode as any) ||
      (booking.session.deliveryMode === DeliveryMode.ONLINE ? DeliveryMode.ONLINE : DeliveryMode.OFFLINE);

    return {
      bookingId: booking.id,
      joinToken: booking.joinToken,
      bookingStatus: booking.status,
      attendanceMode: effectiveAttendanceMode,
      checkedInAt: checkedInAt ? checkedInAt.toISOString() : null,
      checkedOutAt: checkedOutAt ? checkedOutAt.toISOString() : null,
      attendedMinutes: booking.attendance?.attendedMinutes ?? elapsedMinutes,
      completionStatus: (booking.attendance?.completionStatus as any) ?? null,
      checkInMethod: booking.attendance?.checkInMethod || null,
      elapsedMinutes,
      totalSessionMinutes,
      sessionProgressPercent,
      student: {
        fullName: booking.student.fullName,
        hasHealthCaution,
      },
      studio: {
        name: booking.organization.name,
        slug: booking.organization.slug,
        timezone: booking.organization.timezone,
      },
      session: {
        id: booking.session.id,
        className: booking.session.classType.name,
        branchName: booking.session.branch.name,
        roomName: booking.session.room.name,
        instructorName: booking.session.instructor.fullName,
        sessionDate: booking.session.sessionDate.toISOString().slice(0, 10),
        startTimestamp: booking.session.startTimestamp.toISOString(),
        endTimestamp: booking.session.endTimestamp.toISOString(),
        status: booking.session.status,
        deliveryMode: booking.session.deliveryMode as any,
        dropInPrice:
          booking.session.dropInPrice !== null && booking.session.dropInPrice !== undefined
            ? Number(booking.session.dropInPrice)
            : null,
        meetingUrl: booking.session.meetingUrl ?? null,
        liveRoomUrl: resolveLiveRoomUrl(
          booking.session.id,
          booking.session.deliveryMode,
          booking.session.meetingUrl
        ),
      },
      conductor,
    };
  }

  async heartbeatPublicJoin(joinToken: string): Promise<PublicJoinInfo> {
    const cleanToken = joinToken?.trim();
    if (!cleanToken) {
      throw new NotFoundException('Invalid join token');
    }

    const booking = await prisma.booking.findUnique({
      where: { joinToken: cleanToken },
      include: {
        session: true,
        attendance: true,
      },
    });

    if (!booking) {
      throw new NotFoundException('Class pass or magic join link was not found');
    }

    if (booking.attendance && booking.attendance.completionStatus === AttendanceCompletionStatus.IN_PROGRESS) {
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
      const shouldAutoComplete =
        now.getTime() >= booking.session.endTimestamp.getTime() &&
        attendedMinutes >= Math.min(Math.round(totalSessionMins * 0.65), totalSessionMins);

      await prisma.attendanceRecord.update({
        where: { id: booking.attendance.id },
        data: {
          lastHeartbeatAt: now,
          attendedMinutes,
          ...(shouldAutoComplete
            ? {
                completionStatus: AttendanceCompletionStatus.COMPLETED,
                checkedOutAt: booking.session.endTimestamp,
              }
            : {}),
        },
      });
    }

    return this.getPublicJoinInfo(cleanToken);
  }

  async resolveBookingForPublicCheckIn(joinToken: string): Promise<{
    tenantId: string;
    bookingId: string;
    checkedInByUserId: string;
    attendanceMode: 'ONLINE' | 'OFFLINE';
    alreadyAttended: boolean;
  }> {
    const cleanToken = joinToken?.trim();
    if (!cleanToken) {
      throw new NotFoundException('Invalid join token');
    }

    const booking = await prisma.booking.findUnique({
      where: { joinToken: cleanToken },
      include: {
        session: { select: { status: true, instructorId: true, deliveryMode: true } },
      },
    });

    if (!booking) {
      throw new NotFoundException('Class pass or magic join link was not found');
    }

    if (
      booking.status === BookingStatus.CANCELLED ||
      booking.status === BookingStatus.LATE_CANCEL
    ) {
      throw new BadRequestException('This booking has been cancelled.');
    }

    if (booking.session.status === 'CANCELLED') {
      throw new BadRequestException('This class session has been cancelled.');
    }

    const mode: 'ONLINE' | 'OFFLINE' =
      booking.attendanceMode === DeliveryMode.ONLINE || booking.session.deliveryMode === DeliveryMode.ONLINE
        ? 'ONLINE'
        : 'OFFLINE';

    return {
      tenantId: booking.tenantId,
      bookingId: booking.id,
      checkedInByUserId: booking.session.instructorId,
      attendanceMode: mode,
      alreadyAttended: booking.status === BookingStatus.ATTENDED,
    };
  }
}
