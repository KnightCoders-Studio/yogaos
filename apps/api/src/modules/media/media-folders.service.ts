import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { prisma } from '@yogaos/database';

export type FolderCategory = 'VISUALS' | 'VOICEOVERS' | 'SUPPORTING_AUDIO' | 'ELEMENTS';
const categories: FolderCategory[] = ['VISUALS', 'VOICEOVERS', 'SUPPORTING_AUDIO', 'ELEMENTS'];

@Injectable()
export class MediaFoldersService {
  private readonly db: any = prisma as any;
  private tenant(tenantId: string | null): string {
    if (!tenantId) throw new ForbiddenException('Select an organization');
    return tenantId;
  }
  private category(value: string): FolderCategory {
    if (!categories.includes(value as FolderCategory)) throw new BadRequestException('Invalid library category');
    return value as FolderCategory;
  }
  private async folder(tenantId: string, id: string) {
    const folder = await this.db.mediaFolder.findFirst({ where: { id, tenantId } });
    if (!folder) throw new NotFoundException('Folder not found');
    return folder;
  }
  async list(tenantId: string | null, category: string) {
    const tenant = this.tenant(tenantId), validatedCategory = this.category(category);
    return this.db.mediaFolder.findMany({ where: { tenantId: tenant, category: validatedCategory }, orderBy: { name: 'asc' } });
  }
  async create(tenantId: string | null, input: { category: string; name: string; parentId?: string | null }) {
    const tenant = this.tenant(tenantId), category = this.category(input.category);
    const name = this.name(input.name);
    if (input.parentId) {
      const parent = await this.folder(tenant, input.parentId);
      if (parent.category !== category) throw new BadRequestException('Parent belongs to another category');
    }
    await this.unique(tenant, category, input.parentId ?? null, name);
    return this.db.mediaFolder.create({ data: { tenantId: tenant, category, name, parentId: input.parentId ?? null } });
  }
  async update(tenantId: string | null, id: string, input: { name?: string; parentId?: string | null }) {
    const tenant = this.tenant(tenantId), current = await this.folder(tenant, id);
    const parentId = input.parentId === undefined ? current.parentId : input.parentId;
    const name = input.name === undefined ? current.name : this.name(input.name);
    if (parentId) {
      let ancestor: string | null = parentId;
      const seen = new Set<string>([id]);
      while (ancestor) {
        if (seen.has(ancestor)) throw new BadRequestException('Folder cannot contain itself');
        seen.add(ancestor);
        const parent = await this.folder(tenant, ancestor);
        if (parent.category !== current.category) throw new BadRequestException('Parent belongs to another category');
        ancestor = parent.parentId;
      }
    }
    await this.unique(tenant, current.category, parentId, name, id);
    return this.db.mediaFolder.update({ where: { id }, data: { name, parentId } });
  }
  async moveItem(tenantId: string | null, input: { kind: 'media' | 'element'; itemId: string; folderId: string | null; category: FolderCategory }) {
    const tenant = this.tenant(tenantId), category = this.category(input.category);
    if (input.kind !== 'media' && input.kind !== 'element') throw new BadRequestException('Invalid item kind');
    if (input.kind === 'element' && category !== 'ELEMENTS') throw new BadRequestException('Element folder required');
    if (input.kind === 'media' && category === 'ELEMENTS') throw new BadRequestException('Media folder required');
    if (input.folderId) {
      const folder = await this.folder(tenant, input.folderId);
      if (folder.category !== category) throw new BadRequestException('Folder category mismatch');
    }
    const model = input.kind === 'element' ? this.db.elementTemplate : this.db.mediaAsset;
    const item = await model.findFirst({ where: { id: input.itemId, tenantId: tenant, deletedAt: null } });
    if (!item) throw new NotFoundException('Library item not found');
    if (input.kind === 'media') {
      const valid = category === 'VISUALS' ? ['IMAGE', 'VIDEO'].includes(item.mediaType)
        : category === 'VOICEOVERS' ? item.mediaType === 'AUDIO'
        : item.mediaType === 'AUDIO';
      if (!valid) throw new BadRequestException('Media type does not belong in this folder');
    }
    return model.update({ where: { id: input.itemId }, data: { folderId: input.folderId } });
  }
  private name(value: string) {
    const name = value?.trim();
    if (!name || name.length > 120) throw new BadRequestException('Folder name must be 1–120 characters');
    return name;
  }
  private async unique(tenantId: string, category: FolderCategory, parentId: string | null, name: string, exclude?: string) {
    const siblings = await this.db.mediaFolder.findMany({ where: { tenantId, category, parentId }, select: { id: true, name: true } });
    if (siblings.some((folder: any) => folder.id !== exclude && folder.name.toLocaleLowerCase() === name.toLocaleLowerCase()))
      throw new BadRequestException('A folder with this name already exists here');
  }
}
