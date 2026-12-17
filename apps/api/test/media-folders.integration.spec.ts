import { describe, expect, it } from 'vitest';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { prisma } from '@yogaos/database';
import { MediaFoldersService } from '../src/modules/media/media-folders.service.js';

describe('Studio V3 media folders persistence', () => {
  it('creates, renames, navigates and isolates folders in the development database', async () => {
    const organization = await prisma.organization.findFirst({ select: { id: true } });
    if (!organization) return;
    const service = new MediaFoldersService();
    const marker = `qa-folder-${Date.now()}`;
    let rootId: string | undefined;
    let childId: string | undefined;
    try {
      const root = await service.create(organization.id, { category: 'VISUALS', name: marker });
      rootId = root.id;
      const child = await service.create(organization.id, { category: 'VISUALS', name: 'Nested', parentId: root.id });
      childId = child.id;
      await service.update(organization.id, root.id, { name: `${marker}-renamed` });
      const folders = await service.list(organization.id, 'VISUALS');
      expect(folders.some((folder: any) => folder.id === root.id && folder.name === `${marker}-renamed`)).toBe(true);
      expect(folders.some((folder: any) => folder.id === child.id && folder.parentId === root.id)).toBe(true);
      await expect(service.list('00000000-0000-4000-8000-000000000000', 'VISUALS')).resolves.toEqual([]);
      await expect(service.update('00000000-0000-4000-8000-000000000000', root.id, { name: 'Nope' })).rejects.toThrow(NotFoundException);
      await expect(service.list(null, 'VISUALS')).rejects.toThrow(ForbiddenException);
    } finally {
      if (childId) await prisma.mediaFolder.delete({ where: { id: childId } });
      if (rootId) await prisma.mediaFolder.delete({ where: { id: rootId } });
    }
  });
});
