import {assertStudentSessionOrigin} from '../../common/security/student-session-policy.js';
import { isYttcTrainee } from '../institute/yttc-trainee.js';
import { localAuthDebugEnabled } from '../../common/security/dev-auth-policy.js';
import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { prisma, Prisma, BookingStatus } from '@yogaos/database';
import { OWNER_STUDENT_PASSWORD_PREFIX, getStudentPasswordHash, isOwnerStudentPassword } from './owner-student-password.js';
import { OwnerStudentPasswordSchema, type OwnerStudentPasswordInput, type OwnerStudentPasswordResult } from '@yogaos/contracts';
import { classAttendanceModes, effectiveStudentAccessConfig } from '@yogaos/contracts';
import type {
  StudentRequestOtpInput,
  StudentVerifyOtpInput,
  StudentPinLoginInput,
  StudentPortalDashboard,
  StudentV2Dashboard,
} from '@yogaos/contracts';
import type { StudentSelfProfile } from '@yogaos/contracts';
import { IMAGE_MIME, parseImageData } from '../../common/utils/image-data.js';
import * as crypto from 'crypto';
import { CryptoService } from '../../common/services/crypto.service.js';
import { AuditService } from '../../common/services/audit.service.js';
import { BookingsService } from '../bookings/bookings.service.js';
import { SessionAttendanceService } from "../classes/session-attendance.service.js";
import { ConductorV2Service } from "../conductor/conductor-v2.service.js";
import { OnlineClassroomService } from '../bookings/online-classroom.service.js';
import { InvoicesService } from '../billing/invoices.service.js';
import { onlineClassIsOpen } from '../../common/security/class-pass-policy.js';
import { classLengthMs, presenceView, STAFF_PREFIX, studentIdentity, type Presence } from '../classes/online-presence.js';
import { computeStudentTracking } from './student-tracking.util.js';
import type {
  StudentLoginAccessSummary,
  StudentActivationActionResponse,
} from '@yogaos/contracts';

function normalizePhone(phone: string): string {
  return phone.replace(/[^0-9+]/g, '').trim();
}

function phoneDigits(phone: string): string {
  return phone.replace(/\D/g, '');
}

/** Compared when no student matches, so that an unknown number takes as long as a wrong password. */
const UNKNOWN_STUDENT_HASH = '$2b$12$C6UzMDM.H6dfI/f/IKcEeO9gQ2pS7J6S2F5J7n0sX1pY3wR7K9n3u';
const PIN_MAX_FAILURES = 5;
const PIN_LOCK_WINDOW_MS = 15 * 60 * 1000;

@Injectable()
export class StudentPortalService {
  /** Per-account lockout: a short PIN must not be guessable by spreading attempts across many IPs. */
  private async assertPasswordNotLocked(studentId: string) {
    const windowStart = new Date(Date.now() - PIN_LOCK_WINDOW_MS);
    const lastSuccess = await prisma.auditLog.findFirst({ where: { action: 'STUDENT_PIN_LOGIN_OK', resourceId: studentId, createdAt: { gte: windowStart } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } });
    const recentFailures = await prisma.auditLog.count({ where: { action: 'STUDENT_PIN_LOGIN_FAILED', resourceId: studentId, createdAt: { gte: lastSuccess?.createdAt ?? windowStart } } });
    if (recentFailures >= PIN_MAX_FAILURES) {
      throw new HttpException('Too many wrong password attempts. Try again in 15 minutes, or sign in with OTP.', HttpStatus.TOO_MANY_REQUESTS);
    }
  }

  private async recordPasswordAttempt(tenantId: string, studentId: string, ok: boolean) {
    await prisma.auditLog.create({ data: { tenantId, action: ok ? 'STUDENT_PIN_LOGIN_OK' : 'STUDENT_PIN_LOGIN_FAILED', resourceType: 'Student', resourceId: studentId } });
  }

