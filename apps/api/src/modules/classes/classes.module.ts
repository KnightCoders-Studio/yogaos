import { Module } from '@nestjs/common';
import { ClassTypesController } from './class-types.controller.js';
import { BatchesController } from './batches.controller.js';
import { SessionsController } from './sessions.controller.js';
import { BatchEnrollmentsController } from './batch-enrollments.controller.js';
import { SessionAttendanceController } from './session-attendance.controller.js';
import { ClassTypesService } from './class-types.service.js';
import { BatchesService } from './batches.service.js';
import { SessionsService } from './sessions.service.js';
import { BatchEnrollmentsService } from './batch-enrollments.service.js';
import { SessionAttendanceService } from './session-attendance.service.js';
import { ConflictValidationService } from './conflict-validation.service.js';
import { ClassScheduleMaintenance } from './class-schedule-maintenance.service.js';
import { AuditService } from '../../common/services/audit.service.js';

@Module({
  controllers: [
    ClassTypesController,
    BatchesController,
    SessionsController,
    BatchEnrollmentsController,
    SessionAttendanceController,
  ],
  providers: [
    ClassTypesService,
    BatchesService,
    SessionsService,
    BatchEnrollmentsService,
    SessionAttendanceService,
    ConflictValidationService,
    ClassScheduleMaintenance,
    AuditService,
  ],
  exports: [
    ClassTypesService,
    BatchesService,
    SessionsService,
    BatchEnrollmentsService,
    SessionAttendanceService,
    ConflictValidationService,
  ],
})
export class ClassesModule {}
