import { Module } from '@nestjs/common';
import { LeadsModule } from '../leads/leads.module.js';
import { ClassesModule } from '../classes/classes.module.js';
import { FinanceModule } from '../finance/finance.module.js';
import { InstituteModule } from '../institute/institute.module.js';
import { PayrollModule } from '../payroll/payroll.module.js';
import { RemindersModule } from '../reminders/reminders.module.js';
import { ChatsModule } from '../chats/chats.module.js';
import { WebsiteModule } from '../website/website.module.js';
import { CryptoService } from '../../common/services/crypto.service.js';
import { TenantContextService } from '../../common/context/tenant-context.js';
import { AssistantController } from './assistant.controller.js';
import { LeoServices } from './services.js';

/** Assistant Leo: AI chat with live studio data, confirm-card actions and realtime voice (management console). */
@Module({
  imports: [LeadsModule, ClassesModule, InstituteModule, FinanceModule, PayrollModule, RemindersModule, WebsiteModule, ChatsModule],
  controllers: [AssistantController],
  providers: [LeoServices, CryptoService, TenantContextService],
})
export class AssistantModule {}
