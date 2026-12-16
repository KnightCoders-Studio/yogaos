import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { prisma } from '@yogaos/database';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { RequireRoles } from '../../common/decorators/roles.decorator.js';
import { AuthenticatedUser, CurrentUser } from '../../common/decorators/current-user.decorator.js';

@Controller('studio-folders')
@UseGuards(AuthGuard, RolesGuard)
export class StudioFoldersController {
  @Get()
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'RECEPTIONIST')
  async list(@CurrentUser() user: AuthenticatedUser, @Query('kind') kind?: 'SEQUENCE' | 'ASANA') {
    if (!user.activeTenantId) throw new BadRequestException('Organization context is required');
    return (prisma as any).studioFolder.findMany({ where: { tenantId: user.activeTenantId, ...(kind ? { kind } : {}) }, orderBy: [{ parentId: 'asc' }, { name: 'asc' }] });
  }

  @Post()
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR')
  async create(@CurrentUser() user: AuthenticatedUser, @Body() body: { name?: string; kind?: 'SEQUENCE' | 'ASANA'; parentId?: string | null }) {
    if (!user.activeTenantId) throw new BadRequestException('Organization context is required');
    const name = body.name?.trim();
    if (!name || !body.kind) throw new BadRequestException('Folder name and kind are required');
    return (prisma as any).studioFolder.create({ data: { tenantId: user.activeTenantId, name, kind: body.kind, parentId: body.parentId ?? null } });
  }

  @Patch(':id')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR')
  async rename(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() body: { name?: string }) {
    if (!user.activeTenantId) throw new BadRequestException('Organization context is required');
    const name = body.name?.trim();
    if (!name) throw new BadRequestException('Folder name is required');
    return (prisma as any).studioFolder.updateMany({ where: { id, tenantId: user.activeTenantId }, data: { name } });
  }

  @Delete(':id')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR')
  async remove(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    if (!user.activeTenantId) throw new BadRequestException('Organization context is required');
    const folder = await (prisma as any).studioFolder.findFirst({ where: { id, tenantId: user.activeTenantId }, include: { children: true, sequences: { take: 1 }, practiceActivities: { take: 1 } } });
    if (!folder) throw new BadRequestException('Folder not found');
    if (folder.children.length || folder.sequences.length || folder.practiceActivities.length) throw new BadRequestException('Only empty folders can be deleted');
    return (prisma as any).studioFolder.delete({ where: { id } });
  }
}
