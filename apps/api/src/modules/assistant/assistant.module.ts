import { Module } from '@nestjs/common';
import { LeadsModule } from '../leads/leads.module.js';
import { BookingsModule } from '../bookings/bookings.module.js';
import { CryptoService } from '../../common/services/crypto.service.js';
import { TenantContextService } from '../../common/context/tenant-context.js';
import { AssistantController } from './assistant.controller.js';

/** Assistant Leo: AI chat with live studio data, confirm-card actions and realtime voice (management console). */
@Module({
  imports: [LeadsModule, BookingsModule],
  controllers: [AssistantController],
  providers: [CryptoService, TenantContextService],
})
export class AssistantModule {}
