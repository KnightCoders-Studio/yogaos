import {
  Controller,
  Get,
  Param,
  Res,
  NotFoundException,
} from '@nestjs/common';
import { FastifyReply } from 'fastify';
import * as fs from 'fs';
import * as path from 'path';

const MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.pdf': 'application/pdf',
};

@Controller('media/files')
export class MediaFilesController {
  @Get(':fileName')
  async serveFile(@Param('fileName') fileName: string, @Res() res: FastifyReply) {
    const safeName = path.basename(fileName);
    const uploadsDir = path.resolve(process.cwd(), 'uploads');
    const filePath = path.join(uploadsDir, safeName);

    if (!fs.existsSync(filePath)) {
      throw new NotFoundException('Media file not found');
    }

    const ext = path.extname(safeName).toLowerCase();
    if(ext==='.pdf'||!MIME_BY_EXT[ext])throw new NotFoundException('Public media file not found');
    const contentType = MIME_BY_EXT[ext];
    const stream = fs.createReadStream(filePath);
    res.header('Content-Type', contentType);
    res.header('Cache-Control', 'public, max-age=31536000, immutable');
    return res.send(stream);
  }
}
