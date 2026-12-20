import { serializableTransaction } from '../../common/utils/serializable-transaction.js';
import { creditedHeartbeatSeconds, onlineClassIsOpen } from '../../common/security/class-pass-policy.js';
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
  classAttendanceModes,
  ONLINE_CLASS_ACCESS,
} from '@yogaos/contracts';
import { AuditService } from '../../common/services/audit.service.js';
import { EligibilityService } from '../student-plans/eligibility.service.js';
import { CreditLedgerService } from '../student-plans/credit-ledger.service.js';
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
      meetingUrl: null,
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
    if (session.status === 'COMPLETED' || session.endTimestamp<=new Date()) {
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

    const availableModes = classAttendanceModes(session.deliveryMode);
    if (data.attendanceMode && !availableModes.includes(data.attendanceMode)) {
      throw new BadRequestException('This class is not scheduled in the requested attendance mode');
    }

    // 4. Check for student membership / pass eligibility
    const eligibility = await this.eligibility.checkEligibility(
      tenantId,
      data.studentId,
      data.sessionInstanceId,
      branchScope,
      data.attendanceMode
    );
    const courseIncluded = !!(options?.requireActivePass && session.batchId && await prisma.instituteEnrollment.findFirst({where:{tenantId,studentId:data.studentId,batchId:session.batchId,status:'ACTIVE'},select:{id:true}}));
    if (options?.requireActivePass && !eligibility.eligible && !courseIncluded) {
      throw new BadRequestException(
        eligibility.reason === 'Class pass has 0 remaining credits'
          ? 'Your legacy pass has no remaining sessions. Contact the studio or choose a membership.'
          : eligibility.reason === 'Membership does not cover this attendance mode'
            ? 'Your membership does not cover the selected online or studio option'
            : 'This session requires an active membership covering its date and batch. Check Plans & Pricing.'
      );
    }
    const linkedMembershipId = !courseIncluded && eligibility.eligible ? eligibility.studentMembershipId : null;
    const resolvedAttendanceMode = data.attendanceMode ?? eligibility.attendanceMode ?? availableModes[0];

    // 5. Enforce capacity transactionally
    const booking = await serializableTransaction(async (tx) => {
      const current=await tx.classSessionInstance.findFirst({where:{id:session.id,tenantId,status:{in:['SCHEDULED','IN_PROGRESS']},endTimestamp:{gt:new Date()}}});
      if(!current)throw new ConflictException('Class is no longer bookable');
      if (!classAttendanceModes(current.deliveryMode).includes(resolvedAttendanceMode)) {
        throw new ConflictException('Class delivery mode changed. Refresh and choose an available option');
      }
      if (courseIncluded && !await tx.instituteEnrollment.findFirst({where:{tenantId,studentId:data.studentId,batchId:session.batchId!,status:'ACTIVE'},select:{id:true}})) throw new BadRequestException('Course enrollment is no longer active');
      if(linkedMembershipId&&!await tx.studentMembership.findFirst({where:{id:linkedMembershipId,tenantId,studentId:data.studentId,status:'ACTIVE',deletedAt:null,startDate:{lte:current.startTimestamp},expiryDate:{gte:current.startTimestamp},AND:[{OR:[{batchIdSnapshot:null},{batchIdSnapshot:current.batchId}]},{OR:[{isMultiBranchSnapshot:true},{homeBranchId:current.branchId}]},{OR:[{attendanceModeSnapshot:null},{attendanceModeSnapshot:resolvedAttendanceMode}]}]}}))throw new BadRequestException('Membership does not cover this session');
      // Query current active bookings with lock or transactional count
      const activeBookingsCount = await tx.booking.count({
        where: {
          tenantId,
          sessionInstanceId: data.sessionInstanceId,
          status: { in: [BookingStatus.BOOKED, BookingStatus.ATTENDED] },
        },
      });

      if (activeBookingsCount >= current.capacity) {
        throw new ConflictException(
          `Class session is at full capacity (${activeBookingsCount}/${session.capacity}). Student must be placed on the waitlist.`
        );
      }

      // Upsert booking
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
        const redemption=await this.creditLedger.redeemCredit(
          tx,
          tenantId,
          linkedMembershipId,
          created.id,
          userId,
          `Class booked: ${session.classType.name}`
        );
        created = await tx.booking.update({
          where: { id: created.id },
          data: { isPassCreditDeducted: redemption.remainingCredits!==null },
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
    const updated = await serializableTransaction(async (tx) => {
      const current=await tx.booking.findFirst({where:{id:existing.id,tenantId}});if(!current||current.status!==existing.status||current.isPassCreditDeducted!==existing.isPassCreditDeducted)throw new ConflictException('Booking changed. Refresh and retry.');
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
            status:true,deletedAt:true,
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

    if (!booking || booking.organization.deletedAt || booking.student.deletedAt || booking.student.status!=='ACTIVE'||!['BOOKED','ATTENDED'].includes(booking.status)||booking.session.status==='CANCELLED'||Date.now()>booking.session.endTimestamp.getTime()+15*60000) {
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

    const liveAllowed = effectiveAttendanceMode === 'ONLINE' && booking.session.deliveryMode !== 'OFFLINE' &&
      !checkedOutAt && onlineClassIsOpen(booking.session, now);
    return {
      bookingId: booking.id,
      joinToken: booking.joinToken,
      bookingStatus: booking.status,
      attendanceMode: effectiveAttendanceMode,
      onlineClassOpen: liveAllowed,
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
        meetingUrl: null,
        liveRoomUrl: null,
      },
      conductor:liveAllowed?conductor:null,
    };
  }

  async heartbeatPublicJoin(joinToken: string): Promise<PublicJoinInfo> {
    const booking = await prisma.booking.findUnique({
      where: { joinToken },
      include: { session: true, attendance: true },
    });
    const now = new Date();
    if (!booking?.attendance || booking.attendanceMode !== 'ONLINE' ||
        booking.attendance.checkInMethod !== 'ONLINE_TOKEN' || !onlineClassIsOpen(booking.session, now)) {
      throw new BadRequestException('Online attendance is available during a connected class');
    }

    const attendance = booking.attendance;
    if (attendance.completionStatus === AttendanceCompletionStatus.IN_PROGRESS) {
      const previous = attendance.lastHeartbeatAt ?? attendance.checkedInAt;
      // A missed check-in sample cannot establish continuous presence.
      const seconds = now.getTime() - previous.getTime() <= ONLINE_CLASS_ACCESS.presenceIntervalMs * 2
        ? creditedHeartbeatSeconds(previous, now, booking.session.startTimestamp, booking.session.endTimestamp)
        : 0;
      await prisma.attendanceRecord.updateMany({
        where: { id: attendance.id, lastHeartbeatAt: attendance.lastHeartbeatAt, completionStatus: 'IN_PROGRESS' },
        data: {
          lastHeartbeatAt: now,
          heartbeatSeconds: { increment: seconds },
          attendedMinutes: Math.floor((attendance.heartbeatSeconds + seconds) / 60),
        },
      });
    }
    return this.getPublicJoinInfo(joinToken);
  }
}
