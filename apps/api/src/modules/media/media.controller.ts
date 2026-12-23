import {
  Controller,
  Get,
  Post,
  Patch,
  Put,
  Delete,
  Param,
  Query,
  Body,
  UseGuards,
  HttpCode,
  HttpStatus,
  BadRequestException,
  Req,
  Res,
} from '@nestjs/common';
import { FastifyReply, FastifyRequest } from 'fastify';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { pipeline } from 'stream/promises';
import { Transform } from 'stream';
import { MediaType } from '@yogaos/database';
import {
  CreateMediaAssetSchema,
  UpdateMediaAssetSchema,
  ReplaceMediaAssetSchema,
  MediaListQuerySchema,
  UploadMediaFileSchema,
  MediaTypeEnum,
} from '@yogaos/contracts';
import { MediaService } from './media.service.js';
import { probeMediaDurationMs } from './media-probe.util.js';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { RequireRoles } from '../../common/decorators/roles.decorator.js';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';

function startsAsPdf(file: string) {
  const head = Buffer.alloc(1024), fd = fs.openSync(file, 'r');
  try { fs.readSync(fd, head, 0, head.length, 0); } finally { fs.closeSync(fd); }
  return head.includes('%PDF-');
}

@Controller('media')
@UseGuards(AuthGuard, RolesGuard)
export class MediaController {
  constructor(private readonly mediaService: MediaService) {}

