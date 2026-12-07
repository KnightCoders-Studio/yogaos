import { Module } from '@nestjs/common';
import { PayrollController } from './payroll.controller.js';
import { PayrollService } from './payroll.service.js';
import { BillingModule } from '../billing/billing.module.js';
import { AuditService } from '../../common/services/audit.service.js';
import { TenantContextService } from '../../common/context/tenant-context.js';

@Module({
  imports: [BillingModule],
  controllers: [PayrollController],
  providers: [PayrollService, AuditService, TenantContextService],
  exports: [PayrollService],
})
export class PayrollModule {}
