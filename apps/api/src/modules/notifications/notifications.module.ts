import { Module } from '@nestjs/common';
import { AuditService } from '../../common/services/audit.service.js';
import { ChatsModule } from '../chats/chats.module.js';
import { BatchFeesService } from '../classes/batch-fees.service.js';
import { InstituteModule } from '../institute/institute.module.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';
import { PushService } from './push.service.js';

@Module({ imports: [ChatsModule, InstituteModule], controllers: [NotificationsController], providers: [NotificationsService, PushService, BatchFeesService, AuditService] })
export class NotificationsModule {}
