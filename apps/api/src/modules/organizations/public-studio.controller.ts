import {RateLimit,RateLimitGuard} from '../../common/guards/rate-limit.guard.js';
import {
  Controller,
  UseGuards,
  Get,
  Param,
  NotFoundException,
} from '@nestjs/common';
import { prisma } from '@yogaos/database';
import { PublicStudioInfo } from '@yogaos/contracts';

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
          classTypeName: s.classType?.name ?? 'Yoga Class',
          branchId: s.branchId,
          branchName: s.branch.name,
          roomName: s.room?.name ?? 'Studio',
          instructorName: s.instructor.fullName,
          startTimestamp: s.startTimestamp.toISOString(),
          endTimestamp: s.endTimestamp.toISOString(),
          capacity: s.capacity,
        })),
      },
      timestamp: new Date().toISOString(),
    };
  }
}