  constructor(
    private readonly cryptoService: CryptoService,
    private readonly bookingsService: BookingsService,
    private readonly invoicesService: InvoicesService,
    private readonly onlineClassroom: OnlineClassroomService,
    private readonly audit: AuditService,
    private readonly attendance?: SessionAttendanceService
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
    if (isOwnerStudentPassword(student.portalPinHash)) throw new UnauthorizedException("Use the password configured by your studio on the main sign-in page.");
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
    const rawToken = `st_${crypto.randomBytes(32).toString('hex')}`;
    const tokenHash = this.cryptoService.hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "Student" WHERE id = ${studentId} AND "tenantId" = ${tenantId} FOR UPDATE`;
      const linked = await tx.student.findFirst({
        where: { id: studentId, tenantId, deletedAt: null },
        select: { academyUserId: true, portalPinHash: true, courseApplications: { select: { id: true }, take: 1 } },
      });
      if (!linked || linked.academyUserId || linked.courseApplications.length || isOwnerStudentPassword(linked.portalPinHash)) {
        throw new UnauthorizedException('Sign in on the main login page with your current credentials.');
      }
      // A trainee the studio enrolled on a YTTC course gets the YTTC (training) workspace.
      const training = await isYttcTrainee(tx, tenantId, studentId);
      await tx.studentPortalSession.create({ data: { studentId, tenantId, tokenHash, expiresAt, academyJourney: training ? 'training' : 'student' } });
    });

    return rawToken;
  }

  /** The student's own dashboard for the studio owner, without the student's password. Read only (see OwnerViewGuard). */
  async openOwnerView(tenantId: string, studentId: string, ownerSessionId: string) {
    const student = await prisma.student.findFirst({
      where: { id: studentId, tenantId, deletedAt: null },
      select: { id: true, homeBranchId: true, fullName: true, status: true, academyUser: { select: { academyJourney: true } } },
    });
    if (!student) throw new NotFoundException('Student not found in this organization');
    if (['INACTIVE', 'SUSPENDED'].includes(student.status)) throw new BadRequestException('This student is not active, so their own dashboard is closed.');
    const academyJourney = student.academyUser?.academyJourney !== 'student' && (await isYttcTrainee(prisma, tenantId, studentId)) ? 'training' : 'student';
    const token = `st_${crypto.randomBytes(32).toString('hex')}`;
    const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000);
    await prisma.studentPortalSession.create({ data: { studentId, tenantId, tokenHash: this.cryptoService.hashToken(token), expiresAt, academyJourney, viewerSessionId: ownerSessionId } });
    return { homeBranchId: student.homeBranchId, view: { token, academyJourney, fullName: student.fullName, expiresAt: expiresAt.toISOString() } };
  }

  async verifyOtp(input: StudentVerifyOtpInput) {
    if(!localAuthDebugEnabled())throw new UnauthorizedException('SMS verification is not configured');
    const matches = await this.findMatchingStudents(input.mobilePhone, input.studioSlug);
    if (matches.length === 0) {
      throw new NotFoundException('No active student found with this mobile number');
    }
    if(matches.length!==1)throw new BadRequestException('Select your studio or contact the studio to resolve duplicate mobile records.');
    const student = matches[0];
    if (isOwnerStudentPassword(student.portalPinHash)) throw new UnauthorizedException("Use the password configured by your studio on the main sign-in page.");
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

  /**
   * Checks the password against every matching student and answers the same way for "unknown", "no password" and
   * "wrong password". Studio names are only shown to someone who knows the password.
   */
  private async loginAmong<T extends { id: string; tenantId: string; fullName: string; mobilePhone: string; email: string | null; portalPinHash: string | null; academyUserId: string | null; organization: { id: string; name: string; slug: string; timezone: string } }>(matches: T[], password: string, wrong: string) {
    const usable = matches.filter((m) => m.portalPinHash && !m.academyUserId && !isOwnerStudentPassword(m.portalPinHash));
    if (!usable.length) await this.cryptoService.comparePassword(password, UNKNOWN_STUDENT_HASH);
    const right: T[] = [];
    let locked: unknown;
    for (const m of usable) {
      try { await this.assertPasswordNotLocked(m.id); } catch (e) { locked = e; continue; }
      const ok = await this.cryptoService.comparePassword(password, m.portalPinHash!);
      await this.recordPasswordAttempt(m.tenantId, m.id, ok);
      if (ok) right.push(m);
    }
    if (!right.length) throw locked ?? new UnauthorizedException(wrong);
    if (right.length > 1) {
      return { requiresStudioSelection: true, studios: right.map((m) => ({ slug: m.organization.slug, name: m.organization.name, studentName: '' })) };
    }
    const student = right[0]!;
    const token = await this.issuePortalSession(student.id, student.tenantId);
    return {
      requiresStudioSelection: false,
      token,
      student: { id: student.id, fullName: student.fullName, mobilePhone: student.mobilePhone, email: student.email },
      studio: student.organization,
    };
  }

  async loginWithPin(input: StudentPinLoginInput) {
    const matches = await this.findMatchingStudents(input.mobilePhone, input.studioSlug);
    return this.loginAmong(matches, input.pinOrPassword, 'Invalid mobile number or PIN/password. If you have no PIN yet, ask your studio.');
  }

  private async learningSessionFilter(tenantId:string,studentId:string,journey:string):Promise<Prisma.ClassSessionInstanceWhereInput>{
    const training=journey!=='student';
    if(training){const rows=await prisma.instituteEnrollment.findMany({where:{tenantId,studentId,status:{in:['ACTIVE','COMPLETED']},batchId:{not:null},rel_courseId:{kind:'YTTC'}},select:{batchId:true}});return {batchId:{in:rows.flatMap(r=>r.batchId?[r.batchId]:[])}};}
    return {OR:[{batchId:null},{batch:{OR:[{category:{not:'YTTC'}},{enrollments:{some:{studentId}}}],courseOfferings:{none:{course:{kind:'YTTC'}}},InstituteEnrollment_batchId_back:{none:{rel_courseId:{kind:'YTTC'}}}}}]};
  }
  async resolvePortalSession(rawToken?: string) {
    return this.authenticatePortalToken(rawToken);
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
      upcomingStudioSessions,
      studentInvoices,
      studentPayments,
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
        prisma.taxInvoice.aggregate({where:{tenantId:student.tenantId,studentId:student.id,status:{not:'VOID'}},_sum:{totalAmount:true,balanceDue:true}}),
        prisma.paymentTransaction.aggregate({where:{tenantId:student.tenantId,studentId:student.id,status:'COMPLETED'},_sum:{amount:true}}),
      ]);

    const activeCourseEnrollments=await prisma.instituteEnrollment.findMany({where:{tenantId:student.tenantId,studentId:student.id,status:'ACTIVE',batchId:{not:null},rel_courseId:{kind:portalSession.academyJourney==='student'?{not:'YTTC'}:'YTTC'}},select:{batchId:true}});
    const courseBatchIds=new Set(activeCourseEnrollments.map(e=>e.batchId));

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
        availableAttendanceModes:
          s.startTimestamp <= now || !s.batchId || !courseBatchIds.has(s.batchId)
            ? []
            : classAttendanceModes(s.deliveryMode),
        className: s.classType?.name ?? 'Yoga Class',
        branchName: s.branch.name,
        roomName: s.room?.name ?? 'Studio',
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
          razorpayTestAvailable: false,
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
    if (isOwnerStudentPassword(portalSession.student.portalPinHash)) throw new ForbiddenException("Ask your studio owner to reset your password.");
    const hash = await this.cryptoService.hashPassword(pinOrPassword.trim());
    const updated = await prisma.student.updateMany({
      where: { id: portalSession.student.id, portalPinHash: portalSession.student.portalPinHash },
      data: { portalPinHash: hash },
    });
    if (!updated.count) throw new ForbiddenException("Password changed. Sign in again.");
    return { updated: true };
  }

  /**
   * V2 Enrollment-based Student Dashboard (strictly self-scoped from authenticated token).
   * Excludes staff-only health details and other students' records.
   */
  async getV2Dashboard(rawToken?: string): Promise<StudentV2Dashboard> {
    const portal = await this.authenticatePortalToken(rawToken);
    return this.getOwnV2Dashboard(portal.tenantId, portal.studentId);
  }

  /** The student's own view: the shared dashboard plus their own emergency contact, which they can edit. */
  private async getOwnV2Dashboard(tenantId: string, studentId: string): Promise<StudentV2Dashboard> {
    const [dashboard, contact] = await Promise.all([
      this.getV2DashboardForStudent(tenantId, studentId),
      prisma.student.findFirstOrThrow({
        where: { id: studentId, tenantId },
        select: {
          emergencyContactName: true,
          emergencyContactPhone: true,
          emergencyContactRelation: true,
        },
      }),
    ]);
    return { ...dashboard, student: { ...dashboard.student, ...contact } };
  }

  /**
   * Shared V2 Dashboard loader used by both student self-login and
   * server-authorized Owner delegated access. Never returns health/guardian fields.
   */
  async getV2DashboardForStudent(
    tenantId: string,
    studentId: string
  ): Promise<StudentV2Dashboard> {
    const [student, organization] = await Promise.all([
      prisma.student.findFirst({
        where: { id: studentId, tenantId, deletedAt: null },
        select: {
          id: true,
          fullName: true,
          mobilePhone: true,
          email: true,
          dateOfBirth: true,
          gender: true,
          status: true,
          createdAt: true,
          billingAddress: true,
          billingStateCode: true,
          homeBranchId: true,
          homeBranch: { select: { name: true } },
        },
      }),
      prisma.organization.findFirst({
        where: { id: tenantId, deletedAt: null },
        select: { id: true, name: true, slug: true, timezone: true },
      }),
    ]);

    if (!student || !organization) {
      throw new NotFoundException('Student not found in this organization');
    }

    const now = new Date();

    const [enrollments, attendanceRows] = await Promise.all([
      prisma.batchEnrollment.findMany({
        where: {
          tenantId,
          studentId,
          status: { in: ['ACTIVE', 'PAUSED', 'COMPLETED'] },
        },
        include: {
          batch: {
            include: {
              branch: { select: { name: true } },
              instructor: { select: { fullName: true } },
              weeklySlots: {
                where: { isActive: true },
                include: { instructor: { select: { fullName: true } } },
                orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
              },
            },
          },
          pricingPackage: { select: { name: true } },
        },
        orderBy: [{ status: 'asc' }, { enrolledAt: 'desc' }],
      }),
      prisma.sessionAttendance.findMany({
        where: { tenantId, studentId },
        include: {
          session: {
            select: {
              sessionDate: true,
              title: true,
              batchId: true,
              batch: { select: { name: true } },
            },
          },
        },
        orderBy: { session: { sessionDate: 'desc' } },
        take: 100,
      }),
    ]);

    const activeEnrollments = enrollments.filter((e) => e.status === 'ACTIVE');
    const activeBatchIds = Array.from(new Set(activeEnrollments.map((e) => e.batchId)));

    const candidateSessions = activeBatchIds.length
      ? await prisma.classSessionInstance.findMany({
          where: {
            tenantId,
            batchId: { in: activeBatchIds },
            // The last month of past classes (to show attended / missed) and the next ~70 days.
            endTimestamp: { gte: new Date(now.getTime() - 31 * 24 * 60 * 60 * 1000) },
            // Enough to cover the rest of this month and all of next month on the student's calendar.
            startTimestamp: { lte: new Date(now.getTime() + 70 * 24 * 60 * 60 * 1000) },
          },
          include: {
            batch: { select: { name: true } },
            branch: { select: { name: true } },
            instructor: { select: { fullName: true } },
            attachedSequenceVersion: {
              select: { id: true, status: true, versionNumber: true, sequence: { select: { title: true, deletedAt: true } } },
            },
            conductorV2Session: { select: { status: true, sequenceVersionId: true } },
          },
          orderBy: { startTimestamp: 'asc' },
          take: 400,
        })
      : [];

    // The student's own attendance for each class: attended, missed, excused, or not marked yet.
    const attendanceBySession = new Map(attendanceRows.map((row) => [row.sessionInstanceId, row.status]));
    const attendanceFor = (s: { id: string; status: string; deliveryMode: string; endTimestamp: Date }) => {
      const marked = attendanceBySession.get(s.id);
      if (marked === 'PRESENT' || marked === 'LATE') return 'ATTENDED' as const;
      if (marked === 'ABSENT') return 'MISSED' as const;
      if (marked === 'EXCUSED') return 'EXCUSED' as const;
      if (s.status === 'CANCELLED') return null;
      const over = s.status === 'COMPLETED' || s.endTimestamp <= now;
      if (!over) return null;
      // Online joins are recorded automatically, so no record means the student did not join.
      return s.deliveryMode === 'OFFLINE' ? ('NOT_MARKED' as const) : ('MISSED' as const);
    };

    // Time in the video room: the student's own, and staff only to know how long the class ran.
    const me = studentIdentity(studentId), presenceBySession = new Map<string, Presence[]>();
    for (const p of await prisma.onlinePresence.findMany({
      where: { sessionInstanceId: { in: candidateSessions.filter((s) => s.deliveryMode !== 'OFFLINE').map((s) => s.id) }, OR: [{ identity: me }, { identity: { startsWith: STAFF_PREFIX } }] },
    })) presenceBySession.set(p.sessionInstanceId, [...(presenceBySession.get(p.sessionInstanceId) ?? []), p]);
    const onlineTime = (s: (typeof candidateSessions)[number]) => {
      const rows = presenceBySession.get(s.id) ?? [];
      return presenceView(rows.find((p) => p.identity === me), classLengthMs(s, rows));
    };

    const allSessions = candidateSessions
      .filter((s) => {
        if (!s.batchId) return false;
        const sessionDay = s.sessionDate.toISOString().slice(0, 10);
        return activeEnrollments.some((enr) => {
          if (enr.batchId !== s.batchId) return false;
          if (enr.startDate && enr.startDate.toISOString().slice(0, 10) > sessionDay) return false;
          if (enr.endDate && enr.endDate.toISOString().slice(0, 10) < sessionDay) return false;
          return true;
        });
      })
      .map((s) => {
        const isOnlineOrHybrid = s.deliveryMode === 'ONLINE' || s.deliveryMode === 'HYBRID';
        let joinWindowState: 'NOT_APPLICABLE' | 'UPCOMING' | 'OPEN' | 'ENDED' | 'CANCELLED' =
          'NOT_APPLICABLE';
        if (s.status === 'CANCELLED') joinWindowState = 'CANCELLED';
        else if (!isOnlineOrHybrid) joinWindowState = 'NOT_APPLICABLE';
        else if (s.status === 'COMPLETED' || s.endTimestamp <= now) joinWindowState = 'ENDED';
        else if (onlineClassIsOpen(s, now)) joinWindowState = 'OPEN';
        else joinWindowState = 'UPCOMING';

        return {
          id: s.id,
          batchId: s.batchId!,
          batchName: s.batch?.name ?? '',
          branchName: s.branch.name,
          title: s.title || s.batch?.name || 'Class Session',
          description: s.description ?? null,
          instructorName: s.instructor.fullName,
          sessionDate: s.sessionDate.toISOString().slice(0, 10),
          startTimestamp: s.startTimestamp.toISOString(),
          endTimestamp: s.endTimestamp.toISOString(),
          deliveryMode: s.deliveryMode,
          status: s.status,
          isMakeup: s.isMakeup,
          cancellationReason: s.cancellationReason ?? null,
          sequenceTitle: s.attachedSequenceVersion?.status === "PUBLISHED" && !s.attachedSequenceVersion.sequence.deletedAt
            ? `${s.attachedSequenceVersion.sequence.title} · v${s.attachedSequenceVersion.versionNumber}`
            : null,
          canJoinLive: joinWindowState === 'OPEN' && this.studentAccess(s).classTimeAccess,
          canViewLivePresentation: Boolean(this.studentAccess(s).livePresentation && s.attachedSequenceVersion?.status === 'PUBLISHED' && !s.attachedSequenceVersion.sequence.deletedAt && s.conductorV2Session && ['RUNNING','PAUSED'].includes(s.conductorV2Session.status) && s.conductorV2Session.sequenceVersionId === s.attachedSequenceVersion.id && !['CANCELLED','COMPLETED'].includes(s.status)),
          joinWindowState,
          studentAccess: this.studentAccess(s),
          attendanceStatus: attendanceFor(s),
          onlineTime: onlineTime(s),
        };
      });
    const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
    const nowIso = now.toISOString();
    const upcomingSessions = allSessions.filter((s) => s.endTimestamp >= dayAgo);
    const pastSessions = allSessions
      .filter((s) => s.status !== 'CANCELLED' && (s.status === 'COMPLETED' || s.endTimestamp < nowIso))
      .reverse();

    const nextClass =
      upcomingSessions.find(
        (s) => s.status !== 'CANCELLED' && s.status !== 'COMPLETED' && new Date(s.endTimestamp) >= now
      ) ?? null;

    const attendanceSummary = {
      present: 0,
      absent: 0,
      late: 0,
      excused: 0,
      totalMarked: attendanceRows.length,
    };
    const attendanceHistory = attendanceRows.map((row) => {
      if (row.status === 'PRESENT') attendanceSummary.present++;
      else if (row.status === 'ABSENT') attendanceSummary.absent++;
      else if (row.status === 'LATE') attendanceSummary.late++;
      else if (row.status === 'EXCUSED') attendanceSummary.excused++;
      return {
        id: row.id,
        sessionInstanceId: row.sessionInstanceId,
        batchId: row.session.batchId ?? null,
        batchName: row.session.batch?.name ?? null,
        sessionDate: row.session.sessionDate.toISOString().slice(0, 10),
        sessionTitle: row.session.title || row.session.batch?.name || 'Class Session',
        status: row.status,
        recordedAt: row.recordedAt.toISOString(),
        notes: row.notes ?? null,
      };
    });

    return {
      student: {
        id: student.id,
        fullName: student.fullName,
        mobilePhone: student.mobilePhone,
        email: student.email ?? null,
        homeBranchName: student.homeBranch.name,
        dateOfBirth: student.dateOfBirth ? student.dateOfBirth.toISOString().slice(0, 10) : null,
        gender: student.gender ?? null,
        status: student.status as any,
        joinedAt: student.createdAt.toISOString(),
        billingAddress: (student.billingAddress as Record<string, any> | null) ?? null,
        billingStateCode: student.billingStateCode ?? null,
      },
      studio: {
        id: organization.id,
        name: organization.name,
        slug: organization.slug,
        timezone: organization.timezone,
      },
      enrollments: enrollments.map((e) => ({
        id: e.id,
        batchId: e.batchId,
        batchName: e.batch.name,
        batchDescription: e.batch.description ?? null,
        category: e.batch.category,
        customCategoryLabel: e.batch.customCategoryLabel ?? null,
        deliveryMode: e.batch.deliveryMode,
        branchName: e.batch.branch.name,
        defaultTeacherName: e.batch.instructor?.fullName ?? null,
        status: e.status,
        enrolledAt: e.enrolledAt.toISOString(),
        startDate: e.startDate ? e.startDate.toISOString() : null,
        endDate: e.endDate ? e.endDate.toISOString() : null,
        pricingPackageLabel: e.pricingPackage?.name ?? null,
        weeklySlots: e.batch.weeklySlots.map((slot) => ({
          id: slot.id,
          dayOfWeek: slot.dayOfWeek,
          startTime: slot.startTime,
          endTime: slot.endTime,
          title: slot.title ?? null,
          description: slot.description ?? null,
          instructorName: slot.instructor?.fullName ?? e.batch.instructor?.fullName ?? null,
          isActive: slot.isActive,
        })),
      })),
      upcomingSessions,
      pastSessions,
      nextClass,
      attendanceHistory,
      attendanceSummary,
    };
  }

  async getEnrolledStudentVideoAccess(rawToken: string | undefined, sessionId: string) {
    const portal = await this.authenticatePortalToken(rawToken);
    return this.onlineClassroom.issueEnrolledStudentAccess(
      portal.tenantId,
      portal.studentId,
      portal.student.fullName,
      sessionId
    );
  }

  async confirmClassJoin(rawToken: string | undefined, sessionId: string) {
    const portal = await this.authenticatePortalToken(rawToken);
    const session = await this.loadAuthorizedStudentSession(portal.tenantId, portal.studentId, sessionId);
    if (session.deliveryMode === "OFFLINE" || !this.studentAccess(session).classTimeAccess || !onlineClassIsOpen(session, new Date())) throw new ForbiddenException('Class entry is unavailable');
    await this.onlineClassroom.assertEnrolledStudentConnected(sessionId, portal.studentId);
    if (!this.attendance) throw new BadRequestException('Attendance service unavailable');
    return this.attendance.recordVerifiedJoin(portal.tenantId, sessionId, portal.studentId);
  }

  private async loadAuthorizedStudentSession(tenantId: string, studentId: string, sessionId: string) {
    const session = await prisma.classSessionInstance.findFirst({
      where: { id: sessionId, tenantId, organization: { deletedAt: null }, branch: { deletedAt: null } },
      include: {
        batch: { select: { id: true, name: true } },
        attachedSequenceVersion: {
          select: {
            id: true,
            tenantId: true,
            status: true,
            versionNumber: true,
            totalEstimatedDurationSecs: true,
            timelineSnapshot: true,
            sequence: { select: { title: true, deletedAt: true } },
          },
        },
        conductorV2Session: {
          select: {
            id: true,
            status: true,
            positionMs: true,
            accumulatedMs: true,
            resumedAt: true,
            timelineSnapshot: true,
            sequenceVersionId: true,
            updatedAt: true,
          },
        },
      },
    });
    if (!session) {
      throw new NotFoundException('Class session not found.');
    }
    if (!session.batchId) {
      throw new BadRequestException('This session is not linked to an enrolled batch.');
    }

    const sessionDay = session.sessionDate.toISOString().slice(0, 10);
    const enrollments = await prisma.batchEnrollment.findMany({
      where: {
        tenantId,
        batchId: session.batchId,
        branchId: session.branchId,
        studentId,
        status: 'ACTIVE',
      },
      select: { id: true, startDate: true, endDate: true },
    });
    const eligible = enrollments.some((enr) => {
      if (enr.startDate && enr.startDate.toISOString().slice(0, 10) > sessionDay) return false;
      if (enr.endDate && enr.endDate.toISOString().slice(0, 10) < sessionDay) return false;
      return true;
    });
    if (!eligible) {
      throw new BadRequestException('An active batch enrollment covering this class date is required.');
    }

    return session;
  }

  private studentAccess(session: { studentAccessConfig?: unknown }) {
    return effectiveStudentAccessConfig(session.studentAccessConfig);
  }

  /**
   * Issue 4: Read-only published Sequence viewer for actively enrolled students.
   * Strictly excludes unpublished/deleted sequences and never exposes edit or teacher controls.
   */
  async getSessionSequenceForStudent(rawToken: string | undefined, sessionId: string) {
    const portal = await this.authenticatePortalToken(rawToken);
    const session = await this.loadAuthorizedStudentSession(
      portal.tenantId,
      portal.studentId,
      sessionId
    );
    const seqVer = session.attachedSequenceVersion;
    if (!this.studentAccess(session).viewSequence) throw new NotFoundException('Sequence viewing is unavailable for this class.');
    if (session.status === 'CANCELLED' || !seqVer || seqVer.tenantId !== portal.tenantId || seqVer.status !== 'PUBLISHED' || seqVer.sequence.deletedAt) {
      throw new NotFoundException('No published practice sequence is available for this class.');
    }

    const snap = (seqVer.timelineSnapshot ?? {}) as {
      totalDurationMs?: number;
      items?: Array<{ id?: string; title?: string; label?: string; type?: string; startMs?: number; durationMs?: number; config?: { title?: string; label?: string } }>;
    };
    const items = Array.isArray(snap.items)
      ? [...snap.items]
          .sort((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0))
          .map((item, idx) => ({
            id: String(item.id ?? `step-${idx}`),
            title: String(item.title || item.label || item.config?.title || item.config?.label || item.type || `Step ${idx + 1}`),
            type: String(item.type || 'ACTIVITY'),
            startMs: Number(item.startMs ?? 0),
            durationMs: Number(item.durationMs ?? 0),
          }))
      : [];

    return {
      readOnly: true as const,
      sessionId: session.id,
      batchName: session.batch?.name ?? '',
      classTitle: session.title || session.batch?.name || 'Class Session',
      sessionStatus: session.status,
      sequenceTitle: seqVer.sequence.title,
      versionNumber: seqVer.versionNumber,
      totalEstimatedDurationSecs: seqVer.totalEstimatedDurationSecs,
      totalDurationMs: Number(snap.totalDurationMs ?? seqVer.totalEstimatedDurationSecs * 1000),
      items,
      hasLivePresentation: Boolean(
        this.studentAccess(session).livePresentation && session.conductorV2Session &&
          ["RUNNING", "PAUSED"].includes(session.conductorV2Session.status)
      ),
    };
  }

  /**
   * Issue 5: Read-only live Teacher-to-Student Conductor V2 presentation sync.
   * Students receive current active step & position and can NEVER send control commands.
   */
  async getLivePresentationForStudent(rawToken: string | undefined, sessionId: string) {
    const portal = await this.authenticatePortalToken(rawToken);
    const session = await this.loadAuthorizedStudentSession(
      portal.tenantId,
      portal.studentId,
      sessionId
    );
    const seqVer = session.attachedSequenceVersion;
    if (!this.studentAccess(session).livePresentation) throw new NotFoundException('Live presentation is unavailable for this class.');
    const conductor = session.conductorV2Session;
    if (!seqVer || seqVer.tenantId !== portal.tenantId || seqVer.status !== "PUBLISHED" || seqVer.sequence.deletedAt || (conductor && conductor.sequenceVersionId !== seqVer.id)) throw new NotFoundException("Published presentation unavailable.");

    if (!conductor || session.status === 'CANCELLED') {
      return {
        active: false,
        readOnly: true as const,
        sessionId: session.id,
        sessionStatus: session.status,
        conductorStatus: conductor ? conductor.status : 'NOT_STARTED',
        sequenceTitle: seqVer?.sequence.title ?? null,
        versionNumber: seqVer?.versionNumber ?? null,
        positionMs: 0,
        totalDurationMs: 0,
        activeStep: null,
        nextStep: null,
        updatedAt: new Date().toISOString(),
      };
    }

    const snap = (conductor.timelineSnapshot ?? {}) as {
      totalDurationMs?: number;
      items?: Array<{ id?: string; title?: string; label?: string; type?: string; startMs?: number; durationMs?: number; config?: { title?: string; label?: string } }>;
    };
    const items = Array.isArray(snap.items)
      ? [...snap.items].sort((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0))
      : [];
    const totalDurationMs = Number(
      snap.totalDurationMs ?? (seqVer?.totalEstimatedDurationSecs ?? 0) * 1000
    );

    const effectivePosMs =
      conductor.status === 'RUNNING' && conductor.resumedAt
        ? Math.min(
            totalDurationMs || Number.MAX_SAFE_INTEGER,
            conductor.accumulatedMs + Math.max(0, Date.now() - conductor.resumedAt.getTime())
          )
        : Math.min(totalDurationMs || Number.MAX_SAFE_INTEGER, conductor.positionMs);

    const activeItem =
      items.find((i) => {
        const start = Number(i.startMs ?? 0);
        const dur = Number(i.durationMs ?? 0);
        return start <= effectivePosMs && effectivePosMs < start + dur;
      }) ?? null;

    const nextItem =
      items.find((i) => Number(i.startMs ?? 0) > effectivePosMs) ?? null;

    const active =
      session.status !== 'COMPLETED' &&
      ['RUNNING', 'PAUSED'].includes(conductor.status);

    return {
      active,
      display: active ? await new ConductorV2Service(this.audit).get(portal.tenantId, conductor.id) : null,
      readOnly: true as const,
      sessionId: session.id,
      sessionStatus: session.status,
      conductorStatus: conductor.status,
      sequenceTitle: seqVer?.sequence.title ?? null,
      versionNumber: seqVer?.versionNumber ?? null,
      positionMs: Math.round(effectivePosMs),
      totalDurationMs,
      activeStep: activeItem
        ? {
            id: String(activeItem.id ?? ''),
            title: String(activeItem.title || activeItem.label || activeItem.config?.title || activeItem.config?.label || activeItem.type || 'Current Step'),
            type: String(activeItem.type || 'ACTIVITY'),
            elapsedMs: Math.max(0, Math.round(effectivePosMs - Number(activeItem.startMs ?? 0))),
            remainingMs: Math.max(
              0,
              Math.round(Number(activeItem.startMs ?? 0) + Number(activeItem.durationMs ?? 0) - effectivePosMs)
            ),
          }
        : null,
      nextStep: nextItem
        ? {
            id: String(nextItem.id ?? ''),
            title: String(nextItem.title || nextItem.label || nextItem.config?.title || nextItem.config?.label || nextItem.type || 'Next Step'),
            type: String(nextItem.type || 'ACTIVITY'),
          }
        : null,
      updatedAt: conductor.updatedAt.toISOString(),
    };
  }

  async getSelfProfile(rawToken?: string): Promise<StudentSelfProfile> {
    const { student, organization } = await this.authenticatePortalToken(rawToken);
    const photo = await prisma.studentPhoto.findUnique({ where: { studentId: student.id }, select: { mimeType: true, data: true } });
    return {
      fullName: student.fullName, email: student.email, mobilePhone: student.mobilePhone, joinedAt: student.createdAt.toISOString(),
      studioName: organization.name, branchName: student.homeBranch.name, timezone: organization.timezone,
      photo: photo ? `data:${photo.mimeType};base64,${Buffer.from(photo.data).toString('base64')}` : null,
    };
  }

  /** Saves the photo the student chose, or removes it when `photo` is null. */
  async setProfilePhoto(rawToken: string | undefined, photo: unknown) {
    const portal = await this.authenticatePortalToken(rawToken);
    if (photo === null) await prisma.studentPhoto.deleteMany({ where: { studentId: portal.studentId } });
    else {
      const { type, data } = parseImageData(photo, 1);
      const saved = { tenantId: portal.tenantId, mimeType: IMAGE_MIME[type], data: new Uint8Array(data) };
      await prisma.studentPhoto.upsert({ where: { studentId: portal.studentId }, create: { studentId: portal.studentId, ...saved }, update: saved });
    }
    await this.audit.log({ tenantId: portal.tenantId, branchId: portal.student.homeBranchId, action: 'STUDENT_SELF_PROFILE_UPDATED', resourceType: 'Student', resourceId: portal.studentId, details: { updatedFields: ['photo'], result: 'SUCCESS' } });
    return { saved: true };
  }

  async updateSelfProfile(
    rawToken: string | undefined,
    input: {
      fullName?: string;
      mobilePhone?: string;
      email?: string | null;
      dateOfBirth?: string | null;
      gender?: string | null;
      billingAddress?: Record<string, any> | null;
      emergencyContactName?: string;
      emergencyContactPhone?: string;
      emergencyContactRelation?: string;
    }
  ) {
    const portal = await this.authenticatePortalToken(rawToken);
    const data: Prisma.StudentUpdateInput = {};

    if (input.fullName !== undefined) data.fullName = input.fullName.trim();
    if (input.mobilePhone !== undefined) data.mobilePhone = normalizePhone(input.mobilePhone);
    if (input.email !== undefined) data.email = input.email ? input.email.trim().toLowerCase() : null;
    if (input.gender !== undefined) data.gender = input.gender ? input.gender.trim() : null;
    if (input.dateOfBirth !== undefined) {
      if (input.dateOfBirth) {
        const parsed = new Date(input.dateOfBirth);
        if (Number.isNaN(parsed.getTime())) {
          throw new BadRequestException('Invalid date of birth.');
        }
        data.dateOfBirth = parsed;
      } else {
        data.dateOfBirth = null;
      }
    }
    if (input.billingAddress !== undefined) {
      data.billingAddress = input.billingAddress
        ? (input.billingAddress as Prisma.InputJsonValue)
        : Prisma.JsonNull;
    }
    if (input.emergencyContactName !== undefined) {
      data.emergencyContactName = input.emergencyContactName.trim();
    }
    if (input.emergencyContactPhone !== undefined) {
      data.emergencyContactPhone = input.emergencyContactPhone.trim();
    }
    if (input.emergencyContactRelation !== undefined) {
      data.emergencyContactRelation = input.emergencyContactRelation.trim();
    }

    await prisma.student.update({
      where: { id: portal.studentId },
      data,
    });

    await this.audit.log({
      tenantId: portal.tenantId,
      branchId: portal.student.homeBranchId,
      action: 'STUDENT_SELF_PROFILE_UPDATED',
      resourceType: 'Student',
      resourceId: portal.studentId,
      details: {
        updatedFields: Object.keys(data),
        result: 'SUCCESS',
      },
    });

    const refreshed = await this.getOwnV2Dashboard(portal.tenantId, portal.studentId);
    return refreshed.student;
  }

  // ---------------------------------------------------------------------------
  // Phase 5E: Student Portal Activation & PIN Reset Management
  // ---------------------------------------------------------------------------

  async setOwnerStudentPassword(tenantId: string, studentId: string, actorUserId: string, input: OwnerStudentPasswordInput): Promise<OwnerStudentPasswordResult> {
    const validated = OwnerStudentPasswordSchema.parse(input);
    const student = await prisma.student.findFirst({
      where: { id: studentId, tenantId, deletedAt: null, organization: { deletedAt: null } },
      select: { id: true, homeBranchId: true, email: true, mobilePhone: true, status: true, portalPinHash: true, academyUserId: true, courseApplications: { select: { id: true }, take: 1 } },
    });
    if (!student) throw new NotFoundException("Student not found in this organization");
    if (student.academyUserId || student.courseApplications.length) throw new BadRequestException("This student uses their Academy account credentials.");
    if (["INACTIVE", "SUSPENDED"].includes(student.status)) throw new BadRequestException("Student account is inactive.");
    const loginId = student.email?.trim() || student.mobilePhone.trim();
    if (!loginId) throw new BadRequestException("A registered email or mobile number is required.");
    let password = validated.mode === "generate" ? String(crypto.randomInt(0, 100_000_000)).padStart(8, "0") : validated.password;
    if (student.portalPinHash) {
      const previousHash = getStudentPasswordHash(student.portalPinHash);
      while (await this.cryptoService.comparePassword(password, previousHash)) {
        if (validated.mode === 'manual') throw new BadRequestException('Choose a different password.');
        password = String(crypto.randomInt(0, 100_000_000)).padStart(8, '0');
      }
    }
    const hash = OWNER_STUDENT_PASSWORD_PREFIX + await this.cryptoService.hashPassword(password);
    const now = new Date();
    await prisma.$transaction(async tx => {
      const changed = await tx.student.updateMany({ where: { id: student.id, tenantId, deletedAt: null, status: { notIn: ["INACTIVE", "SUSPENDED"] }, portalPinHash: student.portalPinHash, academyUserId: null, courseApplications: { none: {} } }, data: { portalPinHash: hash } });
      if (changed.count !== 1) throw new BadRequestException("Student account is no longer eligible.");
      await tx.studentActivationToken.updateMany({ where: { tenantId, studentId, consumedAt: null, revokedAt: null }, data: { revokedAt: now } });
      await tx.studentPortalSession.updateMany({ where: { tenantId, studentId, revokedAt: null }, data: { revokedAt: now } });
    });
    await this.audit.log({ tenantId, branchId: student.homeBranchId, userId: actorUserId, action: "STUDENT_OWNER_PASSWORD_SET", resourceType: "Student", resourceId: studentId, details: { mode: validated.mode } });
    return { loginId, configured: true, ...(validated.mode === "generate" ? { generatedPassword: password } : {}) };
  }

  async getLoginAccessSummary(
    tenantId: string,
    studentId: string
  ): Promise<StudentLoginAccessSummary> {
    const student = await prisma.student.findFirst({
      where: { id: studentId, tenantId, deletedAt: null },
      select: {
        id: true,
        fullName: true,
        mobilePhone: true,
        email: true,
        portalPinHash: true,
        academyUserId: true,
        status: true,
        courseApplications: { select: { id: true }, take: 1 },
      },
    });
    if (!student) {
      throw new NotFoundException('Student not found in this organization');
    }

    const now = new Date();
    const pendingToken = await prisma.studentActivationToken.findFirst({
      where: {
        tenantId,
        studentId,
        consumedAt: null,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        expiresAt: true,
        purpose: true,
        deliveryStatus: true,
      },
    });

    const hasPortalPin = Boolean(student.portalPinHash);
    const hasAcademyAccount = Boolean(student.academyUserId);
    const status =
      hasPortalPin || hasAcademyAccount
        ? 'ACTIVE'
        : pendingToken
        ? 'ACTIVATION_PENDING'
        : 'NOT_ACTIVATED';

    return {
      studentId: student.id,
      fullName: student.fullName,
      mobilePhone: student.mobilePhone,
      email: student.email ?? null,
      status,
      hasPortalPin,
      hasAcademyAccount,
      loginId: student.email?.trim() || student.mobilePhone,
      passwordConfigured: hasPortalPin,
      ownerPasswordManaged: isOwnerStudentPassword(student.portalPinHash),
      canManagePassword: !hasAcademyAccount && !student.courseApplications.length && !["INACTIVE","SUSPENDED"].includes(student.status),
      pendingActivationExpiresAt: pendingToken ? pendingToken.expiresAt.toISOString() : null,
      pendingActivationPurpose: pendingToken
        ? (pendingToken.purpose as 'ACTIVATE' | 'PIN_RESET')
        : null,
      lastDeliveryStatus: pendingToken?.deliveryStatus ?? null,
    };
  }

  async initiateStudentActivationOrReset(
    tenantId: string,
    studentId: string,
    actorUserId: string,
    purpose: 'ACTIVATE' | 'PIN_RESET'
  ): Promise<StudentActivationActionResponse> {
    const student = await prisma.student.findFirst({
      where: { id: studentId, tenantId, deletedAt: null },
      select: {
        id: true,
        homeBranchId: true,
        fullName: true,
        mobilePhone: true,
        email: true,
        status: true,
        portalPinHash: true,
        academyUserId: true,
        courseApplications: { select: { id: true }, take: 1 },
      },
    });
    if (!student) {
      throw new NotFoundException('Student not found in this organization');
    }
    if (['INACTIVE', 'SUSPENDED'].includes(student.status)) {
      throw new BadRequestException(
        'Cannot activate login access for an inactive or suspended student.'
      );
    }
    if (isOwnerStudentPassword(student.portalPinHash)) throw new BadRequestException("Use the Owner password reset action.");
    if (student.academyUserId || student.courseApplications.length > 0) {
      throw new BadRequestException(
        'This student uses an Academy account to sign in. Password resets are managed through Academy sign-in.'
      );
    }
    if (!student.mobilePhone && !student.email) {
      throw new BadRequestException(
        'Add a verified mobile number or email address before starting activation.'
      );
    }

    const rawToken = `sa_${crypto.randomBytes(32).toString('hex')}`;
    const tokenHash = this.cryptoService.hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours
    const isLocalDebug = localAuthDebugEnabled();
    const deliveryStatus = isLocalDebug ? 'LOCAL_DEBUG_ISSUED' : 'DELIVERY_NOT_CONFIGURED';

    await prisma.$transaction(async (tx) => {
      // Invalidate any previous unconsumed activation tokens
      await tx.studentActivationToken.updateMany({
        where: {
          tenantId,
          studentId,
          consumedAt: null,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });

      // On PIN reset, also revoke existing portal sessions so old access stops immediately
      if (purpose === 'PIN_RESET') {
        await tx.studentPortalSession.updateMany({
          where: { tenantId, studentId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      await tx.studentActivationToken.create({
        data: {
          tenantId,
          studentId,
          initiatedById: actorUserId,
          purpose,
          tokenHash,
          expiresAt,
          deliveryStatus,
        },
      });
    });

    await this.audit.log({
      tenantId,
      branchId: student.homeBranchId,
      userId: actorUserId,
      action:
        purpose === 'PIN_RESET'
          ? 'STUDENT_PIN_RESET_INITIATED'
          : 'STUDENT_ACTIVATION_INITIATED',
      resourceType: 'Student',
      resourceId: studentId,
      details: {
        actorUserId,
        targetStudentId: studentId,
        purpose,
        deliveryStatus,
        result: 'SUCCESS',
      },
    });

    return {
      status: purpose === 'PIN_RESET' && student.portalPinHash ? 'ACTIVE' : 'ACTIVATION_PENDING',
      purpose,
      deliveryStatus,
      expiresAt: expiresAt.toISOString(),
      message: isLocalDebug
        ? 'Activation link generated for local development testing.'
        : 'Activation prepared, but SMS/email delivery is not configured in this environment.',
      ...(isLocalDebug
        ? {
            devActivationToken: rawToken,
            devActivationPath: `/activate?token=${encodeURIComponent(rawToken)}`,
          }
        : {}),
    };
  }

  async completeStudentActivation(rawToken: string, pinOrPassword: string) {
    const trimmedToken = rawToken.trim();
    if (!trimmedToken) {
      throw new UnauthorizedException('Activation token is required.');
    }
    const tokenHash = this.cryptoService.hashToken(trimmedToken);
    const now = new Date();

    const record = await prisma.studentActivationToken.findUnique({
      where: { tokenHash },
      include: {
        student: {
          select: {
            id: true,
            tenantId: true,
            homeBranchId: true,
            fullName: true,
            mobilePhone: true,
            email: true,
            status: true,
            deletedAt: true,
            academyUserId: true,
          },
        },
        organization: {
          select: { id: true, name: true, slug: true, timezone: true, deletedAt: true },
        },
      },
    });

    if (
      !record ||
      record.consumedAt ||
      record.revokedAt ||
      record.expiresAt <= now ||
      record.failedAttempts >= record.maxAttempts ||
      record.student.tenantId !== record.tenantId ||
      record.student.deletedAt ||
      record.organization.deletedAt ||
      ['INACTIVE', 'SUSPENDED'].includes(record.student.status) ||
      record.student.academyUserId
    ) {
      throw new UnauthorizedException(
        'This activation link is invalid, expired, or has already been used.'
      );
    }

    const pinHash = await this.cryptoService.hashPassword(pinOrPassword.trim());

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Student" WHERE id = ${record.studentId} AND "tenantId" = ${record.tenantId} FOR UPDATE`;
      const current = await tx.student.findUnique({ where: { id: record.studentId }, select: { portalPinHash: true } });
      if (!current || isOwnerStudentPassword(current.portalPinHash)) throw new UnauthorizedException('Use your studio password.');
      const consumed = await tx.studentActivationToken.updateMany({
        where: { id: record.id, consumedAt: null, revokedAt: null, expiresAt: { gt: now } },
        data: { consumedAt: now },
      });
      if (consumed.count !== 1) throw new UnauthorizedException('This activation link has already been used.');
      await tx.student.update({ where: { id: record.studentId }, data: { portalPinHash: pinHash } });
      // Invalidate any other pending activation tokens for this student
      await tx.studentActivationToken.updateMany({
        where: {
          tenantId: record.tenantId,
          studentId: record.studentId,
          id: { not: record.id },
          consumedAt: null,
          revokedAt: null,
        },
        data: { revokedAt: now },
      });
      // On PIN reset, revoke all previous portal sessions
      if (record.purpose === 'PIN_RESET') {
        await tx.studentPortalSession.updateMany({
          where: {
            tenantId: record.tenantId,
            studentId: record.studentId,
            revokedAt: null,
          },
          data: { revokedAt: now },
        });
      }
    });

    const sessionToken = await this.issuePortalSession(record.studentId, record.tenantId);

    await this.audit.log({
      tenantId: record.tenantId,
      branchId: record.student.homeBranchId,
      userId: record.initiatedById,
      action:
        record.purpose === 'PIN_RESET'
          ? 'STUDENT_PIN_RESET_COMPLETED'
          : 'STUDENT_ACTIVATION_COMPLETED',
      resourceType: 'Student',
      resourceId: record.studentId,
      details: {
        targetStudentId: record.studentId,
        purpose: record.purpose,
        result: 'SUCCESS',
      },
    });

    return {
      token: sessionToken,
      student: {
        id: record.student.id,
        fullName: record.student.fullName,
        mobilePhone: record.student.mobilePhone,
        email: record.student.email,
      },
      studio: {
        id: record.organization.id,
        name: record.organization.name,
        slug: record.organization.slug,
        timezone: record.organization.timezone,
      },
    };
  }

  /**
   * Email + Password login for existing Management-created students.
   * Resolves the original Student record and handles multi-organization duplicate emails cleanly.
   */
  async loginWithEmail(input: { email: string; password: string; studioSlug?: string }) {
    const normalizedEmail = input.email.trim().toLowerCase();
    const candidates = await prisma.student.findMany({
      where: {
        deletedAt: null,
        status: { notIn: ['INACTIVE', 'SUSPENDED'] },
        email: { equals: normalizedEmail, mode: 'insensitive' },
        ...(input.studioSlug
          ? { organization: { slug: input.studioSlug.toLowerCase(), deletedAt: null } }
          : { organization: { deletedAt: null } }),
      },
      include: {
        organization: { select: { id: true, name: true, slug: true, timezone: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    return this.loginAmong(candidates, input.password, 'Invalid email or password');
  }

  /**
   * LOCAL DEVELOPMENT ONLY: Provision or reset a predictable test password (Test@12345)
   * for an existing Management-created student. Always rejected in production.
   */
  async provisionLocalTestStudentLogin(
    tenantId: string,
    studentId: string,
    actorUserId: string,
    emailInput?: string
  ) {
    if (process.env.NODE_ENV === 'production' || !localAuthDebugEnabled()) {
      throw new ForbiddenException(
        'Local test login provisioning is disabled outside local development.'
      );
    }

    const student = await prisma.student.findFirst({
      where: { id: studentId, tenantId, deletedAt: null },
      select: {
        id: true,
        homeBranchId: true,
        fullName: true,
        email: true,
        status: true,
        portalPinHash: true,
        academyUserId: true,
        courseApplications: { select: { id: true }, take: 1 },
      },
    });
    if (!student) {
      throw new NotFoundException('Student not found in this organization');
    }
    if (['INACTIVE', 'SUSPENDED'].includes(student.status)) {
      throw new BadRequestException(
        'Cannot enable test login for an inactive or suspended student.'
      );
    }
    if (isOwnerStudentPassword(student.portalPinHash)) throw new BadRequestException("Use the Owner password reset action.");
    if (student.academyUserId || student.courseApplications.length > 0) {
      throw new BadRequestException(
        'This student uses an Academy account to sign in.'
      );
    }

    const finalEmail = (emailInput?.trim() || student.email?.trim() || '').toLowerCase();
    if (!finalEmail || !finalEmail.includes('@')) {
      throw new BadRequestException(
        'Please provide a valid email address for this student before enabling test login.'
      );
    }

    const testPassword = 'Test@12345';
    const passwordHash = await this.cryptoService.hashPassword(testPassword);
    const now = new Date();

    await prisma.$transaction(async (tx) => {
      const changed = await tx.student.updateMany({
        where: { id: student.id, portalPinHash: student.portalPinHash },
        data: { email: finalEmail, portalPinHash: passwordHash },
      });
      if (!changed.count) throw new BadRequestException("Credentials changed. Use the Owner password reset action.");
      await tx.studentActivationToken.updateMany({
        where: { tenantId, studentId: student.id, consumedAt: null, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.studentPortalSession.updateMany({
        where: { tenantId, studentId: student.id, revokedAt: null },
        data: { revokedAt: now },
      });
    });

    await this.audit.log({
      tenantId,
      branchId: student.homeBranchId,
      userId: actorUserId,
      action: 'STUDENT_LOCAL_TEST_LOGIN_PROVISIONED',
      resourceType: 'Student',
      resourceId: student.id,
      details: {
        actorUserId,
        targetStudentId: student.id,
        emailUpdated: !student.email && Boolean(emailInput),
        result: 'SUCCESS',
      },
    });

    return {
      status: 'ACTIVE' as const,
      email: finalEmail,
      testPassword,
      message: 'Local test login enabled. Sign in at /login?mode=student with this email and password.',
    };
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
