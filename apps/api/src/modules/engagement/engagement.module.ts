import { Module } from '@nestjs/common';
import { AuditService } from '../../common/services/audit.service.js';
import { StudentsModule } from '../students/students.module.js';
import { EngagementController, StudentEngagementController } from './engagement.controller.js';
import { EngagementService } from './engagement.service.js';

@Module({
  imports: [StudentsModule],
  controllers: [EngagementController, StudentEngagementController],
  providers: [EngagementService, AuditService],
  exports: [EngagementService],
})
export class EngagementModule {}
