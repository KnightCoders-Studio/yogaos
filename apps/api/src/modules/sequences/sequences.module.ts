import { Module } from '@nestjs/common';
import { AuditService } from '../../common/services/audit.service.js';
import { SequencesV2Controller } from './sequences-v2.controller.js';
import { SequencesV2Service } from './sequences-v2.service.js';
import { StudioFoldersController } from './studio-folders.controller.js';

@Module({
  controllers: [SequencesV2Controller, StudioFoldersController],
  providers: [SequencesV2Service, AuditService],
  exports: [SequencesV2Service],
})
export class SequencesModule {}
