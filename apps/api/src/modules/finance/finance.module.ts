import { Module } from '@nestjs/common';
import { AuditService } from '../../common/services/audit.service.js';
import { FinanceController } from './finance.controller.js';
import { FinanceService } from './finance.service.js';

@Module({
  controllers: [FinanceController],
  providers: [FinanceService, AuditService],
  exports: [FinanceService],
})
export class FinanceModule {}
