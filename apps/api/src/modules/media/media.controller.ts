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
} from '@nestjs/common';
import { FastifyRequest } from 'fastify';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import {
  CreateMediaAssetSchema,
  UpdateMediaAssetSchema,
  ReplaceMediaAssetSchema,
  MediaListQuerySchema,
  UploadMediaFileSchema,
} from '@yogaos/contracts';
import { MediaService } from './media.service.js';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { RequireRoles } from '../../common/decorators/roles.decorator.js';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';

@Controller('media')
@UseGuards(AuthGuard, RolesGuard)
export class MediaController {
  constructor(private readonly mediaService: MediaService) {}

  @Get()
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'RECEPTIONIST')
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
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'RECEPTIONIST')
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
    const url = `${protocol}://${host}/v1/media/files/${encodeURIComponent(storedName)}`;
    const storageKey = `studios/${user.activeTenantId || 'shared'}/${validated.mediaType.toLowerCase()}s/${storedName}`;

    return {
      success: true,
      data: {
        fileName: validated.fileName,
        fileSize: buffer.length,
        mimeType: validated.mimeType,
        storageKey,
        url,
        sha256Hash,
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
