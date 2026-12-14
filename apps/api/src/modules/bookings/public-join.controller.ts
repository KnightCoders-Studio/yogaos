import {
  Controller,
  UseGuards,
  BadRequestException,
  Get,
  Post,
  Param,
  Headers,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import {RateLimit,RateLimitGuard} from '../../common/guards/rate-limit.guard.js';
import { BookingsService } from './bookings.service.js';
import { AttendanceService } from './attendance.service.js';
import { OnlineClassroomService } from './online-classroom.service.js';

@Controller('public/join')
@UseGuards(RateLimitGuard)
@RateLimit(90,60)
export class PublicJoinController {
  constructor(
    private readonly bookingsService: BookingsService,
    private readonly attendanceService: AttendanceService,
    private readonly onlineClassroom: OnlineClassroomService,
  ) {}

  @Get(':token')
  async getJoinDetails(@Param('token') token: string) {
    const info = await this.bookingsService.getPublicJoinInfo(token);
    return {
      success: true,
      data: info,
      timestamp: new Date().toISOString(),
    };
  }

  @Post(':token/video-token')
  @HttpCode(HttpStatus.OK)
  async getStudentVideoAccess(@Param('token') token: string, @Headers('authorization') authorization?: string) {
    const data = await this.onlineClassroom.issueStudentAccess(token, authorization);
    return { success: true, data, timestamp: new Date().toISOString() };
  }

  @Post(':token/checkin')
  @HttpCode(HttpStatus.OK)
  async checkInWithToken(
    @Param('token') token: string,
    @Headers('authorization') authorization?: string
  ) {
    const booking = await this.onlineClassroom.studentBooking(token, authorization);
    await this.onlineClassroom.assertStudentConnected(booking.session.id, booking.id);
    if (booking.attendance?.checkedOutAt) throw new BadRequestException('This booking has already been checked out');
    if (!booking.attendance) {
      await this.attendanceService.markAttendance(
        booking.tenantId,
        booking.id,
        {
          status: 'ATTENDED',
          checkInMethod: 'ONLINE_TOKEN',
          attendanceMode: 'ONLINE',
          notes: 'Verified connection to the online classroom',
        },
        booking.session.instructorId,
        undefined,
        true,
      );
    }

    const updated = await this.bookingsService.getPublicJoinInfo(token);
    return {
      success: true,
      data: updated,
      timestamp: new Date().toISOString(),
    };
  }

  @Post(':token/heartbeat')
  @HttpCode(HttpStatus.OK)
  async heartbeat(@Param('token') token: string, @Headers('authorization') authorization?: string) {
    const booking = await this.onlineClassroom.studentBooking(token, authorization);
    await this.onlineClassroom.assertStudentConnected(booking.session.id, booking.id);
    const updated = await this.bookingsService.heartbeatPublicJoin(token);
    return {
      success: true,
      data: updated,
      timestamp: new Date().toISOString(),
    };
  }

  @Post(':token/checkout')
  @HttpCode(HttpStatus.OK)
  async checkOutWithToken(@Param('token') token: string, @Headers('authorization') authorization?: string) {
    const booking = await this.onlineClassroom.studentBooking(token, authorization, true);
    if (!booking.attendance?.checkedOutAt) {
      await this.attendanceService.checkOutAttendance(
        booking.tenantId, booking.id, booking.session.instructorId, { notes: 'Student left the online classroom' },
      );
    }

    const updated = await this.bookingsService.getPublicJoinInfo(token);
    return {
      success: true,
      data: updated,
      timestamp: new Date().toISOString(),
    };
  }
}
