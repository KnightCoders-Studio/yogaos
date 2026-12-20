import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { prisma } from '@yogaos/database';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { RequireRoles } from '../../common/decorators/roles.decorator.js';
import { AuthenticatedUser, CurrentUser } from '../../common/decorators/current-user.decorator.js';

const FOLDER_KINDS = ['SEQUENCE', 'ASANA'] as const;
type FolderKind = (typeof FOLDER_KINDS)[number];
const folderName = (value: unknown) => {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name) throw new BadRequestException('Folder name is required');
  if (name.length > 120) throw new BadRequestException('Folder name must be at most 120 characters');
  return name;
};
const folderKind = (value: unknown): FolderKind => {
  if (!FOLDER_KINDS.includes(value as FolderKind)) throw new BadRequestException('Folder kind must be SEQUENCE or ASANA');
  return value as FolderKind;
};

@Controller('studio-folders')
@UseGuards(AuthGuard, RolesGuard)
export class StudioFoldersController {
  @Get()
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'RECEPTIONIST')
  async list(@CurrentUser() user: AuthenticatedUser, @Query('kind') kind?: 'SEQUENCE' | 'ASANA') {
    if (!user.activeTenantId) throw new BadRequestException('Organization context is required');
    if (kind !== undefined) folderKind(kind);
    return (prisma as any).studioFolder.findMany({ where: { tenantId: user.activeTenantId, ...(kind ? { kind } : {}) }, orderBy: [{ parentId: 'asc' }, { name: 'asc' }] });
  }

  @Post()
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR')
  async create(@CurrentUser() user: AuthenticatedUser, @Body() body: { name?: string; kind?: 'SEQUENCE' | 'ASANA'; parentId?: string | null }) {
    if (!user.activeTenantId) throw new BadRequestException('Organization context is required');
    const name = folderName(body?.name);
    const kind = folderKind(body?.kind);
    const parentId = body?.parentId ? String(body.parentId) : null;
    if (parentId) {
      // A parent must belong to the same studio and hold the same kind of item.
      const parent = await (prisma as any).studioFolder.findFirst({ where: { id: parentId, tenantId: user.activeTenantId }, select: { kind: true } });
      if (!parent) throw new BadRequestException('Parent folder not found');
      if (parent.kind !== kind) throw new BadRequestException('Parent folder holds a different kind of item');
    }
    return (prisma as any).studioFolder.create({ data: { tenantId: user.activeTenantId, name, kind, parentId } });
  }

  @Patch(':id')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR')
  async rename(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() body: { name?: string }) {
    if (!user.activeTenantId) throw new BadRequestException('Organization context is required');
    const name = folderName(body?.name);
    const result = await (prisma as any).studioFolder.updateMany({ where: { id, tenantId: user.activeTenantId }, data: { name } });
    if (!result.count) throw new NotFoundException('Folder not found');
    return result;
  }

  @Delete(':id')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR')
  async remove(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    if (!user.activeTenantId) throw new BadRequestException('Organization context is required');
    const folder = await (prisma as any).studioFolder.findFirst({ where: { id, tenantId: user.activeTenantId }, include: { children: true, sequences: { take: 1 }, practiceActivities: { take: 1 } } });
    if (!folder) throw new NotFoundException('Folder not found');
    if (folder.children.length || folder.sequences.length || folder.practiceActivities.length) throw new BadRequestException('Only empty folders can be deleted');
    return (prisma as any).studioFolder.delete({ where: { id } });
  }
}
