import { Module } from '@nestjs/common';
import { BookingsController } from './bookings.controller.js';
import { PublicJoinController } from './public-join.controller.js';
import { BookingsService } from './bookings.service.js';
import { AttendanceService } from './attendance.service.js';
import { OnlineClassroomService } from './online-classroom.service.js';
import { CryptoService } from '../../common/services/crypto.service.js';
import { AuditService } from '../../common/services/audit.service.js';
import { TenantContextService } from '../../common/context/tenant-context.js';

@Module({
  controllers: [BookingsController, PublicJoinController],
  providers: [
    BookingsService,
    AttendanceService,
    OnlineClassroomService,
    CryptoService,
    AuditService,
    TenantContextService,
  ],
  exports: [BookingsService, AttendanceService, OnlineClassroomService],
})
export class BookingsModule {}
