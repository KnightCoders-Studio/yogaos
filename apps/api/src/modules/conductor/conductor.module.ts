import { Module } from '@nestjs/common';
import { ConductorController } from './conductor.controller.js';
import { ConductorService } from './conductor.service.js';
import { ConductorV2Controller } from './conductor-v2.controller.js';
import { ConductorV2Service } from './conductor-v2.service.js';
import { AuditService } from '../../common/services/audit.service.js';

@Module({
  controllers: [ConductorController, ConductorV2Controller],
  providers: [ConductorService, ConductorV2Service, AuditService],
  exports: [ConductorService],
})
export class ConductorModule {}
