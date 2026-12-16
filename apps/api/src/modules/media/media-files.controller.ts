import {
  Controller,
  Get,
  Param,
  Query,
  Req,
  Res,
  NotFoundException,
} from '@nestjs/common';
import { FastifyReply, FastifyRequest } from 'fastify';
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
  async serveFile(
    @Param('fileName') fileName: string,
    @Query('kind') kind: string | undefined,
    @Req() req: FastifyRequest,
    @Res() res: FastifyReply
  ) {
    const safeName = path.basename(fileName);
    const uploadsDir = path.resolve(process.cwd(), 'uploads');
    const filePath = path.join(uploadsDir, safeName);

    if (!fs.existsSync(filePath)) {
      throw new NotFoundException('Media file not found');
    }

    const ext = path.extname(safeName).toLowerCase();
    if (ext === '.pdf' || !MIME_BY_EXT[ext]) {
      throw new NotFoundException('Public media file not found');
    }

    const contentType =
      ext === '.webm' && kind === 'audio' ? 'audio/webm' : MIME_BY_EXT[ext];
    const stat = fs.statSync(filePath);
    const total = stat.size;
    const rangeHeader = req.headers.range;

    res.header('Accept-Ranges', 'bytes');
    res.header('Content-Type', contentType);
    res.header('Cache-Control', 'public, max-age=31536000, immutable');

    if (rangeHeader && rangeHeader.startsWith('bytes=')) {
      const [rawStart, rawEnd] = rangeHeader.replace('bytes=', '').split('-');
      const start = rawStart ? Number.parseInt(rawStart, 10) : 0;
      const end = rawEnd ? Math.min(Number.parseInt(rawEnd, 10), total - 1) : total - 1;
      if (Number.isFinite(start) && Number.isFinite(end) && start >= 0 && start <= end && end < total) {
        res.code(206);
        res.header('Content-Range', `bytes ${start}-${end}/${total}`);
        res.header('Content-Length', String(end - start + 1));
        return res.send(fs.createReadStream(filePath, { start, end }));
      }
    }

    res.header('Content-Length', String(total));
    return res.send(fs.createReadStream(filePath));
  }
}
