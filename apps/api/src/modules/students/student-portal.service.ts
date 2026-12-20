import {blocksRepeatPurchase,ownedPlanWhere,unsettledPlanWhere} from '../student-plans/purchase-policy.js';
import {testGatewayEnabled} from '../billing/razorpay-policy.js';
import {RazorpayService} from '../billing/razorpay.service.js';
import {assertStudentSessionOrigin} from '../../common/security/student-session-policy.js';
import { localAuthDebugEnabled } from '../../common/security/dev-auth-policy.js';
import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
  BadRequestException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { prisma, Prisma, BookingStatus, MembershipStatus } from '@yogaos/database';
import { classAttendanceModes } from '@yogaos/contracts';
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


const PIN_MAX_FAILURES = 5;
const PIN_LOCK_WINDOW_MS = 15 * 60 * 1000;
@Injectable()
export class StudentPortalService {
  constructor(
    private readonly cryptoService: CryptoService,
    private readonly bookingsService: BookingsService,
    private readonly invoicesService: InvoicesService,
    private readonly razorpay: RazorpayService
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
    if(!localAuthDebugEnabled())throw new BadRequestException('SMS delivery is not configured. Sign in with your Academy account or studio PIN.');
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
          studentName: '',
        })),
      };
    }

    if(matches.length!==1)throw new BadRequestException('Select your studio or contact the studio to resolve duplicate mobile records.');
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
      devOtp: localAuthDebugEnabled() ? otp : undefined,
    };
  }

  private async issuePortalSession(studentId: string, tenantId: string): Promise<string> {
    const linked=await prisma.student.findFirst({where:{id:studentId,tenantId,deletedAt:null},select:{academyUserId:true,courseApplications:{select:{id:true},take:1}}});
    if(!linked||linked.academyUserId||linked.courseApplications.length)throw new UnauthorizedException('Sign in with the Academy account used for your admission.');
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
    if(!localAuthDebugEnabled())throw new UnauthorizedException('SMS verification is not configured');
    const matches = await this.findMatchingStudents(input.mobilePhone, input.studioSlug);
    if (matches.length === 0) {
      throw new NotFoundException('No active student found with this mobile number');
    }
    if(matches.length!==1)throw new BadRequestException('Select your studio or contact the studio to resolve duplicate mobile records.');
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

    const consumed=await prisma.studentOtpChallenge.updateMany({where:{id:challenge.id,consumedAt:null,expiresAt:{gt:new Date()}},data:{consumedAt:new Date()}});
    if(consumed.count!==1)throw new UnauthorizedException('OTP already used or expired');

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
          studentName: '',
        })),
      };
    }

    if(matches.length!==1)throw new BadRequestException('Select your studio or contact the studio to resolve duplicate mobile records.');
    const student = matches[0];
    if (!student.portalPinHash) {
      throw new UnauthorizedException(
        'No PIN/password set yet. Please sign in once using Mobile OTP and set a PIN in your dashboard.'
      );
    }
    // Per-account lockout: a short PIN must not be guessable by spreading attempts across many IPs.
    const windowStart = new Date(Date.now() - PIN_LOCK_WINDOW_MS);
    const lastSuccess = await prisma.auditLog.findFirst({ where: { action: 'STUDENT_PIN_LOGIN_OK', resourceId: student.id, createdAt: { gte: windowStart } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } });
    const recentFailures = await prisma.auditLog.count({ where: { action: 'STUDENT_PIN_LOGIN_FAILED', resourceId: student.id, createdAt: { gte: lastSuccess?.createdAt ?? windowStart } } });
    if (recentFailures >= PIN_MAX_FAILURES) {
      throw new HttpException('Too many wrong PIN attempts. Try again in 15 minutes, or sign in with OTP.', HttpStatus.TOO_MANY_REQUESTS);
    }
    const ok = await this.cryptoService.comparePassword(input.pinOrPassword, student.portalPinHash);
    await prisma.auditLog.create({ data: { tenantId: student.tenantId, action: ok ? 'STUDENT_PIN_LOGIN_OK' : 'STUDENT_PIN_LOGIN_FAILED', resourceType: 'Student', resourceId: student.id } });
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

  async loginWithBookingToken(_input: StudentTokenLoginInput): Promise<never> {
    throw new UnauthorizedException('A class pass is only for joining its class. Sign in to your Academy account or use your studio PIN for dashboard access.');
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
    if (session.student.tenantId!==session.tenantId || session.student.deletedAt || session.organization.deletedAt || ['INACTIVE','SUSPENDED'].includes(session.student.status) || (session.student.status==='LEAD' && await prisma.courseApplication.count({where:{tenantId:session.tenantId,studentId:session.studentId}}))) {
      throw new UnauthorizedException('Student account is inactive');
    }

    await assertStudentSessionOrigin(session);
    return session;
  }

  async getInvoicePdfForStudent(rawToken: string | undefined, invoiceId: string) {
    const session = await this.authenticatePortalToken(rawToken);
    const owned = await prisma.taxInvoice.findFirst({
      where: { id: invoiceId, tenantId: session.tenantId, studentId: session.studentId },
      select: { id: true },
    });
    if (!owned) throw new NotFoundException('Invoice not found');
    return this.invoicesService.getInvoicePdf(session.tenantId, invoiceId);
  }

  async getBillingHistory(rawToken: string | undefined, pageInput: number) {
    const session = await this.authenticatePortalToken(rawToken);
    const page = Number.isInteger(pageInput) && pageInput > 0 ? Math.min(pageInput, 1000) : 1;
    const take = 20;
    const [invoices, payments] = await Promise.all([
      prisma.taxInvoice.findMany({
        where: { tenantId: session.tenantId, studentId: session.studentId },
        select: { id: true, invoiceNumber: true, issueDate: true, dueDate: true, totalAmount: true, amountPaid: true, balanceDue: true, status: true },
        orderBy: [{ issueDate: 'desc' }, { id: 'desc' }], skip: (page - 1) * take, take: take + 1,
      }),
      prisma.paymentTransaction.findMany({
        where: { tenantId: session.tenantId, studentId: session.studentId, status: 'COMPLETED' },
        select: { id: true, invoiceId: true, invoice: { select: { invoiceNumber: true } }, receiptNumber: true, amount: true, refundedAmount: true, paymentMode: true, paidAt: true, utrReference: true },
        orderBy: [{ paidAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * take, take: take + 1,
      }),
    ]);
    return {
      invoices: invoices.slice(0, take).map(i => ({ ...i, issueDate: i.issueDate.toISOString(), dueDate: i.dueDate?.toISOString() ?? null, totalAmount: Number(i.totalAmount), amountPaid: Number(i.amountPaid), balanceDue: Number(i.balanceDue) })),
      payments: payments.slice(0, take).map(p => ({ id: p.id, invoiceId: p.invoiceId, invoiceNumber: p.invoice?.invoiceNumber ?? null, receiptNumber: p.receiptNumber ?? p.id.slice(0, 8).toUpperCase(), amount: Number(p.amount), refundedAmount: Number(p.refundedAmount), paymentMode: p.paymentMode, paidAt: p.paidAt.toISOString(), utrReference: p.utrReference })),
      hasMoreInvoices: invoices.length > take,
      hasMorePayments: payments.length > take,
    };
  }

  async getDashboard(rawToken?: string): Promise<StudentPortalDashboard> {
    const portalSession = await this.authenticatePortalToken(rawToken);
    const { student, organization } = portalSession;
    const learningFilter=await this.learningSessionFilter(student.tenantId,student.id,portalSession.academyJourney);
    const now = new Date();
    const scheduleHorizon = new Date(now.getTime() + 15 * 24 * 60 * 60 * 1000);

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
      blockedInvoices,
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
          where: { tenantId: student.tenantId, studentId: student.id, deletedAt:null },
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
            startTimestamp: { lte: scheduleHorizon },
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
          take: 250,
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
            planType: { in: ['COURSE_PACKAGE', 'TIME_UNLIMITED'] },
            ...(portalSession.academyJourney==='student'?{OR:[{batchId:null},{batch:{courseOfferings:{none:{course:{kind:'YTTC'}}},InstituteEnrollment_batchId_back:{none:{rel_courseId:{kind:'YTTC'}}}}}]}:{id:{in:[]}}),
          },
          include: {
            batch: {
              select: {
                name: true,
                daysOfWeek: true,
                deliveryMode: true,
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
        prisma.taxInvoice.findMany({where:{tenantId:student.tenantId,studentId:student.id,membershipPlanId:{not:null},...unsettledPlanWhere()},select:{membershipPlanId:true}}),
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
          (r.trackingOutcome === 'UPCOMING' && new Date(r.endTimestamp) > now && r.sessionStatus !== 'COMPLETED') ||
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
        availableAttendanceModes: s.startTimestamp <= now ? [] :
          classAttendanceModes(s.deliveryMode).filter(mode =>
            courseBatchIds.has(s.batchId) ||
            activeValidMemberships.some(m =>
              m.startDate <= s.startTimestamp && m.expiryDate >= s.startTimestamp &&
              (m.isMultiBranchSnapshot || m.homeBranchId === s.branchId) &&
              (!m.batchIdSnapshot || m.batchIdSnapshot === s.batchId) &&
              (!m.attendanceModeSnapshot || m.attendanceModeSnapshot === mode) &&
              (m.planTypeSnapshot === 'TIME_UNLIMITED' || m.planTypeSnapshot === 'COURSE_PACKAGE' || (m.remainingCredits ?? 0) > 0)
            )
          ),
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
        meetingUrl: null,
      })),
      availablePlans: availablePlans.filter(p=>!memberships.some(m=>m.membershipPlanId===p.id&&!m.deletedAt&&blocksRepeatPurchase(m.status,m.expiryDate,now))&&!blockedInvoices.some(i=>i.membershipPlanId===p.id)).map((p) => ({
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
        attendanceMode: m.attendanceModeSnapshot,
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
          razorpayTestAvailable: portalSession.academyJourney==='student' && Boolean(i.membershipPlanId) && !i.academyCourseApplicationId && i.currency==='INR' && i.tenantId===process.env.RAZORPAY_TENANT_ID && testGatewayEnabled(process.env),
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
    if(portalSession.student.academyUserId||await prisma.courseApplication.count({where:{tenantId:portalSession.tenantId,studentId:portalSession.studentId}}))throw new BadRequestException('Manage your password through your Academy account.');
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
        planType: { in: ['COURSE_PACKAGE', 'TIME_UNLIMITED'] },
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

    if(await prisma.studentMembership.findFirst({where:{tenantId:student.tenantId,studentId:student.id,membershipPlanId:plan.id,...ownedPlanWhere(new Date())}}))throw new BadRequestException('You already own this package. Open your membership history.');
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

  async membershipPayment(rawToken:string|undefined,invoiceId:string,action:'start'|'verify'|'refresh',body?:unknown){
    const session=await this.authenticatePortalToken(rawToken);
    if(session.academyJourney!=='student')throw new BadRequestException('Regular student account required');
    const invoice=await prisma.taxInvoice.findFirst({where:{id:invoiceId,tenantId:session.tenantId,studentId:session.studentId,membershipPlanId:{not:null},academyCourseApplicationId:null}});
    if(!invoice)throw new NotFoundException('Membership invoice not found');
    const scope={tenantId:session.tenantId,studentId:session.studentId,invoiceId};
    if(action==='verify')return this.razorpay.verify(scope,body);if(action==='refresh')return this.razorpay.refresh(scope);return this.razorpay.start(scope);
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
