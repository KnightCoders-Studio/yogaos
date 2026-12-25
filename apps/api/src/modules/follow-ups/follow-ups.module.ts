import { Module } from '@nestjs/common';
import { AuditService } from '../../common/services/audit.service.js';
import { FollowUpsController } from './follow-ups.controller.js';

@Module({ controllers: [FollowUpsController], providers: [AuditService] })
export class FollowUpsModule {}
