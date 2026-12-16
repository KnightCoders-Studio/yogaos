import { Module } from '@nestjs/common';
import { SequencesController } from './sequences.controller.js';
import { SequencesService } from './sequences.service.js';
import { AuditService } from '../../common/services/audit.service.js';
import { SequencesV2Controller } from './sequences-v2.controller.js';
import { SequencesV2Service } from './sequences-v2.service.js';

@Module({
  controllers: [SequencesController, SequencesV2Controller],
  providers: [SequencesService, SequencesV2Service, AuditService],
  exports: [SequencesService],
})
export class SequencesModule {}
