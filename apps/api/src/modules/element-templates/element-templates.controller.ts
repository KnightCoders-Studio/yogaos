import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  CreateElementTemplateSchema,
  ElementTemplateListQuerySchema,
  UpdateElementTemplateSchema,
} from '@yogaos/timeline-engine';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { RequireRoles } from '../../common/decorators/roles.decorator.js';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator.js';
import { ElementTemplatesService } from './element-templates.service.js';

@Controller('element-templates')
@UseGuards(AuthGuard, RolesGuard)
export class ElementTemplatesController {
  constructor(private readonly service: ElementTemplatesService) {}

  @Get()
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST', 'RECEPTIONIST')
  async list(@CurrentUser() user: AuthenticatedUser, @Query() query: any) {
    if (!user.activeTenantId) {
      throw new BadRequestException('Organization context is required');
    }
    const validated = ElementTemplateListQuerySchema.parse(query);
    const data = await this.service.list(user.activeTenantId, validated);
    return { success: true, data, timestamp: new Date().toISOString() };
  }

  @Get(':id')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST', 'RECEPTIONIST')
  async get(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    if (!user.activeTenantId) {
      throw new BadRequestException('Organization context is required');
    }
    const data = await this.service.getById(user.activeTenantId, id);
    return { success: true, data, timestamp: new Date().toISOString() };
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST')
  async create(@CurrentUser() user: AuthenticatedUser, @Body() body: any) {
    if (!user.activeTenantId) {
      throw new BadRequestException('Organization context is required');
    }
    const validated = CreateElementTemplateSchema.parse(body);
    const data = await this.service.create(user.activeTenantId, validated, user.id);
    return { success: true, data, timestamp: new Date().toISOString() };
  }

  @Patch(':id')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST')
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: any
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('Organization context is required');
    }
    const validated = UpdateElementTemplateSchema.parse(body);
    const data = await this.service.update(
      user.activeTenantId,
      id,
      validated,
      user.id
    );
    return { success: true, data, timestamp: new Date().toISOString() };
  }

  @Post(':id/duplicate')
  @HttpCode(HttpStatus.CREATED)
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST')
  async duplicate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('Organization context is required');
    }
    const data = await this.service.duplicate(user.activeTenantId, id, user.id);
    return { success: true, data, timestamp: new Date().toISOString() };
  }

  @Delete(':id')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST')
  async archive(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('Organization context is required');
    }
    const data = await this.service.archive(user.activeTenantId, id, user.id);
    return { success: true, data, timestamp: new Date().toISOString() };
  }
}
