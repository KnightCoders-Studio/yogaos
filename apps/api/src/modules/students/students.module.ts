import { Module } from '@nestjs/common';
import { StudentsController } from './students.controller.js';
import { StudentsService } from './students.service.js';
import { StudentAuthController, StudentPortalController } from './student-portal.controller.js';
import { StudentPortalService } from './student-portal.service.js';
import { CryptoService } from '../../common/services/crypto.service.js';
import { AuditService } from '../../common/services/audit.service.js';
import { TenantContextService } from '../../common/context/tenant-context.js';
import { BookingsModule } from '../bookings/bookings.module.js';
import { ClassesModule } from "../classes/classes.module.js";
import { BillingModule } from '../billing/billing.module.js';

@Module({
  imports: [BookingsModule, BillingModule, ClassesModule],
  controllers: [StudentsController, StudentAuthController, StudentPortalController],
  providers: [
    StudentsService,
    StudentPortalService,
    CryptoService,
    AuditService,
    TenantContextService,
  ],
  exports: [StudentsService, StudentPortalService],
})
export class StudentsModule {}
