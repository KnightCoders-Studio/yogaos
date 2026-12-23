import { Module } from '@nestjs/common';
import { AuditService } from '../../common/services/audit.service.js';
import { CryptoService } from '../../common/services/crypto.service.js';
import { ClassesModule } from '../classes/classes.module.js';
import { InstituteModule } from '../institute/institute.module.js';
import { TeacherAttendanceModule } from '../teacher-attendance/teacher-attendance.module.js';
import { FaceAttendanceController } from './face-attendance.controller.js';
import { FaceAttendanceService } from './face-attendance.service.js';
import { FaceEngineService } from './face-engine.service.js';

@Module({ imports: [ClassesModule, InstituteModule, TeacherAttendanceModule], controllers: [FaceAttendanceController], providers: [FaceAttendanceService, FaceEngineService, AuditService, CryptoService] })
export class FaceAttendanceModule {}
