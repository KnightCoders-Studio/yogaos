import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  BulkMarkSessionAttendanceRequest,
  BulkMarkSessionAttendanceSchema,
  MarkSessionAttendanceRequest,
  MarkSessionAttendanceSchema,
} from '@yogaos/contracts';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { BranchScopeGuard } from '../../common/guards/branch-scope.guard.js';
import { RequireRoles } from '../../common/decorators/roles.decorator.js';
import { AuthenticatedUser, CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { extractUserBranchScope } from '../../common/utils/branch-scope.util.js';
import { SessionAttendanceService } from './session-attendance.service.js';

@Controller('classes')
@UseGuards(AuthGuard, RolesGuard, BranchScopeGuard)
export class SessionAttendanceController {
  constructor(private readonly attendanceService: SessionAttendanceService) {}

  /** Today's and recent classes to take attendance for (a teacher's own batches; all for owners/managers). */
  @Get('attendance/my-classes')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST')
  async myAttendanceClasses(@CurrentUser() user: AuthenticatedUser, @Query('days') days?: string) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    return {
      success: true,
      data: await this.attendanceService.myAttendanceClasses(user.activeTenantId, extractUserBranchScope(user), Number(days) || 7),
      timestamp: new Date().toISOString(),
    };
  }

  @Get('sessions/:id/roster')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST', 'RECEPTIONIST')
  async getSessionRoster(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') sessionId: string
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    return {
      success: true,
      data: await this.attendanceService.getSessionRoster(
        user.activeTenantId,
        sessionId,
        extractUserBranchScope(user)
      ),
      timestamp: new Date().toISOString(),
    };
  }

  @Get('sessions/:id/attendance')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST', 'RECEPTIONIST')
  async getSessionAttendance(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') sessionId: string
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    return {
      success: true,
      data: await this.attendanceService.getSessionAttendance(
        user.activeTenantId,
        sessionId,
        extractUserBranchScope(user)
      ),
      timestamp: new Date().toISOString(),
    };
  }

  @Put('sessions/:id/attendance/:studentId')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST')
  async markAttendance(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') sessionId: string,
    @Param('studentId') studentId: string,
    @Body() body: MarkSessionAttendanceRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = MarkSessionAttendanceSchema.parse(body);
    return {
      success: true,
      data: await this.attendanceService.markAttendance(
        user.activeTenantId,
        sessionId,
        studentId,
        validated,
        user.id,
        extractUserBranchScope(user)
      ),
      timestamp: new Date().toISOString(),
    };
  }

  @Put('sessions/:id/attendance')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST')
  async bulkMarkAttendance(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') sessionId: string,
    @Body() body: BulkMarkSessionAttendanceRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = BulkMarkSessionAttendanceSchema.parse(body);
    return {
      success: true,
      data: await this.attendanceService.bulkMarkAttendance(
        user.activeTenantId,
        sessionId,
        validated,
        user.id,
        extractUserBranchScope(user)
      ),
      timestamp: new Date().toISOString(),
    };
  }

  @Get('enrollments/:id/attendance')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST', 'RECEPTIONIST')
  async getEnrollmentAttendanceHistory(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') enrollmentId: string
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    return {
      success: true,
      data: await this.attendanceService.getEnrollmentAttendanceHistory(
        user.activeTenantId,
        enrollmentId,
        extractUserBranchScope(user)
      ),
      timestamp: new Date().toISOString(),
    };
  }

  @Get('students/:studentId/attendance')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST', 'RECEPTIONIST')
  async getStudentAttendanceHistory(
    @CurrentUser() user: AuthenticatedUser,
    @Param('studentId') studentId: string
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    return {
      success: true,
      data: await this.attendanceService.getStudentAttendanceHistory(
        user.activeTenantId,
        studentId,
        extractUserBranchScope(user)
      ),
      timestamp: new Date().toISOString(),
    };
  }

  @Get('batches/:batchId/attendance-summary')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST', 'RECEPTIONIST')
  async getBatchAttendanceSummary(
    @CurrentUser() user: AuthenticatedUser,
    @Param('batchId') batchId: string
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    return {
      success: true,
      data: await this.attendanceService.getBatchAttendanceSummary(
        user.activeTenantId,
        batchId,
        extractUserBranchScope(user)
      ),
      timestamp: new Date().toISOString(),
    };
  }
}
