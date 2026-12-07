import {
  Controller,
  Get,
  Post,
  Param,
  Body,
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
  async checkInWithToken(
    @Param('token') token: string,
    @Body() body?: { attendanceMode?: 'ONLINE' | 'OFFLINE' }
  ) {
    const target = await this.bookingsService.resolveBookingForPublicCheckIn(token);
    const chosenMode = body?.attendanceMode || target.attendanceMode;
    if (!target.alreadyAttended) {
      await this.attendanceService.markAttendance(
        target.tenantId,
        target.bookingId,
        {
          status: 'ATTENDED',
          checkInMethod: 'ONLINE_TOKEN',
          attendanceMode: chosenMode,
          notes: `Student checked in (${chosenMode}) via magic join link`,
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

  @Post(':token/heartbeat')
  @HttpCode(HttpStatus.OK)
  async heartbeat(@Param('token') token: string) {
    const updated = await this.bookingsService.heartbeatPublicJoin(token);
    return {
      success: true,
      data: updated,
      timestamp: new Date().toISOString(),
    };
  }

  @Post(':token/checkout')
  @HttpCode(HttpStatus.OK)
  async checkOutWithToken(@Param('token') token: string) {
    const target = await this.bookingsService.resolveBookingForPublicCheckIn(token);
    await this.attendanceService.checkOutAttendance(
      target.tenantId,
      target.bookingId,
      target.checkedInByUserId,
      { notes: 'Student checked out via pass' }
    );

    const updated = await this.bookingsService.getPublicJoinInfo(token);
    return {
      success: true,
      data: updated,
      timestamp: new Date().toISOString(),
    };
  }
}
