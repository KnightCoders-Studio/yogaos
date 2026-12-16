import { Module } from '@nestjs/common';
import { MediaController } from './media.controller.js';
import { MediaFilesController } from './media-files.controller.js';
import { MediaService } from './media.service.js';
import { AuditService } from '../../common/services/audit.service.js';
import { KokoroTtsProvider } from './tts/kokoro-tts.provider.js';
import { TtsService } from './tts/tts.service.js';
import { TtsController } from './tts/tts.controller.js';
import { MediaFoldersController } from './media-folders.controller.js';
import { MediaFoldersService } from './media-folders.service.js';

@Module({
  controllers: [MediaController, MediaFilesController, TtsController, MediaFoldersController],
  providers: [MediaService, MediaFoldersService, AuditService, KokoroTtsProvider, TtsService],
  exports: [MediaService, TtsService],
})
export class MediaModule {}
