import { Module } from '@nestjs/common';
import { ConductorV2Controller } from './conductor-v2.controller.js';
import { ConductorV2Service } from './conductor-v2.service.js';
import { AuditService } from '../../common/services/audit.service.js';

@Module({
  controllers: [ConductorV2Controller],
  providers: [ConductorV2Service, AuditService],
  exports: [ConductorV2Service],
})
export class ConductorModule {}
