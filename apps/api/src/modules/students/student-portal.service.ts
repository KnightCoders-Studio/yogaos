import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
  BadRequestException,
} from '@nestjs/common';
import { prisma, Prisma, BookingStatus, MembershipStatus } from '@yogaos/database';
import type {
  StudentRequestOtpInput,
  StudentVerifyOtpInput,
  StudentPinLoginInput,
  StudentTokenLoginInput,
  StudentBuyPlanInput,
  StudentPortalDashboard,
} from '@yogaos/contracts';
import * as crypto from 'crypto';
import { CryptoService } from '../../common/services/crypto.service.js';
import { BookingsService } from '../bookings/bookings.service.js';
import { InvoicesService } from '../billing/invoices.service.js';
import { computeStudentTracking } from './student-tracking.util.js';
import { mapPlanCourseMetadata } from '../student-plans/course-enrollment.helper.js';

function normalizePhone(phone: string): string {
  return phone.replace(/[^0-9+]/g, '').trim();
}

function phoneDigits(phone: string): string {
  return phone.replace(/\D/g, '');
}

@Injectable()
export class StudentPortalService {
  constructor(
    private readonly cryptoService: CryptoService,
    private readonly bookingsService: BookingsService,
    private readonly invoicesService: InvoicesService
  ) {}

