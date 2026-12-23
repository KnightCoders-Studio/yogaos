import { Module } from '@nestjs/common';
import { AuditService } from '../../common/services/audit.service.js';
import { BatchFeesService } from '../classes/batch-fees.service.js';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';

@Module({ controllers: [ReportsController], providers: [ReportsService, BatchFeesService, AuditService] })
export class ReportsModule {}
