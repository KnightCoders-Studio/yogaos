import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
  BadRequestException,
} from '@nestjs/common';
import { prisma, BookingStatus } from '@yogaos/database';
import type {
  StudentRequestOtpInput,
  StudentVerifyOtpInput,
  StudentTokenLoginInput,
  StudentPortalDashboard,
} from '@yogaos/contracts';
import * as crypto from 'crypto';
import { CryptoService } from '../../common/services/crypto.service.js';
import { BookingsService } from '../bookings/bookings.service.js';
import { computeStudentTracking } from './student-tracking.util.js';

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
    private readonly bookingsService: BookingsService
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
        status: { not: 'INACTIVE' },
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
    if (session.student.deletedAt || session.organization.deletedAt) {
      throw new UnauthorizedException('Student account is inactive');
    }

    return session;
  }

  async getDashboard(rawToken?: string): Promise<StudentPortalDashboard> {
    const portalSession = await this.authenticatePortalToken(rawToken);
    const { student, organization } = portalSession;
    const now = new Date();
    const sevenDaysLater = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    const [bookings, memberships, upcomingStudioSessions] = await Promise.all([
      prisma.booking.findMany({
        where: { tenantId: student.tenantId, studentId: student.id },
        include: {
          attendance: {
            select: { checkedInAt: true, checkInMethod: true },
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
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
      prisma.classSessionInstance.findMany({
        where: {
          tenantId: student.tenantId,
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
    ]);

    const { tracking, records } = computeStudentTracking(bookings, now);

    const upcomingBookings = records
      .filter((r) => r.trackingOutcome === 'UPCOMING' || (r.isLiveNow && r.trackingOutcome !== 'CANCELLED'))
      .sort(
        (a, b) => new Date(a.startTimestamp).getTime() - new Date(b.startTimestamp).getTime()
      );
    const attemptedBookings = records.filter((r) => r.trackingOutcome === 'ATTEMPTED');
    const missedBookings = records.filter((r) => r.trackingOutcome === 'MISSED');

    return {
      student: {
        id: student.id,
        fullName: student.fullName,
        mobilePhone: student.mobilePhone,
        email: student.email,
        status: student.status,
        homeBranchName: student.homeBranch.name,
        hasHealthAlert: student.hasHealthAlert,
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
        className: s.classType.name,
        branchName: s.branch.name,
        roomName: s.room.name,
        instructorName: s.instructor.fullName,
        startTimestamp: s.startTimestamp.toISOString(),
        endTimestamp: s.endTimestamp.toISOString(),
        capacity: s.capacity,
        bookedCount: s.bookings.length,
        alreadyBooked: s.bookings.some((b) => b.studentId === student.id),
        meetingUrl: s.meetingUrl ?? null,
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
      })),
    };
  }

  async bookSessionAsStudent(rawToken: string | undefined, sessionInstanceId: string) {
    const portalSession = await this.authenticatePortalToken(rawToken);
    const { student } = portalSession;

    const session = await prisma.classSessionInstance.findFirst({
      where: { id: sessionInstanceId, tenantId: student.tenantId },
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
        source: 'ONLINE',
        notes: 'Self-booked from Student Portal',
      },
      session.instructorId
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
