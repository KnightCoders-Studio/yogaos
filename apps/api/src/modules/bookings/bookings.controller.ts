import {
  Controller,
  Get,
  Post,
  Param,
  Query,
  Body,
  UseGuards,
  HttpCode,
  HttpStatus,
  BadRequestException,
} from '@nestjs/common';
import {
  CreateBookingRequest,
  CreateBookingSchema,
  ModerateOnlineClassSchema,
  CancelBookingRequest,
  CancelBookingSchema,
  BookingListQuerySchema,
  MarkAttendanceRequest,
  MarkAttendanceSchema,
  CheckOutAttendanceRequest,
  CheckOutAttendanceSchema,
} from '@yogaos/contracts';
import { BookingsService } from './bookings.service.js';
import { AttendanceService } from './attendance.service.js';
import { OnlineClassroomService } from './online-classroom.service.js';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { BranchScopeGuard } from '../../common/guards/branch-scope.guard.js';
import { RequireRoles } from '../../common/decorators/roles.decorator.js';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
import { extractUserBranchScope } from '../../common/utils/branch-scope.util.js';

@Controller('bookings')
@UseGuards(AuthGuard, RolesGuard, BranchScopeGuard)
export class BookingsController {
  constructor(
    private readonly bookingsService: BookingsService,
    private readonly attendanceService: AttendanceService,
    private readonly onlineClassroom: OnlineClassroomService,
  ) {}

  @Get()
  @RequireRoles('OWNER', 'MANAGER', 'RECEPTIONIST', 'INSTRUCTOR')
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: any
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = BookingListQuerySchema.parse(query);
    const result = await this.bookingsService.getBookings(
      user.activeTenantId,
      validated,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: result,
      timestamp: new Date().toISOString(),
    };
  }

  @Get('student/:studentId')
  @RequireRoles('OWNER', 'MANAGER', 'RECEPTIONIST', 'INSTRUCTOR')
  async getStudentBookings(
    @CurrentUser() user: AuthenticatedUser,
    @Param('studentId') studentId: string
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const bookings = await this.bookingsService.getStudentBookings(
      user.activeTenantId,
      studentId,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: bookings,
      timestamp: new Date().toISOString(),
    };
  }

  @Get('roster/:sessionId')
  @RequireRoles('OWNER', 'MANAGER', 'RECEPTIONIST', 'INSTRUCTOR')
  async getSessionRoster(
    @CurrentUser() user: AuthenticatedUser,
    @Param('sessionId') sessionId: string
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const roster = await this.attendanceService.getSessionRoster(
      user.activeTenantId,
      sessionId,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: roster,
      timestamp: new Date().toISOString(),
    };
  }

  @Get(':id')
  @RequireRoles('OWNER', 'MANAGER', 'RECEPTIONIST', 'INSTRUCTOR')
  async get(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const booking = await this.bookingsService.getBooking(
      user.activeTenantId,
      id,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: booking,
      timestamp: new Date().toISOString(),
    };
  }

  @Post('roster/:sessionId/video-token')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR')
  async getHostVideoAccess(@CurrentUser() user: AuthenticatedUser, @Param('sessionId') sessionId: string) {
    if (!user.activeTenantId) throw new BadRequestException('No active organization context selected');
    const data = await this.onlineClassroom.issueStaffAccess(
      user.activeTenantId, sessionId, user.id, extractUserBranchScope(user),
    );
    return { success: true, data, timestamp: new Date().toISOString() };
  }

  /** Students who were taken out of a running online class. */
  @Get('roster/:sessionId/video-people')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR')
  async removedFromClass(@CurrentUser() user: AuthenticatedUser, @Param('sessionId') sessionId: string) {
    if (!user.activeTenantId) throw new BadRequestException('No active organization context selected');
    return { success: true, data: await this.onlineClassroom.removedStudents(user.activeTenantId, sessionId, extractUserBranchScope(user)) };
  }

  /** Mute, ask to unmute, take out or let back in. */
  @Post('roster/:sessionId/video-people')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR')
  async moderateClass(@CurrentUser() user: AuthenticatedUser, @Param('sessionId') sessionId: string, @Body() body: unknown) {
    if (!user.activeTenantId) throw new BadRequestException('No active organization context selected');
    const parsed = ModerateOnlineClassSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Choose a student and what to do');
    return { success: true, data: await this.onlineClassroom.moderate(user.activeTenantId, sessionId, user.id, extractUserBranchScope(user), parsed.data) };
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequireRoles('OWNER', 'MANAGER', 'RECEPTIONIST', 'INSTRUCTOR')
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: CreateBookingRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = CreateBookingSchema.parse(body);
    const created = await this.bookingsService.createBooking(
      user.activeTenantId,
      validated,
      user.id,
      undefined,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: created,
      timestamp: new Date().toISOString(),
    };
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('OWNER', 'MANAGER', 'RECEPTIONIST', 'INSTRUCTOR')
  async cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: CancelBookingRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = CancelBookingSchema.parse(body || {});
    const cancelled = await this.bookingsService.cancelBooking(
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

  @Post(':id/attendance')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('OWNER', 'MANAGER', 'RECEPTIONIST', 'INSTRUCTOR')
  async markAttendance(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: MarkAttendanceRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = MarkAttendanceSchema.parse(body);
    const result = await this.attendanceService.markAttendance(
      user.activeTenantId,
      id,
      validated,
      user.id,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: result,
      timestamp: new Date().toISOString(),
    };
  }

  @Post(':id/checkout')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('OWNER', 'MANAGER', 'RECEPTIONIST', 'INSTRUCTOR')
  async checkOutAttendance(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: CheckOutAttendanceRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = CheckOutAttendanceSchema.parse(body || {});
    const result = await this.attendanceService.checkOutAttendance(
      user.activeTenantId,
      id,
      user.id,
      validated,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: result,
      timestamp: new Date().toISOString(),
    };
  }

  @Post('roster/:sessionId/complete-session')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR')
  async completeSessionAttendance(
    @CurrentUser() user: AuthenticatedUser,
    @Param('sessionId') sessionId: string
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const result = await this.attendanceService.completeSessionAttendance(
      user.activeTenantId,
      sessionId,
      user.id,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: result,
      timestamp: new Date().toISOString(),
    };
  }

  @Post('roster/:sessionId/mark-missed')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('OWNER', 'MANAGER', 'RECEPTIONIST', 'INSTRUCTOR')
  async finalizeMissed(
    @CurrentUser() user: AuthenticatedUser,
    @Param('sessionId') sessionId: string
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const result = await this.attendanceService.finalizeMissedAttendance(
      user.activeTenantId,
      sessionId,
      user.id,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: result,
      timestamp: new Date().toISOString(),
    };
  }
}
