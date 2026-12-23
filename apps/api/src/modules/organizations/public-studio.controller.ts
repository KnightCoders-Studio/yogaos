import { serializableTransaction } from '../../common/utils/serializable-transaction.js';
import {RateLimit,RateLimitGuard} from '../../common/guards/rate-limit.guard.js';
import {
  Controller,
  UseGuards,
  Get,
  Post,
  Param,
  Body,
  NotFoundException,
  BadRequestException,
  ConflictException,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { prisma, Prisma } from '@yogaos/database';
import {
  PublicStudioInfo,
  PublicTrialInquiryRequest,
  PublicTrialInquiryRequestSchema,
  PublicTrialInquiryResponse,
  classAttendanceModes,
} from '@yogaos/contracts';
import { normalizePhone, openLeadIdsByPhone, studentIdsByPhone } from '../../common/utils/phone.util.js';
import { appUrl, emailConfigured, sendEmail } from '../../common/services/email.js';
import { getLogger } from '@yogaos/logger';

const logger = getLogger('PublicStudio');

/** Sessions that belong to a running teacher-training (YTTC) batch are never offered as public trials. */
const publicSessionFilter: Prisma.ClassSessionInstanceWhereInput = {
  OR: [
    { batchId: null },
    {
      batch: {
        category: { not: 'YTTC' },
        courseOfferings: { none: { course: { kind: 'YTTC' } } },
        InstituteEnrollment_batchId_back: { none: { rel_courseId: { kind: 'YTTC' } } },
      },
    },
  ],
};
const ACTIVE_BOOKING = ['BOOKED', 'ATTENDED'] as const;
/** Bookings close shortly before class so the front desk sees who is coming. */
const TRIAL_CUTOFF_MS = 30 * 60 * 1000;
export const TRIAL_BOOKING_NOTE = 'Free trial class (booked on website)';

@Controller('public/studios')
@UseGuards(RateLimitGuard)
@RateLimit(30,60)
export class PublicStudioController {
  private async findStudio(slug: string) {
    const org = await prisma.organization.findUnique({ where: { slug: slug.toLowerCase() } });
    if (!org || org.deletedAt) throw new NotFoundException(`Studio "${slug}" not found`);
    return org;
  }

  /**
   * Studios a website visitor can send an enquiry to (name, slug, active branches).
   * Used by the academy's always-visible "Enquire" button, so it works even before a
   * studio publishes a website, a course or a vacancy. Public data only.
   */
  @Get()
  async listStudios() {
    const orgs = await prisma.organization.findMany({
      where: { deletedAt: null },
      select: {
        name: true,
        slug: true,
        branches: { where: { isActive: true, deletedAt: null }, select: { id: true, name: true, city: true, streetAddress: true, phone: true, email: true }, orderBy: { name: 'asc' } },
      },
      orderBy: { name: 'asc' },
      take: 200,
    });
    return { success: true, data: orgs, timestamp: new Date().toISOString() };
  }

  @Get(':slug')
  async getStudioBySlug(@Param('slug') slug: string): Promise<{
    success: boolean;
    data: PublicStudioInfo;
    timestamp: string;
  }> {
    const org = await this.findStudio(slug);
    const now = new Date();
    const sevenDaysLater = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    const [branches, sessions] = await Promise.all([
      prisma.branch.findMany({
        where: { tenantId: org.id, isActive: true, deletedAt: null },
        orderBy: { name: 'asc' },
      }),
      prisma.classSessionInstance.findMany({
        where: {
          tenantId: org.id,
          status: 'SCHEDULED',
          ...publicSessionFilter,
          branch: { isActive: true, deletedAt: null },
          startTimestamp: { gte: new Date(now.getTime() + TRIAL_CUTOFF_MS), lte: sevenDaysLater },
        },
        include: {
          classType: { select: { name: true } },
          branch: { select: { name: true } },
          room: { select: { name: true } },
          instructor: { select: { fullName: true } },
          _count: { select: { bookings: { where: { status: { in: [...ACTIVE_BOOKING] } } } } },
        },
        orderBy: { startTimestamp: 'asc' },
        take: 30,
      }),
    ]);

    return {
      success: true,
      data: {
        id: org.id,
        name: org.name,
        slug: org.slug,
        timezone: org.timezone,
        branches: branches.map((b) => ({
          id: b.id,
          name: b.name,
          city: b.city,
          state: b.state,
          streetAddress: b.streetAddress,
        })),
        upcomingSessions: sessions.map((s) => ({
          id: s.id,
          classTypeName: s.classType?.name ?? 'Yoga Class',
          branchId: s.branchId,
          branchName: s.branch.name,
          roomName: s.room?.name ?? 'Studio',
          instructorName: s.instructor.fullName,
          startTimestamp: s.startTimestamp.toISOString(),
          endTimestamp: s.endTimestamp.toISOString(),
          capacity: s.capacity,
          seatsLeft: Math.max(0, s.capacity - s._count.bookings),
        })),
      },
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * With a sessionInstanceId this books a free trial: it reserves a seat on that class
   * (trial student + booking on the roster) and records a TRIAL_BOOKED lead for follow-up.
   * Without one it is a plain enquiry lead for the front desk.
   */
  @Post(':slug/trial-inquiry')
  @HttpCode(HttpStatus.CREATED)
  async submitTrialInquiry(
    @Param('slug') slug: string,
    @Body() body: PublicTrialInquiryRequest
  ): Promise<{ success: boolean; data: PublicTrialInquiryResponse; timestamp: string }> {
    const org = await this.findStudio(slug);
    const validated = PublicTrialInquiryRequestSchema.parse(body);
    const data = validated.sessionInstanceId
      ? await this.bookTrial(org, validated as typeof validated & { sessionInstanceId: string })
      : await this.createEnquiry(org.id, validated);
    // Emails are a courtesy: the booking/enquiry is already saved, so never fail the request over them.
    void this.sendNotifications(org, validated, data).catch((err) => logger.warn({ err, tenantId: org.id }, 'Trial/enquiry email failed'));
    return { success: true, data, timestamp: new Date().toISOString() };
  }

  /** Confirmation to the visitor (when they gave an email) and an alert to the studio owners. */
  private async sendNotifications(
    org: { id: string; name: string; timezone: string },
    visitor: { fullName: string; phone: string; email?: string | null; notes?: string | null },
    data: PublicTrialInquiryResponse
  ) {
    if (!emailConfigured()) return;
    const trial = data.trial;
    const when = trial
      ? new Date(trial.startTimestamp).toLocaleString('en-IN', { timeZone: org.timezone || 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
      : '';
    if (trial && visitor.email) {
      await sendEmail({
        to: visitor.email,
        toName: visitor.fullName,
        senderName: org.name,
        subject: `Your free trial class at ${org.name}`,
        text: `Namaste ${visitor.fullName},\n\nYour free trial class is booked.\n\nClass: ${trial.className}\nWhen: ${when}\nWhere: ${trial.branchName}${trial.address ? `, ${trial.address}` : ''}\nTeacher: ${trial.instructorName}\n\nPlease arrive 10 minutes early and bring a yoga mat if you have one. If you cannot come, please call the studio so someone else can take your seat.\n\n${org.name}`,
      });
    }
    const owners = await prisma.organizationMember.findMany({
      where: { tenantId: org.id, role: 'OWNER', status: 'ACTIVE', user: { deletedAt: null } },
      select: { user: { select: { email: true, fullName: true } } },
    });
    const leadsLink = `${appUrl('MANAGEMENT')}/leads`;
    for (const { user } of owners) {
      await sendEmail({
        to: user.email,
        toName: user.fullName,
        senderName: 'YogaOS',
        subject: trial ? `New free trial booked: ${visitor.fullName}` : `New website enquiry: ${visitor.fullName}`,
        text: `${trial ? `${visitor.fullName} booked a free trial: ${trial.className}, ${when} at ${trial.branchName}.` : `${visitor.fullName} sent a question from your website.`}\n\nPhone: ${visitor.phone}${visitor.email ? `\nEmail: ${visitor.email}` : ''}${visitor.notes ? `\nNote: ${visitor.notes}` : ''}\n\nOpen Leads: ${leadsLink}`,
      });
    }
  }

  private async createEnquiry(tenantId: string, validated: ReturnType<typeof PublicTrialInquiryRequestSchema.parse>): Promise<PublicTrialInquiryResponse> {
    const branchId = validated.branchId || null;
    if (branchId && !await prisma.branch.findFirst({ where: { id: branchId, tenantId, deletedAt: null, isActive: true } })) {
      throw new NotFoundException('Branch not available');
    }
    const lead = await prisma.lead.create({
      data: {
        tenantId,
        branchId,
        fullName: validated.fullName,
        phone: normalizePhone(validated.phone),
        email: validated.email || null,
        source: 'WEBSITE',
        interestedProgram: 'Studio Enquiry',
        status: 'NEW',
        notes: validated.notes || null,
      },
    });
    return {
      leadId: lead.id,
      status: lead.status,
      message: 'Thank you! The studio front desk will contact you soon.',
    };
  }

  private async bookTrial(
    org: { id: string; timezone: string },
    validated: ReturnType<typeof PublicTrialInquiryRequestSchema.parse> & { sessionInstanceId: string },
  ): Promise<PublicTrialInquiryResponse> {
    const tenantId = org.id;
    const phone = normalizePhone(validated.phone);

    return serializableTransaction(async (tx) => {
      const session = await tx.classSessionInstance.findFirst({
        where: { id: validated.sessionInstanceId, tenantId, ...publicSessionFilter },
        include: {
          classType: { select: { name: true } },
          branch: { select: { name: true, streetAddress: true, city: true, isActive: true, deletedAt: true } },
          instructor: { select: { fullName: true } },
        },
      });
      if (!session || session.status !== 'SCHEDULED' || !session.branch.isActive || session.branch.deletedAt) {
        throw new NotFoundException('This class is not available for a trial. Please pick another time.');
      }
      if (session.startTimestamp.getTime() - Date.now() < TRIAL_CUTOFF_MS) {
        throw new BadRequestException('Trial booking closes 30 minutes before class. Please pick a later class.');
      }

      // One free trial per person: match by phone (last 10 digits) or email.
      const phoneMatchIds = await studentIdsByPhone(tx, tenantId, phone);
      const matches = await tx.student.findMany({
        where: {
          tenantId,
          deletedAt: null,
          OR: [
            { id: { in: phoneMatchIds } },
            ...(validated.email ? [{ email: { equals: validated.email, mode: 'insensitive' as const } }] : []),
          ],
        },
        include: { bookings: { where: { status: { not: 'CANCELLED' } }, select: { id: true }, take: 1 } },
      });
      const member = matches.find((s) => s.status !== 'TRIAL' && s.status !== 'LEAD');
      if (member) {
        throw new ConflictException('You are already registered with this studio. Sign in to the student portal or contact the front desk to book a class.');
      }
      if (matches.some((s) => s.bookings.length > 0)) {
        throw new ConflictException('You have already used your free trial with this studio. Contact the front desk to join a plan.');
      }

      const seatsTaken = await tx.booking.count({
        where: { tenantId, sessionInstanceId: session.id, status: { in: [...ACTIVE_BOOKING] } },
      });
      if (seatsTaken >= session.capacity) {
        throw new ConflictException('This class is full. Please pick another time.');
      }

      const emergency = {
        emergencyContactName: validated.emergencyContactName!,
        emergencyContactPhone: validated.emergencyContactPhone!,
        emergencyContactRelation: validated.emergencyContactRelation!,
      };
      const existingTrial = matches[0];
      const student = existingTrial
        ? await tx.student.update({
            where: { id: existingTrial.id },
            data: { fullName: validated.fullName, email: validated.email || existingTrial.email, ...emergency },
          })
        : await tx.student.create({
            data: {
              tenantId,
              homeBranchId: session.branchId,
              fullName: validated.fullName,
              mobilePhone: phone,
              email: validated.email || null,
              status: 'TRIAL',
              ...emergency,
            },
          });

      // Booking notes are capped at 500 characters elsewhere; the full note stays on the lead.
      const healthNote = validated.notes ? `\nNote from visitor: ${validated.notes.slice(0, 400)}` : '';
      const booking = await tx.booking.upsert({
        where: { tenantId_sessionInstanceId_studentId: { tenantId, sessionInstanceId: session.id, studentId: student.id } },
        create: {
          tenantId,
          sessionInstanceId: session.id,
          studentId: student.id,
          status: 'BOOKED',
          attendanceMode: classAttendanceModes(session.deliveryMode)[0] ?? 'OFFLINE',
          source: 'ONLINE',
          notes: TRIAL_BOOKING_NOTE + healthNote,
        },
        update: { status: 'BOOKED', cancelledAt: null, cancellationReason: null, source: 'ONLINE', notes: TRIAL_BOOKING_NOTE + healthNote },
      });

      const when = session.startTimestamp.toLocaleString('en-IN', { timeZone: org.timezone || 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
      const leadNotes = [`Free trial booked: ${(session.classType?.name ?? 'Yoga Class')} on ${when} at ${session.branch.name}`, validated.notes].filter(Boolean).join('\n');
      const [openLeadId] = await openLeadIdsByPhone(tx, tenantId, phone);
      const openLead = openLeadId ? { id: openLeadId } : null;
      const leadData = {
        branchId: session.branchId,
        fullName: validated.fullName,
        email: validated.email || null,
        interestedProgram: 'Trial Class',
        status: 'TRIAL_BOOKED' as const,
        followUpDate: session.startTimestamp,
        notes: leadNotes,
      };
      const lead = openLead
        ? await tx.lead.update({ where: { id: openLead.id }, data: leadData })
        : await tx.lead.create({ data: { tenantId, phone, source: 'WEBSITE', ...leadData } });

      await tx.studentActivity.create({
        data: {
          tenantId,
          studentId: student.id,
          activityType: 'TRIAL_BOOKED',
          title: 'Free trial booked',
          description: `${(session.classType?.name ?? 'Yoga Class')} on ${when} (booked on website)`,
        },
      });

      const address = [session.branch.streetAddress, session.branch.city].filter(Boolean).join(', ');
      return {
        leadId: lead.id,
        status: lead.status,
        message: `Your free trial is booked: ${(session.classType?.name ?? 'Yoga Class')} on ${when} at ${session.branch.name}. Please arrive 10 minutes early.`,
        trial: {
          bookingId: booking.id,
          className: (session.classType?.name ?? 'Yoga Class'),
          startTimestamp: session.startTimestamp.toISOString(),
          endTimestamp: session.endTimestamp.toISOString(),
          branchName: session.branch.name,
          address,
          instructorName: session.instructor.fullName,
        },
      };
    });
  }
}
