import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  CreateClassRecordingSchema,
  CreatePracticeLogSchema,
  LocationCheckInSchema,
  ResolveLocationExceptionSchema,
  UpdateBranchLocationSettingsSchema,
  UpdateClassRecordingSchema,
} from '@yogaos/contracts';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { RequireRoles } from '../../common/decorators/roles.decorator.js';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
import { StudentPortalService } from '../students/student-portal.service.js';
import { EngagementService } from './engagement.service.js';

@Controller('engagement')
@UseGuards(AuthGuard, RolesGuard)
export class EngagementController {
  constructor(private readonly engagement: EngagementService) {}

  @Get('settings')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST')
  async getSettings(@CurrentUser() user: AuthenticatedUser) {
    if (!user.activeTenantId) throw new BadRequestException('No active organization context');
    const data = await this.engagement.getSettings(user.activeTenantId);
    return { success: true, data, timestamp: new Date().toISOString() };
  }

  @Put('settings')
  @RequireRoles('OWNER')
  async updateSettings(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    if (!user.activeTenantId) throw new BadRequestException('No active organization context');
    const data = await this.engagement.updateSettings(user.activeTenantId, user.id, body);
    return { success: true, data, timestamp: new Date().toISOString() };
  }

  // Recordings (Teacher/Owner)
  @Get('recordings')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST')
  async listRecordings(
    @CurrentUser() user: AuthenticatedUser,
    @Query('sessionInstanceId') sessionInstanceId?: string
  ) {
    if (!user.activeTenantId) throw new BadRequestException('No active organization context');
    const data = await this.engagement.listStaffRecordings(user.activeTenantId, sessionInstanceId);
    return { success: true, data, timestamp: new Date().toISOString() };
  }

  @Post('recordings')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST')
  async createRecording(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    if (!user.activeTenantId) throw new BadRequestException('No active organization context');
    const dto = CreateClassRecordingSchema.parse(body);
    const data = await this.engagement.createRecording(
      user.activeTenantId,
      user.id,
      user.activeRole || 'INSTRUCTOR',
      dto
    );
    return { success: true, data, timestamp: new Date().toISOString() };
  }

  @Patch('recordings/:id')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST')
  async updateRecording(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: unknown
  ) {
    if (!user.activeTenantId) throw new BadRequestException('No active organization context');
    const dto = UpdateClassRecordingSchema.parse(body);
    const data = await this.engagement.updateRecording(
      user.activeTenantId,
      id,
      user.id,
      user.activeRole || 'INSTRUCTOR',
      dto
    );
    return { success: true, data, timestamp: new Date().toISOString() };
  }

  @Delete('recordings/:id')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST')
  async deleteRecording(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    if (!user.activeTenantId) throw new BadRequestException('No active organization context');
    const data = await this.engagement.deleteRecording(
      user.activeTenantId,
      id,
      user.id,
      user.activeRole || 'INSTRUCTOR'
    );
    return { success: true, data, timestamp: new Date().toISOString() };
  }

  // Location Attendance Settings & Exceptions
  @Put('branches/:branchId/location')
  @RequireRoles('OWNER')
  async updateBranchLocation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('branchId') branchId: string,
    @Body() body: unknown
  ) {
    if (!user.activeTenantId) throw new BadRequestException('No active organization context');
    const dto = UpdateBranchLocationSettingsSchema.parse(body);
    const data = await this.engagement.updateBranchLocationSettings(
      user.activeTenantId,
      branchId,
      user.id,
      dto
    );
    return { success: true, data, timestamp: new Date().toISOString() };
  }

  @Get('location-exceptions')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST')
  async listExceptions(@CurrentUser() user: AuthenticatedUser) {
    if (!user.activeTenantId) throw new BadRequestException('No active organization context');
    const data = await this.engagement.listLocationExceptions(user.activeTenantId);
    return { success: true, data, timestamp: new Date().toISOString() };
  }

  @Post('location-exceptions/:id/resolve')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST')
  async resolveException(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: unknown
  ) {
    if (!user.activeTenantId) throw new BadRequestException('No active organization context');
    const dto = ResolveLocationExceptionSchema.parse(body);
    const data = await this.engagement.resolveLocationException(
      user.activeTenantId,
      id,
      user.id,
      dto
    );
    return { success: true, data, timestamp: new Date().toISOString() };
  }

  // Owner/Teacher view of a specific student's progress
  @Get('students/:studentId')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST')
  async getStudentProgress(
    @CurrentUser() user: AuthenticatedUser,
    @Param('studentId') studentId: string
  ) {
    if (!user.activeTenantId) throw new BadRequestException('No active organization context');
    const data = await this.engagement.getStudentBundle(user.activeTenantId, studentId);
    return { success: true, data, timestamp: new Date().toISOString() };
  }
}

@Controller('public/student-portal/engagement')
export class StudentEngagementController {
  constructor(
    private readonly engagement: EngagementService,
    private readonly studentPortal: StudentPortalService
  ) {}

  private async resolveStudent(req: any) {
    const auth = req.headers?.authorization as string | undefined;
    if (!auth || !auth.startsWith('Bearer ')) {
      throw new UnauthorizedException('Student session token required.');
    }
    const token = auth.slice(7).trim();
    return this.studentPortal.resolvePortalSession(token);
  }

  @Get()
  async getBundle(@Req() req: any) {
    const session = await this.resolveStudent(req);
    const data = await this.engagement.getStudentBundle(session.tenantId, session.studentId);
    return { success: true, data, timestamp: new Date().toISOString() };
  }

  @Post('practice-logs')
  async createPracticeLog(@Req() req: any, @Body() body: unknown) {
    const session = await this.resolveStudent(req);
    const dto = CreatePracticeLogSchema.parse(body);
    const data = await this.engagement.addSelfPracticeLog(
      session.tenantId,
      session.studentId,
      dto
    );
    return { success: true, data, timestamp: new Date().toISOString() };
  }

  @Post('sessions/:sessionId/location-check-in')
  async locationCheckIn(
    @Req() req: any,
    @Param('sessionId') sessionId: string,
    @Body() body: unknown
  ) {
    const session = await this.resolveStudent(req);
    const dto = LocationCheckInSchema.parse(body);
    const data = await this.engagement.performLocationCheckIn(
      session.tenantId,
      session.studentId,
      sessionId,
      dto
    );
    return { success: true, data, timestamp: new Date().toISOString() };
  }
}
