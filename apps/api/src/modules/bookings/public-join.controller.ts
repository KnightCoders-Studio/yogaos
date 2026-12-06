import {
  Controller,
  Get,
  Post,
  Param,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { BookingsService } from './bookings.service.js';
import { AttendanceService } from './attendance.service.js';

@Controller('public/join')
export class PublicJoinController {
  constructor(
    private readonly bookingsService: BookingsService,
    private readonly attendanceService: AttendanceService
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

  @Post(':token/checkin')
  @HttpCode(HttpStatus.OK)
  async checkInWithToken(@Param('token') token: string) {
    const target = await this.bookingsService.resolveBookingForPublicCheckIn(token);
    if (!target.alreadyAttended) {
      await this.attendanceService.markAttendance(
        target.tenantId,
        target.bookingId,
        {
          status: 'ATTENDED',
          checkInMethod: 'ONLINE_TOKEN',
          notes: 'Student joined via magic link',
        },
        target.checkedInByUserId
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
