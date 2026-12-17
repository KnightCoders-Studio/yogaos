import { Module } from '@nestjs/common';
import { ElementTemplatesController } from './element-templates.controller.js';
import { ElementTemplatesService } from './element-templates.service.js';
import { AuditService } from '../../common/services/audit.service.js';

@Module({
  controllers: [ElementTemplatesController],
  providers: [ElementTemplatesService, AuditService],
  exports: [ElementTemplatesService],
})
export class ElementTemplatesModule {}
