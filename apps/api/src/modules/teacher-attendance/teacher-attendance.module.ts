import { Module } from '@nestjs/common';
import { AuditService } from '../../common/services/audit.service.js';
import { InstituteModule } from '../institute/institute.module.js';
import { TeacherAttendanceController } from './teacher-attendance.controller.js';
import { TeacherAttendanceService } from './teacher-attendance.service.js';

@Module({ imports: [InstituteModule], controllers: [TeacherAttendanceController], providers: [TeacherAttendanceService, AuditService], exports: [TeacherAttendanceService] })
export class TeacherAttendanceModule {}