  private async findMatchingStudents(mobilePhone: string, studioSlug?: string) {
    const normalized = normalizePhone(mobilePhone);
    const digits = phoneDigits(mobilePhone);
    if (digits.length < 6) {
      throw new BadRequestException('Please enter a valid mobile phone number');
    }
    const last10 = digits.length >= 10 ? digits.slice(-10) : digits;

    const candidates = await prisma.student.findMany({
      where: {
        deletedAt: null,
        status: { notIn: ['INACTIVE','SUSPENDED'] },
        NOT: { status:'LEAD', courseApplications:{some:{}} },
        ...(studioSlug
          ? {
              organization: {
                slug: studioSlug.toLowerCase(),
                deletedAt: null,
              },
            }
          : {
              organization: { deletedAt: null },
            }),
        OR: [
          { mobilePhone: normalized },
          { mobilePhone: mobilePhone.trim() },
          { mobilePhone: { endsWith: last10 } },
        ],
      },
      include: {
        organization: { select: { id: true, name: true, slug: true, timezone: true } },
        homeBranch: { select: { name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    return candidates.filter((s) => {
      const sDigits = phoneDigits(s.mobilePhone);
      return sDigits === digits || (digits.length >= 10 && sDigits.endsWith(last10));
    });
  }

  async requestOtp(input: StudentRequestOtpInput) {
    const matches = await this.findMatchingStudents(input.mobilePhone, input.studioSlug);

    if (matches.length === 0) {
      throw new NotFoundException(
        'No active student found with this mobile number. Please ask your studio front desk to register you first.'
      );
    }

    if (matches.length > 1 && !input.studioSlug) {
      return {
        sent: false,
        requiresStudioSelection: true,
        studios: matches.map((m) => ({
          slug: m.organization.slug,
          name: m.organization.name,
          studentName: m.fullName,
        })),
      };
    }

    const student = matches[0];
    const normalizedPhone = normalizePhone(student.mobilePhone);
    const otp = String(crypto.randomInt(100000, 999999));
    const otpHash = this.cryptoService.hashToken(otp);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

    await prisma.studentOtpChallenge.create({
      data: {
        mobilePhone: normalizedPhone,
        tenantId: student.tenantId,
        otpHash,
        expiresAt,
      },
    });

    return {
      sent: true,
      requiresStudioSelection: false,
      studioName: student.organization.name,
      studioSlug: student.organization.slug,
      studentName: student.fullName,
      expiresInMinutes: 10,
      // Expose OTP in non-production environments so local flows work without an SMS provider
      devOtp: process.env.NODE_ENV !== 'production' ? otp : undefined,
    };
  }

  private async issuePortalSession(studentId: string, tenantId: string): Promise<string> {
    const rawToken = `st_${crypto.randomBytes(32).toString('hex')}`;
    const tokenHash = this.cryptoService.hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // 30 days

    await prisma.studentPortalSession.create({
      data: {
        studentId,
        tenantId,
        tokenHash,
        expiresAt,
      },
    });

    return rawToken;
  }

  async verifyOtp(input: StudentVerifyOtpInput) {
    const matches = await this.findMatchingStudents(input.mobilePhone, input.studioSlug);
    if (matches.length === 0) {
      throw new NotFoundException('No active student found with this mobile number');
    }
    const student = matches[0];
    const normalizedPhone = normalizePhone(student.mobilePhone);
    const otpHash = this.cryptoService.hashToken(input.otp.trim());

    const challenge = await prisma.studentOtpChallenge.findFirst({
      where: {
        mobilePhone: normalizedPhone,
        tenantId: student.tenantId,
        otpHash,
        consumedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!challenge) {
      throw new UnauthorizedException('Invalid or expired OTP code. Please request a new OTP.');
    }

    await prisma.studentOtpChallenge.update({
      where: { id: challenge.id },
      data: { consumedAt: new Date() },
    });

    const token = await this.issuePortalSession(student.id, student.tenantId);

    return {
      token,
      student: {
        id: student.id,
        fullName: student.fullName,
        mobilePhone: student.mobilePhone,
        email: student.email,
      },
      studio: student.organization,
    };
  }

  async loginWithPin(input: StudentPinLoginInput) {
    const matches = await this.findMatchingStudents(input.mobilePhone, input.studioSlug);
    if (matches.length === 0) {
      throw new NotFoundException('No active student found with this mobile number');
    }
    if (matches.length > 1 && !input.studioSlug) {
      return {
        requiresStudioSelection: true,
        studios: matches.map((m) => ({
          slug: m.organization.slug,
          name: m.organization.name,
          studentName: m.fullName,
        })),
      };
    }

    const student = matches[0];
    if (!student.portalPinHash) {
      throw new UnauthorizedException(
        'No PIN/password set yet. Please sign in once using Mobile OTP and set a PIN in your dashboard.'
      );
    }
    const ok = await this.cryptoService.comparePassword(input.pinOrPassword, student.portalPinHash);
    if (!ok) {
      throw new UnauthorizedException('Invalid mobile number or PIN/password');
    }

    const token = await this.issuePortalSession(student.id, student.tenantId);
    return {
      requiresStudioSelection: false,
      token,
      student: {
        id: student.id,
        fullName: student.fullName,
        mobilePhone: student.mobilePhone,
        email: student.email,
      },
      studio: student.organization,
    };
  }

  async loginWithBookingToken(input: StudentTokenLoginInput) {
    const cleanToken = input.joinToken.trim();
    const booking = await prisma.booking.findUnique({
      where: { joinToken: cleanToken },
      include: {
        student: true,
        organization: { select: { id: true, name: true, slug: true, timezone: true, deletedAt: true } },
      },
    });

    if (!booking || booking.student.deletedAt || booking.organization.deletedAt) {
      throw new NotFoundException('Class pass token not found or inactive');
    }

    const token = await this.issuePortalSession(booking.studentId, booking.tenantId);
    return {
      token,
      student: {
        id: booking.student.id,
        fullName: booking.student.fullName,
        mobilePhone: booking.student.mobilePhone,
        email: booking.student.email,
      },
      studio: {
        id: booking.organization.id,
        name: booking.organization.name,
        slug: booking.organization.slug,
        timezone: booking.organization.timezone,
      },
    };
  }

  private async learningSessionFilter(tenantId:string,studentId:string,journey:string):Promise<Prisma.ClassSessionInstanceWhereInput>{
    const training=journey!=='student';
    if(training){const rows=await prisma.instituteEnrollment.findMany({where:{tenantId,studentId,status:{in:['ACTIVE','COMPLETED']},batchId:{not:null},rel_courseId:{kind:'YTTC'}},select:{batchId:true}});return {batchId:{in:rows.flatMap(r=>r.batchId?[r.batchId]:[])}};}
    return {OR:[{batchId:null},{batch:{courseOfferings:{none:{course:{kind:'YTTC'}}},InstituteEnrollment_batchId_back:{none:{rel_courseId:{kind:'YTTC'}}}}}]};
  }
  private async authenticatePortalToken(rawToken?: string) {
    if (!rawToken) {
      throw new UnauthorizedException('Student portal session token is required');
    }
    const tokenHash = this.cryptoService.hashToken(rawToken);
    const session = await prisma.studentPortalSession.findUnique({
      where: { tokenHash },
      include: {
        student: {
          include: {
            homeBranch: { select: { name: true } },
          },
        },
        organization: { select: { id: true, name: true, slug: true, timezone: true, deletedAt: true } },
      },
    });

    if (!session || session.revokedAt || session.expiresAt < new Date()) {
      throw new UnauthorizedException('Student portal session is invalid or expired');
    }
    if (session.student.deletedAt || session.organization.deletedAt || ['INACTIVE','SUSPENDED'].includes(session.student.status) || (session.student.status==='LEAD' && await prisma.courseApplication.count({where:{tenantId:session.tenantId,studentId:session.studentId}}))) {
      throw new UnauthorizedException('Student account is inactive');
    }

    return session;
  }

  async getDashboard(rawToken?: string): Promise<StudentPortalDashboard> {
    const portalSession = await this.authenticatePortalToken(rawToken);
    const { student, organization } = portalSession;
    const learningFilter=await this.learningSessionFilter(student.tenantId,student.id,portalSession.academyJourney);
    const now = new Date();
    const sevenDaysLater = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    const [
      bookings,
      memberships,
      upcomingStudioSessions,
      studentInvoices,
      studentPayments,
      availablePlans,
      creditLedgerEntries,
      invoiceTotals,
      paymentTotals,
    ] =
      await Promise.all([
        prisma.booking.findMany({
          where: { tenantId: student.tenantId, studentId: student.id,session:learningFilter },
          include: {
            attendance: {
              select: {
                checkedInAt: true,
                checkedOutAt: true,
                attendedMinutes: true,
                completionStatus: true,
                checkInMethod: true,
              },
            },
            session: {
              include: {
                classType: { select: { name: true } },
                branch: { select: { name: true } },
                room: { select: { name: true } },
                instructor: { select: { fullName: true } },
              },
            },
          },
        }),
        prisma.studentMembership.findMany({
          where: { tenantId: student.tenantId, studentId: student.id },
          include: {
            batch: { select: { name: true } },
          },
          orderBy: { createdAt: 'desc' },
        }),
        prisma.classSessionInstance.findMany({
          where: {
            tenantId: student.tenantId,
            ...learningFilter,
            status: { in: ['SCHEDULED', 'IN_PROGRESS'] },
            endTimestamp: { gte: now },
            startTimestamp: { lte: sevenDaysLater },
          },
          include: {
            classType: { select: { name: true } },
            branch: { select: { name: true } },
            room: { select: { name: true } },
            instructor: { select: { fullName: true } },
            bookings: {
              where: {
                status: { in: [BookingStatus.BOOKED, BookingStatus.ATTENDED] },
              },
              select: { studentId: true },
            },
          },
          orderBy: { startTimestamp: 'asc' },
          take: 25,
        }),
        prisma.taxInvoice.findMany({
          where: {
            tenantId: student.tenantId,
            studentId: student.id,
            status: { not: 'VOID' },
          },
          orderBy: { issueDate: 'desc' },
          take: 20,
        }),
        prisma.paymentTransaction.findMany({
          where: {
            tenantId: student.tenantId,
            studentId: student.id,
            status: 'COMPLETED',
          },
          orderBy: { paidAt: 'desc' },
          take: 20,
        }),
        prisma.membershipPlan.findMany({
          where: {
            tenantId: student.tenantId,
            isActive: true,
            deletedAt: null,
            ...(portalSession.academyJourney==='student'?{OR:[{batchId:null},{batch:{courseOfferings:{none:{course:{kind:'YTTC'}}},InstituteEnrollment_batchId_back:{none:{rel_courseId:{kind:'YTTC'}}}}}]}:{id:{in:[]}}),
          },
          include: {
            batch: {
              select: {
                name: true,
                daysOfWeek: true,
                startTime: true,
                endTime: true,
                classType: { select: { name: true, category: true, level: true } },
                instructor: { select: { fullName: true } },
              },
            },
          },
          orderBy: { price: 'asc' },
          take: 25,
        }),
        prisma.membershipCreditLedger.findMany({
          where: {
            tenantId: student.tenantId,
            studentId: student.id,
          },
          include: {
            membership: { select: { planNameSnapshot: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 40,
        }),
        prisma.taxInvoice.aggregate({where:{tenantId:student.tenantId,studentId:student.id,status:{not:'VOID'}},_sum:{totalAmount:true,balanceDue:true}}),
        prisma.paymentTransaction.aggregate({where:{tenantId:student.tenantId,studentId:student.id,status:'COMPLETED'},_sum:{amount:true}}),
      ]);

    const activeCourseEnrollments=await prisma.instituteEnrollment.findMany({where:{tenantId:student.tenantId,studentId:student.id,status:'ACTIVE',batchId:{not:null},rel_courseId:{kind:portalSession.academyJourney==='student'?{not:'YTTC'}:'YTTC'}},select:{batchId:true}});
    const courseBatchIds=new Set(activeCourseEnrollments.map(e=>e.batchId));
    const activeValidMemberships = memberships.filter(
      (m) =>
        m.status === MembershipStatus.ACTIVE &&
        !m.deletedAt &&
        m.expiryDate >= now
    );
    const hasUnlimitedPass = activeValidMemberships.some(
      (m) => m.planTypeSnapshot === 'TIME_UNLIMITED'
    );
    const totalAvailableCredits = activeValidMemberships.reduce(
      (sum, m) => sum + (m.remainingCredits ?? 0),
      0
    );
    const totalAllocatedCredits = memberships.reduce(
      (sum, m) => sum + (m.totalCredits ?? 0),
      0
    );
    const totalUsedCredits = memberships.reduce((sum, m) => {
      if (m.totalCredits === null || m.remainingCredits === null) return sum;
      return sum + Math.max(0, m.totalCredits - m.remainingCredits);
    }, 0);
    const sortedExpiries = activeValidMemberships
      .map((m) => m.expiryDate)
      .sort((a, b) => a.getTime() - b.getTime());
    const nextExpiryDate = sortedExpiries[0] ? sortedExpiries[0].toISOString() : null;

    const { tracking, records } = computeStudentTracking(bookings, now);

    const upcomingBookings = records
      .filter(
        (r) =>
          r.trackingOutcome === 'UPCOMING' ||
          r.trackingOutcome === 'IN_PROGRESS' ||
          (r.isLiveNow && r.trackingOutcome !== 'CANCELLED')
      )
      .sort(
        (a, b) => new Date(a.startTimestamp).getTime() - new Date(b.startTimestamp).getTime()
      );
    const attemptedBookings = records.filter(
      (r) => r.trackingOutcome === 'ATTEMPTED' || r.trackingOutcome === 'LEFT_EARLY'
    );
    const missedBookings = records.filter((r) => r.trackingOutcome === 'MISSED');

    return {
      academyJourney: portalSession.academyJourney as 'student' | 'training' | 'careers',
      student: {
        id: student.id,
        fullName: student.fullName,
        mobilePhone: student.mobilePhone,
        email: student.email,
        status: student.status,
        homeBranchName: student.homeBranch.name,
        hasHealthAlert: student.hasHealthAlert,
        hasPortalPin: !!student.portalPinHash,
      },
      studio: {
        id: organization.id,
        name: organization.name,
        slug: organization.slug,
        timezone: organization.timezone,
      },
      tracking,
      upcomingBookings,
      attemptedBookings,
      missedBookings,
      allBookings: records,
      availableSessions: upcomingStudioSessions.map((s) => ({
        id: s.id,
        batchId: s.batchId ?? null,
        includedInCourse: !!s.batchId && courseBatchIds.has(s.batchId),
        className: s.classType.name,
        branchName: s.branch.name,
        roomName: s.room.name,
        instructorName: s.instructor.fullName,
        startTimestamp: s.startTimestamp.toISOString(),
        endTimestamp: s.endTimestamp.toISOString(),
        capacity: s.capacity,
        bookedCount: s.bookings.length,
        alreadyBooked: s.bookings.some((b) => b.studentId === student.id),
        deliveryMode: s.deliveryMode as any,
        dropInPrice:
          s.dropInPrice !== null && s.dropInPrice !== undefined
            ? Number(s.dropInPrice)
            : null,
        meetingUrl: s.bookings.some(b=>b.studentId===student.id)?s.meetingUrl??null:null,
      })),
      availablePlans: availablePlans.map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        planType: p.planType,
        price: Number(p.price),
        taxRatePercent: Number(p.taxRatePercent),
        validityDays: p.validityDays,
        creditCount: p.creditCount,
        ...mapPlanCourseMetadata(p),
      })),
      memberships: memberships.map((m) => ({
        id: m.id,
        planName: m.planNameSnapshot,
        planType: m.planTypeSnapshot,
        status: m.status,
        startDate: m.startDate.toISOString(),
        expiryDate: m.expiryDate.toISOString(),
        remainingCredits: m.remainingCredits,
        totalCredits: m.totalCredits,
        batchId: m.batchIdSnapshot ?? null,
        batchName: m.batch?.name || null,
        autoEnrollClasses: Boolean(m.autoEnrollSnapshot),
      })),
      wallet: {
        totalAvailableCredits,
        hasUnlimitedPass,
        totalAllocatedCredits,
        totalUsedCredits,
        activePassCount: activeValidMemberships.length,
        nextExpiryDate,
        ledger: creditLedgerEntries.map((entry) => ({
          id: entry.id,
          entryType: entry.entryType,
          creditsDelta: entry.creditsDelta,
          balanceAfter: entry.balanceAfter,
          reason: entry.reason ?? null,
          planName: entry.membership?.planNameSnapshot || 'Studio Pass',
          createdAt: entry.createdAt.toISOString(),
        })),
      },
      feesSummary: {
        totalBilled: Math.round(
          Number(invoiceTotals._sum.totalAmount ?? 0) * 100
        ) / 100,
        totalPaid: Math.round(
          Number(paymentTotals._sum.amount ?? 0) * 100
        ) / 100,
        pendingDue: Math.round(
          Number(invoiceTotals._sum.balanceDue ?? 0) * 100
        ) / 100,
        invoices: studentInvoices.map((i) => ({
          id: i.id,
          invoiceNumber: i.invoiceNumber,
          issueDate: i.issueDate.toISOString(),
          dueDate: i.dueDate ? i.dueDate.toISOString() : null,
          totalAmount: Number(i.totalAmount),
          amountPaid: Number(i.amountPaid),
          balanceDue: Number(i.balanceDue),
          status: i.status,
        })),
        payments: studentPayments.map((p) => ({
          id: p.id,
          receiptNumber: p.receiptNumber ?? p.id.slice(0, 8).toUpperCase(),
          amount: Number(p.amount),
          paymentMode: p.paymentMode,
          paidAt: p.paidAt.toISOString(),
          utrReference: p.utrReference ?? null,
        })),
      },
    };
  }

  async bookSessionAsStudent(
    rawToken: string | undefined,
    sessionInstanceId: string,
    attendanceMode?: 'OFFLINE' | 'ONLINE'
  ) {
    const portalSession = await this.authenticatePortalToken(rawToken);
    const { student } = portalSession;

    const session = await prisma.classSessionInstance.findFirst({
      where: { id: sessionInstanceId, tenantId: student.tenantId,...await this.learningSessionFilter(student.tenantId,student.id,portalSession.academyJourney) },
      select: { instructorId: true },
    });

    if (!session) {
      throw new NotFoundException('Class session not found');
    }

    await this.bookingsService.createBooking(
      student.tenantId,
      {
        sessionInstanceId,
        studentId: student.id,
        attendanceMode,
        source: 'ONLINE',
        notes: `Self-booked (${attendanceMode || 'AUTO'}) from Student Portal`,
      },
      session.instructorId,
      { requireActivePass: true }
    );

    return this.getDashboard(rawToken);
  }

  async setPortalPin(rawToken: string | undefined, pinOrPassword: string) {
    const portalSession = await this.authenticatePortalToken(rawToken);
    const hash = await this.cryptoService.hashPassword(pinOrPassword.trim());
    await prisma.student.update({
      where: { id: portalSession.student.id },
      data: { portalPinHash: hash },
    });
    return { updated: true };
  }

  async requestMembershipPlan(rawToken: string | undefined, membershipPlanId: string) {
    return this.buyPlanAsStudent(rawToken, {
      membershipPlanId,
      paymentMode: 'CASH',
      payNow: false,
    });
  }

  async buyPlanAsStudent(rawToken: string | undefined, input: StudentBuyPlanInput) {
    const portalSession = await this.authenticatePortalToken(rawToken);
    const { student } = portalSession;

    if(portalSession.academyJourney!=='student')throw new BadRequestException('Membership plans are only for regular students');
    if(input.payNow!==false)throw new BadRequestException('Online payment verification is not configured. Generate an invoice and pay the studio.');
    const plan = await prisma.membershipPlan.findFirst({
      where: {
        OR:[{batchId:null},{batch:{courseOfferings:{none:{course:{kind:'YTTC'}}},InstituteEnrollment_batchId_back:{none:{rel_courseId:{kind:'YTTC'}}}}}],
        id: input.membershipPlanId,
        tenantId: student.tenantId,
        isActive: true,
        deletedAt: null,
      },
    });

    if (!plan) {
      throw new NotFoundException('Selected plan is no longer active');
    }

    if(plan.homeBranchId&&plan.homeBranchId!==student.homeBranchId&&!plan.isMultiBranchValid)throw new BadRequestException('This plan is restricted to another branch. Contact the studio.');
    const fallbackUser = await prisma.organizationMember.findFirst({
      where: { tenantId: student.tenantId, status: 'ACTIVE', role: { in: ['OWNER', 'MANAGER'] } },
      select: { userId: true },
    });
    const actorUserId = fallbackUser?.userId || student.id;

    const pending=await prisma.taxInvoice.findFirst({where:{tenantId:student.tenantId,studentId:student.id,membershipPlanId:plan.id,status:{in:['ISSUED','PARTIALLY_PAID']}}});
    if(pending)return this.getDashboard(rawToken);
    await this.invoicesService.createInvoice(
      student.tenantId,
      {
        studentId: student.id,
        membershipPlanId: plan.id,
        discountAmount: 0,
        notes:
          `Requested plan from Student Portal (Pay at Studio): ${plan.name}`,
        lineItems: [
          {
            description: `${plan.name} (${plan.validityDays} days${
              plan.planType === 'COURSE_PACKAGE'
                ? ' · Monthly Course Auto-Enrolled'
                : plan.creditCount !== null
                ? ` · ${plan.creditCount} classes`
                : ' · Unlimited'
            })`,
            sacCode: plan.sacCode || '9992',
            quantity: 1,
            unitPrice: Number(plan.price),
            discountAmount: 0,
            taxRatePercent: Number(plan.taxRatePercent),
          },
        ],
      },
      actorUserId
    );


    return this.getDashboard(rawToken);
  }

  async logout(rawToken?: string) {
    if (!rawToken) return;
    const tokenHash = this.cryptoService.hashToken(rawToken);
    await prisma.studentPortalSession.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
