import { Body, Controller, Get, Patch, Post, Param, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { RequireRoles } from '../../common/decorators/roles.decorator.js';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
import { MediaFoldersService } from './media-folders.service.js';

const category = z.enum(['VISUALS', 'VOICEOVERS', 'SUPPORTING_AUDIO', 'ELEMENTS']);
const input = z.object({ category, name: z.string().trim().min(1).max(120), parentId: z.string().uuid().nullable().optional() });
@Controller('media/library/folders')
@UseGuards(AuthGuard, RolesGuard)
export class MediaFoldersController {
  constructor(private readonly folders: MediaFoldersService) {}
  @Get()
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST', 'RECEPTIONIST')
  list(@CurrentUser() user: AuthenticatedUser, @Query('category') categoryValue: string) {
    return this.folders.list(user.activeTenantId ?? null, category.parse(categoryValue));
  }
  @Post()
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST')
  create(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    return this.folders.create(user.activeTenantId ?? null, input.parse(body));
  }
  @Patch('items/move')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST')
  move(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    return this.folders.moveItem(user.activeTenantId ?? null, z.object({ kind: z.enum(['media', 'element']), itemId: z.string().uuid(), folderId: z.string().uuid().nullable(), category }).parse(body));
  }
  @Patch(':id')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST')
  update(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() body: unknown) {
    return this.folders.update(user.activeTenantId ?? null, id, input.pick({ name: true, parentId: true }).partial().parse(body));
  }
}
