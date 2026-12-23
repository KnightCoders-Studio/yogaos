import { Module } from '@nestjs/common';
import { AuditService } from '../../common/services/audit.service.js';
import { BatchFeesService } from '../classes/batch-fees.service.js';
import { FinanceController } from './finance.controller.js';
import { FinanceService } from './finance.service.js';

@Module({
  controllers: [FinanceController],
  providers: [FinanceService, BatchFeesService, AuditService],
  exports: [FinanceService],
})
export class FinanceModule {}
