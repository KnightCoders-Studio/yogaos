import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  ConflictException,
  BadRequestException,
  BadGatewayException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { prisma, LeadStatus, LeadSource, StudentStatus } from '@yogaos/database';
import { studentIdsByPhone } from '../../common/utils/phone.util.js';
import {
  CreateLeadRequest,
  UpdateLeadRequest,
  ConvertLeadRequest,
  LeadListQuery,
  LeadDetails,
  LeadActivity,
  SendLeadEmailRequest,
  LogLeadCallRequest,
} from '@yogaos/contracts';
import { AuditService } from '../../common/services/audit.service.js';
import {
  BranchScopeContext,
  applyBranchFilter,
  assertBranchAllowed,
} from '../../common/utils/branch-scope.util.js';

@Injectable()
export class LeadsService {
  constructor(private readonly audit: AuditService) {}

  async getActivities(tenantId: string, leadId: string, branchScope?: BranchScopeContext): Promise<LeadActivity[]> {
    await this.getLead(tenantId, leadId, branchScope);
    const events = await prisma.auditLog.findMany({
      where: { tenantId, resourceType: 'Lead', resourceId: leadId },
      include: { user: { select: { fullName: true } } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return events.map((event) => ({
      id: event.id,
      action: event.action,
      actorName: event.user?.fullName ?? null,
      details: event.details && typeof event.details === 'object' && !Array.isArray(event.details)
        ? event.details as Record<string, unknown> : null,
      createdAt: event.createdAt.toISOString(),
    }));
  }

  async sendEmail(
    tenantId: string,
    leadId: string,
    data: SendLeadEmailRequest,
    callerUserId: string,
    branchScope?: BranchScopeContext
  ): Promise<{ message: string; providerId: string }> {
    const lead = await this.getLead(tenantId, leadId, branchScope);
    if (!lead.email) throw new BadRequestException('Add an email address to this lead before sending');
    const apiKey = process.env.BREVO_API_KEY;
    const from = process.env.EMAIL_FROM || process.env.LEADS_EMAIL_FROM;
    if (!apiKey || !from) {
      throw new ServiceUnavailableException('Lead email is not configured. Set BREVO_API_KEY and EMAIL_FROM on the API server.');
    }

    const organization = await prisma.organization.findUnique({ where: { id: tenantId }, select: { name: true } });
    const studioName = organization?.name ?? 'Yoga Studio';
    const subject = data.subject ?? `Your yoga enquiry at ${studioName}`;
    const text = data.text ?? `Namaste ${lead.fullName},\n\nThank you for your interest in ${lead.interestedProgram || 'our yoga classes'} at ${studioName}. We would be happy to help you choose a suitable class and answer your questions. Please reply to this email and our team will get back to you.\n\nWarm regards,\n${studioName}`;
    let response: Response;
    try {
      response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          sender: { email: from, name: studioName },
          to: [{ email: lead.email, name: lead.fullName }],
          subject,
          textContent: text,
        }),
        signal: AbortSignal.timeout(12000),
      });
    } catch {
      throw new BadGatewayException('Email provider could not be reached. Please try again.');
    }
    if (!response.ok) {
      throw new BadGatewayException(`Email provider rejected the message (${response.status}). Check sender domain and provider settings.`);
    }
    const result = await response.json() as { messageId?: string };
    if (!result.messageId) throw new BadGatewayException('Email provider did not confirm the message. Please check provider logs.');