  @Get()
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST', 'RECEPTIONIST')
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: any
  ) {
    const validated = MediaListQuerySchema.parse(query);
    const result = await this.mediaService.listMedia(user.activeTenantId ?? null, validated);
    return {
      success: true,
      data: result,
      timestamp: new Date().toISOString(),
    };
  }

  @Get(':id')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST', 'RECEPTIONIST')
  async get(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string
  ) {
    const media = await this.mediaService.getMedia(user.activeTenantId ?? null, id);
    return {
      success: true,
      data: media,
      timestamp: new Date().toISOString(),
    };
  }

  @Get(':id/file')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST', 'RECEPTIONIST')
  async document(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Res() res: FastifyReply) {
    const { file, size } = await this.mediaService.documentFile(user.activeTenantId ?? null, id);
    res.header('Content-Type', 'application/pdf').header('Content-Length', String(size)).header('Cache-Control', 'private, no-store').header('X-Content-Type-Options', 'nosniff');
    return res.send(fs.createReadStream(file));
  }

  @Post('upload')
  @HttpCode(HttpStatus.CREATED)
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR')
  async uploadFile(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: any,
    @Req() req: FastifyRequest
  ) {
    const validated = UploadMediaFileSchema.parse(body);
    if(validated.mediaType==='DOCUMENT')throw new BadRequestException('Private document storage is not configured');
    const base64Payload = validated.contentBase64.includes(',')
      ? validated.contentBase64.split(',')[1]
      : validated.contentBase64;
    const buffer = Buffer.from(base64Payload, 'base64');

    if (buffer.length === 0) {
      throw new BadRequestException('Uploaded file content is empty');
    }

    this.mediaService.validateMediaFile(validated.mediaType, validated.mimeType, buffer.length);

    const uploadsDir = path.resolve(process.cwd(), 'uploads');
    fs.mkdirSync(uploadsDir, { recursive: true });

    const safeBase = path.basename(validated.fileName).replace(/[^a-zA-Z0-9._-]/g, '_');
    const storedName = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${safeBase}`;
    const targetPath = path.join(uploadsDir, storedName);
    fs.writeFileSync(targetPath, buffer);

    const sha256Hash = crypto.createHash('sha256').update(buffer).digest('hex');
    const host = req.headers.host || `localhost:${process.env.API_PORT || 4000}`;
    const protocol = req.protocol || 'http';
    const kindQuery = validated.mediaType === 'AUDIO' && path.extname(storedName).toLowerCase() === '.webm' ? '?kind=audio' : '';
    const url = `${protocol}://${host}/v1/media/files/${encodeURIComponent(storedName)}${kindQuery}`;
    const storageKey = `studios/${user.activeTenantId || 'shared'}/${validated.mediaType.toLowerCase()}s/${storedName}`;
    const durationMs =
      validated.mediaType === 'AUDIO' || validated.mediaType === 'VIDEO'
        ? await probeMediaDurationMs(targetPath)
        : null;
    const durationSeconds = durationMs ? Math.round(durationMs / 1000) : undefined;

    return {
      success: true,
      data: {
        fileName: validated.fileName,
        fileSize: buffer.length,
        mimeType: validated.mimeType,
        storageKey,
        url,
        sha256Hash,
        durationSeconds,
        durationMs,
      },
      timestamp: new Date().toISOString(),
    };
  }

  @Post('upload-multipart')
  @HttpCode(HttpStatus.CREATED)
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR')
  async uploadMultipart(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: FastifyRequest
  ) {
    const mpReq = req as FastifyRequest & {
      isMultipart?: () => boolean;
      file?: () => Promise<any>;
    };
    if (!mpReq.isMultipart?.()) {
      throw new BadRequestException('Expected multipart/form-data upload');
    }

    const part = await mpReq.file?.();
    if (!part) {
      throw new BadRequestException('No file provided in multipart upload');
    }

    const mediaTypeField = Array.isArray(part.fields?.mediaType)
      ? part.fields.mediaType[0]
      : part.fields?.mediaType;
    const rawMediaType =
      mediaTypeField && 'value' in mediaTypeField && typeof mediaTypeField.value === 'string'
        ? mediaTypeField.value
        : undefined;
    const inferredType: MediaType = rawMediaType
      ? (MediaTypeEnum.parse(rawMediaType) as MediaType)
      : part.mimetype?.startsWith('video/')
        ? 'VIDEO'
        : part.mimetype?.startsWith('audio/')
          ? 'AUDIO'
          : part.mimetype?.startsWith('image/')
            ? 'IMAGE'
            : 'DOCUMENT';

    const originalName = part.filename || 'upload.bin';
    const mimeType = (part.mimetype || 'application/octet-stream').toLowerCase();
    // Validate MIME up-front with nominal size 1 before streaming bytes
    this.mediaService.validateMediaFile(inferredType, mimeType, 1);

    const uploadsDir = path.resolve(process.cwd(), 'uploads');
    fs.mkdirSync(uploadsDir, { recursive: true });
    const isDocument = inferredType === 'DOCUMENT';
    // The public file route never serves .pdf names, so a PDF must always be stored under one.
    const safeBase = path.basename(originalName).replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.pdf$/i, '') + (isDocument || /\.pdf$/i.test(originalName) ? '.pdf' : '');
    const storedName = `${Date.now()}-${isDocument ? crypto.randomUUID() : crypto.randomUUID().slice(0, 8)}-${safeBase}`;
    const targetPath = path.join(uploadsDir, storedName);

    let fileSize = 0;
    const hash = crypto.createHash('sha256');
    const meter = new Transform({
      transform(chunk: Buffer, _enc, cb) {
        fileSize += chunk.length;
        hash.update(chunk);
        cb(null, chunk);
      },
    });

    try {
      await pipeline(part.file, meter, fs.createWriteStream(targetPath));
      if (part.file.truncated) {
        throw new BadRequestException('Uploaded file exceeds maximum allowed size');
      }
      if (fileSize === 0) {
        throw new BadRequestException('Uploaded file content is empty');
      }
      this.mediaService.validateMediaFile(inferredType, mimeType, fileSize);
      if (isDocument && !startsAsPdf(targetPath)) throw new BadRequestException('This file is not a PDF');
    } catch (err) {
      fs.rmSync(targetPath, { force: true });
      throw err;
    }

    const sha256Hash = hash.digest('hex');
    const host = req.headers.host || `localhost:${process.env.API_PORT || 4000}`;
    const protocol = req.protocol || 'http';
    const kindQuery = inferredType === 'AUDIO' && path.extname(storedName).toLowerCase() === '.webm' ? '?kind=audio' : '';
    const url = `${protocol}://${host}/v1/media/files/${encodeURIComponent(storedName)}${kindQuery}`;
    const storageKey = `studios/${user.activeTenantId || 'shared'}/${inferredType.toLowerCase()}s/${storedName}`;
    const durationMs =
      inferredType === 'AUDIO' || inferredType === 'VIDEO'
        ? await probeMediaDurationMs(targetPath)
        : null;
    const durationSeconds = durationMs ? Math.round(durationMs / 1000) : undefined;

    return {
      success: true,
      data: {
        fileName: originalName,
        fileSize,
        mimeType,
        mediaType: inferredType,
        storageKey,
        url,
        sha256Hash,
        durationSeconds,
        durationMs,
      },
      timestamp: new Date().toISOString(),
    };
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR')
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: any
  ) {
    const validated = CreateMediaAssetSchema.parse(body);
    const media = await this.mediaService.createMedia(
      user.activeTenantId ?? null,
      validated,
      user.id
    );
    return {
      success: true,
      data: media,
      timestamp: new Date().toISOString(),
    };
  }

  @Patch(':id')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR')
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: any
  ) {
    const validated = UpdateMediaAssetSchema.parse(body);
    const media = await this.mediaService.updateMedia(
      user.activeTenantId ?? null,
      id,
      validated,
      user.id
    );
    return {
      success: true,
      data: media,
      timestamp: new Date().toISOString(),
    };
  }

  @Put(':id/replace')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR')
  async replace(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: any
  ) {
    const validated = ReplaceMediaAssetSchema.parse(body);
    const media = await this.mediaService.replaceMedia(
      user.activeTenantId ?? null,
      id,
      validated,
      user.id
    );
    return {
      success: true,
      data: media,
      timestamp: new Date().toISOString(),
    };
  }

  @Delete(':id')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR')
  async archive(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string
  ) {
    const result = await this.mediaService.archiveMedia(
      user.activeTenantId ?? null,
      id,
      user.id
    );
    return {
      success: true,
      data: result,
      timestamp: new Date().toISOString(),
    };
  }
}
