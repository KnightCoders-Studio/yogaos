import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Query,
  Body,
  Req,
  UseGuards,
  HttpCode,
  HttpStatus,
  BadRequestException,
} from '@nestjs/common';
import { FastifyRequest } from 'fastify';
import {
  CreateStudentRequest,
  CreateStudentSchema,
  UpdateStudentRequest,
  UpdateStudentSchema,
  StudentListQuerySchema,
  StudentHealthDisclaimerInput,
  StudentHealthDisclaimerInputSchema,
  StudentConsentInput,
  StudentConsentInputSchema,
  CreateStudentNoteRequest,
  CreateStudentNoteSchema,
} from '@yogaos/contracts';
import { Permissions } from '@yogaos/permissions';
import { StudentsService } from './students.service.js';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { BranchScopeGuard } from '../../common/guards/branch-scope.guard.js';
import {
  RequirePermission,
  RequireAnyPermission,
} from '../../common/decorators/roles.decorator.js';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
import { extractUserBranchScope } from '../../common/utils/branch-scope.util.js';

@Controller('students')
@UseGuards(AuthGuard, RolesGuard, BranchScopeGuard)
export class StudentsController {
  constructor(private readonly studentsService: StudentsService) {}

  @Get()
  @RequireAnyPermission(
    Permissions.STUDENT_CREATE,
    Permissions.STUDENT_EDIT_PROFILE,
    Permissions.STUDENT_VIEW_BILLING_ONLY,
    Permissions.STUDENT_HEALTH_VIEW
  )
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: any
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = StudentListQuerySchema.parse(query);
    const result = await this.studentsService.getStudents(user.activeTenantId, validated, {
      role: user.activeRole,
      effectivePermissions: user.effectivePermissions,
      branchScope: extractUserBranchScope(user),
    });
    return {
      success: true,
      data: result,
      timestamp: new Date().toISOString(),
    };
  }

  @Get(':id')
  @RequireAnyPermission(
    Permissions.STUDENT_CREATE,
    Permissions.STUDENT_EDIT_PROFILE,
    Permissions.STUDENT_VIEW_BILLING_ONLY,
    Permissions.STUDENT_HEALTH_VIEW
  )
  async get(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const student = await this.studentsService.getStudent(
      user.activeTenantId,
      id,
      user.activeRole || 'RECEPTIONIST',
      user.id,
      user.effectivePermissions,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: student,
      timestamp: new Date().toISOString(),
    };
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission(Permissions.STUDENT_CREATE)
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: CreateStudentRequest,
    @Req() req: FastifyRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = CreateStudentSchema.parse(body);
    const student = await this.studentsService.createStudent(
      user.activeTenantId,
      validated,
      user.id,
      {
        ip: req.ip,
        userAgent: req.headers['user-agent'],
      },
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: student,
      timestamp: new Date().toISOString(),
    };
  }

  @Patch(':id')
  @RequirePermission(Permissions.STUDENT_EDIT_PROFILE)
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: UpdateStudentRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = UpdateStudentSchema.parse(body);
    const updated = await this.studentsService.updateStudent(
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

  @Post(':id/health')
  @RequirePermission(Permissions.STUDENT_HEALTH_VIEW)
  async updateHealth(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: StudentHealthDisclaimerInput,
    @Req() req: FastifyRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = StudentHealthDisclaimerInputSchema.parse(body);
    await this.studentsService.updateStudentHealth(
      user.activeTenantId,
      id,
      validated,
      user.id,
      { ip: req.ip },
      extractUserBranchScope(user)
    );
    return {
      success: true,
      message: 'Student health disclaimer updated and encrypted at rest',
      timestamp: new Date().toISOString(),
    };
  }

  @Post(':id/consent')
  @RequirePermission(Permissions.STUDENT_EDIT_PROFILE)
  async recordConsent(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: StudentConsentInput,
    @Req() req: FastifyRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = StudentConsentInputSchema.parse(body);
    await this.studentsService.recordStudentConsent(
      user.activeTenantId,
      id,
      validated,
      user.id,
      {
        ip: req.ip,
        userAgent: req.headers['user-agent'],
      },
      extractUserBranchScope(user)
    );
    return {
      success: true,
      message: 'Student consent recorded',
      timestamp: new Date().toISOString(),
    };
  }

  @Get(':id/timeline')
  @RequireAnyPermission(
    Permissions.STUDENT_CREATE,
    Permissions.STUDENT_EDIT_PROFILE,
    Permissions.STUDENT_VIEW_BILLING_ONLY,
    Permissions.STUDENT_HEALTH_VIEW
  )
  async getTimeline(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const timeline = await this.studentsService.getStudentTimeline(
      user.activeTenantId,
      id,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: timeline,
      timestamp: new Date().toISOString(),
    };
  }

  @Get(':id/tracking')
  @RequireAnyPermission(
    Permissions.STUDENT_CREATE,
    Permissions.STUDENT_EDIT_PROFILE,
    Permissions.STUDENT_VIEW_BILLING_ONLY,
    Permissions.STUDENT_HEALTH_VIEW
  )
  async getTracking(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const tracking = await this.studentsService.getStudentTracking(
      user.activeTenantId,
      id,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: tracking,
      timestamp: new Date().toISOString(),
    };
  }

  @Post(':id/notes')
  @RequireAnyPermission(Permissions.STUDENT_EDIT_PROFILE, Permissions.STUDENT_HEALTH_VIEW)
  async addNote(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: CreateStudentNoteRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = CreateStudentNoteSchema.parse(body);
    const activity = await this.studentsService.addStudentNote(
      user.activeTenantId,
      id,
      validated,
      user.id,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: activity,
      timestamp: new Date().toISOString(),
    };
  }
}
