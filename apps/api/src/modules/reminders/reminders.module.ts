import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { RemindersController } from './reminders.controller.js';
import { RemindersService } from './reminders.service.js';
import { ReminderChannelsService } from './reminder-channels.service.js';

@Module({
  imports: [AuthModule],
  controllers: [RemindersController],
  providers: [RemindersService, ReminderChannelsService],
  exports: [RemindersService, ReminderChannelsService],
})
export class RemindersModule {}
