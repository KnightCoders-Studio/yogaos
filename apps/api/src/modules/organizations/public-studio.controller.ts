import {RateLimit,RateLimitGuard} from '../../common/guards/rate-limit.guard.js';
import {
  Controller,
  UseGuards,
  Get,
  Post,
  Param,
  Body,
  NotFoundException,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { prisma } from '@yogaos/database';
import {
  PublicStudioInfo,
  PublicTrialInquiryRequest,
  PublicTrialInquiryRequestSchema,
} from '@yogaos/contracts';

@Controller('public/studios')
@UseGuards(RateLimitGuard)
@RateLimit(30,60)
export class PublicStudioController {
  @Get(':slug')
  async getStudioBySlug(@Param('slug') slug: string): Promise<{
    success: boolean;
    data: PublicStudioInfo;
    timestamp: string;
  }> {
    const org = await prisma.organization.findUnique({
      where: { slug: slug.toLowerCase() },
    });

    if (!org || org.deletedAt) {
      throw new NotFoundException(`Studio "${slug}" not found`);
    }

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
          OR:[{batchId:null},{batch:{courseOfferings:{none:{course:{kind:'YTTC'}}},InstituteEnrollment_batchId_back:{none:{rel_courseId:{kind:'YTTC'}}}}}],
          startTimestamp: { gte: now, lte: sevenDaysLater },
        },
        include: {
          classType: { select: { name: true } },
          branch: { select: { name: true } },
          room: { select: { name: true } },
          instructor: { select: { fullName: true } },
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
          classTypeName: s.classType.name,
          branchId: s.branchId,
          branchName: s.branch.name,
          roomName: s.room.name,
          instructorName: s.instructor.fullName,
          startTimestamp: s.startTimestamp.toISOString(),
          endTimestamp: s.endTimestamp.toISOString(),
          capacity: s.capacity,
        })),
      },
      timestamp: new Date().toISOString(),
    };
  }

  @Post(':slug/trial-inquiry')
  @HttpCode(HttpStatus.CREATED)
  async submitTrialInquiry(
    @Param('slug') slug: string,
    @Body() body: PublicTrialInquiryRequest
  ) {
    const org = await prisma.organization.findUnique({
      where: { slug: slug.toLowerCase() },
    });

    if (!org || org.deletedAt) {
      throw new NotFoundException(`Studio "${slug}" not found`);
    }

    const validated = PublicTrialInquiryRequestSchema.parse(body);

    let sessionSummary = '';
    let resolvedBranchId = validated.branchId || null;
    if (validated.sessionInstanceId) {
      const session = await prisma.classSessionInstance.findFirst({
        where: { id: validated.sessionInstanceId, tenantId: org.id, OR:[{batchId:null},{batch:{courseOfferings:{none:{course:{kind:'YTTC'}}},InstituteEnrollment_batchId_back:{none:{rel_courseId:{kind:'YTTC'}}}}}] },
        include: { classType: { select: { name: true } } },
      });
      if(!session)throw new NotFoundException('Trial class is not available');
      if (session) {
        if(resolvedBranchId&&resolvedBranchId!==session.branchId)throw new NotFoundException('Trial branch and session do not match');
        resolvedBranchId = session.branchId;
        sessionSummary = `Requested Trial Session: ${session.classType.name} on ${session.startTimestamp.toISOString()}`;
      }
    }

    if(resolvedBranchId&&!await prisma.branch.findFirst({where:{id:resolvedBranchId,tenantId:org.id,deletedAt:null,isActive:true}}))throw new NotFoundException('Trial branch not available');
    const combinedNotes = [sessionSummary, validated.notes].filter(Boolean).join('\n');

    const lead = await prisma.lead.create({
      data: {
        tenantId: org.id,
        branchId: resolvedBranchId,
        fullName: validated.fullName.trim(),
        phone: validated.phone.trim(),
        email: validated.email?.trim() || null,
        source: 'WEBSITE',
        interestedProgram: sessionSummary ? 'Trial Class' : 'Studio Enquiry',
        status: validated.sessionInstanceId ? 'TRIAL_BOOKED' : 'NEW',
        notes: combinedNotes || null,
      },
    });

    return {
      success: true,
      data: {
        leadId: lead.id,
        status: lead.status,
        message: 'Thank you! Your trial request has been sent to the studio front desk.',
      },
      timestamp: new Date().toISOString(),
    };
  }
}