    let statusUpdated = true;
    if (lead.status === 'NEW') {
      try {
        await prisma.lead.update({ where: { id: leadId }, data: { status: 'CONTACTED' } });
      } catch {
        statusUpdated = false;
      }
    }
    await this.audit.log({
      tenantId, branchId: lead.branchId, userId: callerUserId,
      action: 'LEAD_EMAIL_SENT', resourceType: 'Lead', resourceId: leadId,
      details: { to: lead.email, subject, providerId: result.messageId },
    });
    return {
      message: statusUpdated
        ? `Email sent to ${lead.email}`
        : `Email sent to ${lead.email}, but status could not update. Please change it manually.`,
      providerId: result.messageId,
    };
  }

  async logCall(
    tenantId: string,
    leadId: string,
    data: LogLeadCallRequest,
    callerUserId: string,
    branchScope?: BranchScopeContext
  ): Promise<{ message: string }> {
    const lead = await this.getLead(tenantId, leadId, branchScope);
    if (lead.status === 'NEW') {
      await prisma.lead.update({ where: { id: leadId }, data: { status: 'CONTACTED' } });
    }
    await this.audit.log({
      tenantId, branchId: lead.branchId, userId: callerUserId,
      action: 'LEAD_CALL_LOGGED', resourceType: 'Lead', resourceId: leadId,
      details: { note: data.note },
    });
    return { message: 'Call added to lead history' };
  }

  async getLeads(
    tenantId: string,
    query: LeadListQuery = { page: 1, limit: 20 },
    branchScope?: BranchScopeContext
  ): Promise<{ leads: LeadDetails[]; total: number; page: number; limit: number }> {
    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 20));
    const skip = (page - 1) * limit;

    const where: any = {
      tenantId,
      ...applyBranchFilter('branchId', query.branchId, branchScope, false),
    };

    if (query.status) {
      where.status = query.status as LeadStatus;
    }

    if (query.source) {
      where.source = query.source as LeadSource;
    }

    if (query.search) {
      const search = query.search.trim();
      where.OR = [
        { fullName: { contains: search, mode: 'insensitive' } },
        { phone: { contains: search } },
        { email: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [total, leads] = await Promise.all([
      prisma.lead.count({ where }),
      prisma.lead.findMany({
        where,
        include: {
          branch: {
            select: { name: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
    ]);

    const mapped: LeadDetails[] = leads.map((l) => ({
      id: l.id,
      tenantId: l.tenantId,
      branchId: l.branchId,
      branchName: l.branch?.name || null,
      fullName: l.fullName,
      phone: l.phone,
      email: l.email,
      source: l.source as any,
      interestedProgram: l.interestedProgram,
      status: l.status as any,
      followUpDate: l.followUpDate ? l.followUpDate.toISOString() : null,
      notes: l.notes,
      convertedStudentId: l.convertedStudentId,
      createdAt: l.createdAt.toISOString(),
      updatedAt: l.updatedAt.toISOString(),
    }));

    return {
      leads: mapped,
      total,
      page,
      limit,
    };
  }

  async getLead(
    tenantId: string,
    leadId: string,
    branchScope?: BranchScopeContext
  ): Promise<LeadDetails> {
    const lead = await prisma.lead.findUnique({
      where: { id: leadId },
      include: {
        branch: { select: { name: true } },
      },
    });

    if (!lead || lead.tenantId !== tenantId) {
      throw new NotFoundException('Lead not found');
    }

    assertBranchAllowed(lead.branchId, branchScope, false);

    return {
      id: lead.id,
      tenantId: lead.tenantId,
      branchId: lead.branchId,
      branchName: lead.branch?.name || null,
      fullName: lead.fullName,
      phone: lead.phone,
      email: lead.email,
      source: lead.source as any,
      interestedProgram: lead.interestedProgram,
      status: lead.status as any,
      followUpDate: lead.followUpDate ? lead.followUpDate.toISOString() : null,
      notes: lead.notes,
      convertedStudentId: lead.convertedStudentId,
      createdAt: lead.createdAt.toISOString(),
      updatedAt: lead.updatedAt.toISOString(),
    };
  }

  async createLead(
    tenantId: string,
    data: CreateLeadRequest,
    callerUserId: string,
    branchScope?: BranchScopeContext
  ): Promise<LeadDetails> {
    assertBranchAllowed(data.branchId ?? null, branchScope, false);
    if (data.branchId) {
      const branch = await prisma.branch.findUnique({
        where: { id: data.branchId },
      });
      if (!branch || branch.tenantId !== tenantId || branch.deletedAt) {
        throw new ForbiddenException('Invalid branch: Target branch does not belong to active organization');
      }
    }

    const lead = await prisma.lead.create({
      data: {
        tenantId,
        branchId: data.branchId ?? null,
        fullName: data.fullName,
        phone: data.phone.trim(),
        email: data.email ? data.email.trim().toLowerCase() : null,
        source: (data.source as LeadSource) || 'WALK_IN',
        interestedProgram: data.interestedProgram ?? null,
        status: (data.status as LeadStatus) || 'NEW',
        followUpDate: data.followUpDate ? new Date(data.followUpDate) : null,
        notes: data.notes ?? null,
      },
      include: {
        branch: { select: { name: true } },
      },
    });

    await this.audit.log({
      tenantId,
      branchId: lead.branchId,
      userId: callerUserId,
      action: 'LEAD_CREATE',
      resourceType: 'Lead',
      resourceId: lead.id,
      details: { fullName: lead.fullName, source: lead.source },
    });

    return {
      id: lead.id,
      tenantId: lead.tenantId,
      branchId: lead.branchId,
      branchName: lead.branch?.name || null,
      fullName: lead.fullName,
      phone: lead.phone,
      email: lead.email,
      source: lead.source as any,
      interestedProgram: lead.interestedProgram,
      status: lead.status as any,
      followUpDate: lead.followUpDate ? lead.followUpDate.toISOString() : null,
      notes: lead.notes,
      convertedStudentId: lead.convertedStudentId,
      createdAt: lead.createdAt.toISOString(),
      updatedAt: lead.updatedAt.toISOString(),
    };
  }

  async updateLead(
    tenantId: string,
    leadId: string,
    data: UpdateLeadRequest,
    callerUserId: string,
    branchScope?: BranchScopeContext
  ): Promise<LeadDetails> {
    const lead = await prisma.lead.findUnique({
      where: { id: leadId },
    });

    if (!lead || lead.tenantId !== tenantId) {
      throw new NotFoundException('Lead not found');
    }

    assertBranchAllowed(lead.branchId, branchScope, false);
    if (data.status === 'CONVERTED' && lead.status !== 'CONVERTED') {
      throw new BadRequestException('Use Convert to Student to mark this lead as converted');
    }
    if (lead.status === 'CONVERTED' && data.status && data.status !== 'CONVERTED') {
      throw new BadRequestException('Converted leads cannot move back into the enquiry pipeline');
    }
    if (data.branchId !== undefined) {
      assertBranchAllowed(data.branchId, branchScope, false);
    }

    if (data.branchId && data.branchId !== lead.branchId) {
      const branch = await prisma.branch.findUnique({
        where: { id: data.branchId },
      });
      if (!branch || branch.tenantId !== tenantId || branch.deletedAt) {
        throw new ForbiddenException('Invalid branch');
      }
    }

    const updated = await prisma.lead.update({
      where: { id: leadId },
      data: {
        branchId: data.branchId !== undefined ? data.branchId : undefined,
        fullName: data.fullName ?? undefined,
        phone: data.phone ? data.phone.trim() : undefined,
        email: data.email !== undefined ? (data.email ? data.email.trim().toLowerCase() : null) : undefined,
        source: data.source ? (data.source as LeadSource) : undefined,
        interestedProgram: data.interestedProgram !== undefined ? data.interestedProgram : undefined,
        status: data.status ? (data.status as LeadStatus) : undefined,
        followUpDate: data.followUpDate !== undefined ? (data.followUpDate ? new Date(data.followUpDate) : null) : undefined,
        notes: data.notes !== undefined ? data.notes : undefined,
      },
      include: {
        branch: { select: { name: true } },
      },
    });

    const changes: Record<string, unknown> = {};
    if (updated.fullName !== lead.fullName) changes.fullName = updated.fullName;
    if (updated.phone !== lead.phone) changes.phone = updated.phone;
    if (updated.email !== lead.email) changes.email = updated.email;
    if (updated.status !== lead.status) changes.status = updated.status;
    if (updated.source !== lead.source) changes.source = updated.source;
    if (updated.interestedProgram !== lead.interestedProgram) changes.interestedProgram = updated.interestedProgram;
    if (updated.branchId !== lead.branchId) changes.branchId = updated.branchId;
    if ((updated.followUpDate?.toISOString() ?? null) !== (lead.followUpDate?.toISOString() ?? null)) changes.followUpDate = updated.followUpDate?.toISOString() ?? null;
    if (updated.notes !== lead.notes) changes.notes = updated.notes;
    if (Object.keys(changes).length > 0) {
      await this.audit.log({
        tenantId,
        branchId: updated.branchId,
        userId: callerUserId,
        action: 'LEAD_UPDATE',
        resourceType: 'Lead',
        resourceId: leadId,
        details: changes,
      });
    }

    return {
      id: updated.id,
      tenantId: updated.tenantId,
      branchId: updated.branchId,
      branchName: updated.branch?.name || null,
      fullName: updated.fullName,
      phone: updated.phone,
      email: updated.email,
      source: updated.source as any,
      interestedProgram: updated.interestedProgram,
      status: updated.status as any,
      followUpDate: updated.followUpDate ? updated.followUpDate.toISOString() : null,
      notes: updated.notes,
      convertedStudentId: updated.convertedStudentId,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  async convertLead(
    tenantId: string,
    leadId: string,
    data: ConvertLeadRequest,
    callerUserId: string,
    branchScope?: BranchScopeContext
  ): Promise<{ studentId: string; message: string }> {
    const lead = await prisma.lead.findUnique({
      where: { id: leadId },
    });

    if (!lead || lead.tenantId !== tenantId) {
      throw new NotFoundException('Lead not found');
    }

    assertBranchAllowed(lead.branchId, branchScope, false);
    assertBranchAllowed(data.homeBranchId, branchScope, false);

    if (lead.status === 'CONVERTED' && lead.convertedStudentId) {
      throw new ConflictException('This lead has already been converted to a student');
    }

    // Validate home branch exists in this tenant
    const branch = await prisma.branch.findUnique({
      where: { id: data.homeBranchId },
    });

    if (!branch || branch.tenantId !== tenantId || branch.deletedAt) {
      throw new ForbiddenException('Invalid home branch ID');
    }

    // Check if a student already exists with this phone or email to prevent duplicate student records
    const existingStudent = await prisma.student.findFirst({
      where: {
        tenantId,
        deletedAt: null,
        OR: [
          { mobilePhone: lead.phone.trim() },
          { id: { in: await studentIdsByPhone(prisma, tenantId, lead.phone) } },
          lead.email ? { email: lead.email.trim().toLowerCase() } : { id: 'no-match' },
        ],
      },
    });

    const result = await prisma.$transaction(async (tx) => {
      let studentId: string;

      if (existingStudent) {
        // Link to existing student without creating duplicate
        studentId = existingStudent.id;
        if (existingStudent.status === 'TRIAL' || existingStudent.status === 'LEAD') {
          // A website trial student joins for real: activate with the details the front desk confirmed.
          await tx.student.update({
            where: { id: existingStudent.id },
            data: {
              status: 'ACTIVE' as StudentStatus,
              homeBranchId: data.homeBranchId,
              emergencyContactName: data.emergencyContactName,
              emergencyContactPhone: data.emergencyContactPhone,
              emergencyContactRelation: data.emergencyContactRelation,
              ...(data.dateOfBirth ? { dateOfBirth: new Date(data.dateOfBirth) } : {}),
              ...(data.gender ? { gender: data.gender } : {}),
            },
          });
        }
        await tx.studentActivity.create({
          data: {
            tenantId,
            studentId,
            activityType: 'LEAD_CONVERTED',
            title: 'Lead Inquiry Linked',
            description: `Linked converted enquiry from ${lead.source} (${lead.interestedProgram || 'General'})`,
            performedByUserId: callerUserId,
          },
        });
      } else {
        // Create new student
        const newStudent = await tx.student.create({
          data: {
            tenantId,
            homeBranchId: data.homeBranchId,
            fullName: lead.fullName,
            mobilePhone: lead.phone.trim(),
            email: lead.email ? lead.email.trim().toLowerCase() : null,
            dateOfBirth: data.dateOfBirth ? new Date(data.dateOfBirth) : null,
            gender: data.gender ?? null,
            emergencyContactName: data.emergencyContactName,
            emergencyContactPhone: data.emergencyContactPhone,
            emergencyContactRelation: data.emergencyContactRelation,
            status: 'ACTIVE' as StudentStatus,
            hasHealthAlert: false,
          },
        });
        studentId = newStudent.id;

        await tx.studentActivity.create({
          data: {
            tenantId,
            studentId,
            activityType: 'LEAD_CONVERTED',
            title: 'Converted from Lead',
            description: `Converted from ${lead.source} enquiry (${lead.interestedProgram || 'General'})`,
            performedByUserId: callerUserId,
          },
        });
      }

      // Update lead to CONVERTED
      await tx.lead.update({
        where: { id: leadId },
        data: {
          status: 'CONVERTED' as LeadStatus,
          convertedStudentId: studentId,
        },
      });

      return {
        studentId,
        message: existingStudent
          ? 'Lead linked to existing matching student profile'
          : 'Lead successfully converted to new student profile',
      };
    });

    await this.audit.log({
      tenantId,
      branchId: data.homeBranchId,
      userId: callerUserId,
      action: 'LEAD_CONVERTED',
      resourceType: 'Lead',
      resourceId: leadId,
      details: { studentId: result.studentId, isExistingStudent: !!existingStudent },
    });

    return result;
  }
}
