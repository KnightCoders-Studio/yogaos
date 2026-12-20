import {
  Controller,
  Get,
  Patch,
  Post,
  Param,
  Query,
  Body,
  UseGuards,
  HttpCode,
  HttpStatus,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { prisma } from '@yogaos/database';
import { AuditService } from '../../common/services/audit.service.js';
import {
  SessionCalendarQuerySchema,
  UpdateSessionInstanceRequest,
  UpdateSessionInstanceSchema,
  CreateMakeupSessionRequest,
  CreateMakeupSessionSchema,
  CancelSessionInstanceRequest,
  CancelSessionInstanceSchema,
  UpdateInstructorProfileRequest,
  UpdateInstructorProfileSchema,
} from '@yogaos/contracts';
import { SessionsService } from './sessions.service.js';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { BranchScopeGuard } from '../../common/guards/branch-scope.guard.js';
import { RequireRoles } from '../../common/decorators/roles.decorator.js';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
import { extractUserBranchScope } from '../../common/utils/branch-scope.util.js';

@Controller('classes/sessions')
@UseGuards(AuthGuard, RolesGuard, BranchScopeGuard)
export class SessionsController {
  constructor(
    private readonly sessionsService: SessionsService,
    private readonly audit: AuditService
  ) {}

  @Get('instructors')
  async listInstructors(@CurrentUser() user: AuthenticatedUser) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const instructors = await this.sessionsService.getInstructors(user.activeTenantId);
    return {
      success: true,
      data: instructors,
      timestamp: new Date().toISOString(),
    };
  }

  @Get('my-hub')
  async getInstructorHub(@CurrentUser() user: AuthenticatedUser) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const hub = await this.sessionsService.getInstructorHub(user.activeTenantId, user.id);
    return {
      success: true,
      data: hub,
      timestamp: new Date().toISOString(),
    };
  }

  @Patch('my-profile')
  async updateMyProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: UpdateInstructorProfileRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = UpdateInstructorProfileSchema.parse(body);
    const profile = await this.sessionsService.upsertInstructorProfile(
      user.activeTenantId,
      user.id,
      validated
    );
    return {
      success: true,
      data: profile,
      timestamp: new Date().toISOString(),
    };
  }

  @Get('instructors/:instructorId/hub')
  @RequireRoles('OWNER')
  async getDelegatedInstructorHub(
    @CurrentUser() user: AuthenticatedUser,
    @Param('instructorId') instructorId: string
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const member = await prisma.organizationMember.findFirst({
      where: {
        tenantId: user.activeTenantId,
        userId: instructorId,
        status: 'ACTIVE',
      },
      select: { id: true, role: true },
    });
    if (!member) {
      throw new NotFoundException('Teacher not found in this organization');
    }
    const hub = await this.sessionsService.getInstructorHub(
      user.activeTenantId,
      instructorId
    );
    await this.audit.log({
      tenantId: user.activeTenantId,
      userId: user.id,
      action: 'DELEGATED_TEACHER_DASHBOARD_VIEWED',
      resourceType: 'User',
      resourceId: instructorId,
      details: {
        delegated: true,
        actorUserId: user.id,
        targetUserId: instructorId,
        targetRole: member.role,
        result: 'SUCCESS',
      },
    });
    return {
      success: true,
      data: hub,
      timestamp: new Date().toISOString(),
    };
  }

  @Patch('instructors/:instructorId/profile')
  @RequireRoles('OWNER', 'MANAGER')
  async updateTeacherProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Param('instructorId') instructorId: string,
    @Body() body: UpdateInstructorProfileRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = UpdateInstructorProfileSchema.parse(body);
    const profile = await this.sessionsService.upsertInstructorProfile(
      user.activeTenantId,
      instructorId,
      validated
    );
    await this.audit.log({
      tenantId: user.activeTenantId,
      userId: user.id,
      action: 'DELEGATED_TEACHER_PROFILE_UPDATED',
      resourceType: 'InstructorProfile',
      resourceId: instructorId,
      details: {
        delegated: instructorId !== user.id,
        actorUserId: user.id,
        targetUserId: instructorId,
        result: 'SUCCESS',
      },
    });
    return {
      success: true,
      data: profile,
      timestamp: new Date().toISOString(),
    };
  }

  @Get()
  async listSessions(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: any
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = SessionCalendarQuerySchema.parse(query);
    const sessions = await this.sessionsService.getSessions(
      user.activeTenantId,
      validated,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: sessions,
      timestamp: new Date().toISOString(),
    };
  }

  @Get(':id')
  async getSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const session = await this.sessionsService.getSession(
      user.activeTenantId,
      id,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: session,
      timestamp: new Date().toISOString(),
    };
  }

  @Post('makeup')
  @HttpCode(HttpStatus.CREATED)
  @RequireRoles('OWNER', 'MANAGER')
  async createMakeup(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: CreateMakeupSessionRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = CreateMakeupSessionSchema.parse(body);
    const created = await this.sessionsService.createMakeupSession(
      user.activeTenantId,
      validated,
      user.id,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: created,
      timestamp: new Date().toISOString(),
    };
  }

  @Patch(':id')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR')
  async updateSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: UpdateSessionInstanceRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = UpdateSessionInstanceSchema.parse(body);
    if (validated.studentAccessConfig && user.activeRole !== "OWNER") {
      const assigned = await prisma.classSessionInstance.findFirst({ where: { id, tenantId: user.activeTenantId, instructorId: user.id } });
      if (user.activeRole !== "INSTRUCTOR" || !assigned) throw new ForbiddenException("Only the assigned teacher or owner may change student access");
    }
    const updated = await this.sessionsService.updateSession(
      user.activeTenantId,
      id,
      validated,
      user.id,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: updated,
      timestamp: new Date().toISOString(),
    };
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR')
  async cancelSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: CancelSessionInstanceRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = CancelSessionInstanceSchema.parse(body);
    const cancelled = await this.sessionsService.cancelSession(
      user.activeTenantId,
      id,
      validated,
      user.id,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: cancelled,
      timestamp: new Date().toISOString(),
    };
  }
}
