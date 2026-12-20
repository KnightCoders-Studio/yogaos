import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as crypto from 'node:crypto';
import {
  prisma,
  UserRole,
  MemberStatus,
  MediaType,
  MediaStatus,
} from '@yogaos/database';
import { MediaService } from '../src/modules/media/media.service.js';
import { AuditService } from '../src/common/services/audit.service.js';
import { NotFoundException, BadRequestException } from '@nestjs/common';

describe('P14 Real Database Integration Tests (Media Management)', () => {
  let auditService: AuditService;
  let mediaService: MediaService;

  // Cleanup tracking
  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdMediaIds: string[] = [];

  let tenantA: string;
  let tenantB: string;
  let userA: string;
  let userB: string;

  let mediaAssetA1: any;
  let mediaAssetA2: any;
  let mediaAssetB1: any;

  beforeAll(async () => {
    auditService = new AuditService();
    mediaService = new MediaService(auditService);

    // Setup Tenant A
    const orgA = await prisma.organization.create({
      data: {
        name: `P14 Shanti Yoga Studio ${crypto.randomUUID().slice(0, 6)}`,
        slug: `p14-shanti-${crypto.randomUUID().slice(0, 8)}`,
      },
    });
    tenantA = orgA.id;
    createdOrgIds.push(tenantA);

    const uA = await prisma.user.create({
      data: {
        email: `shanti-owner-${crypto.randomUUID().slice(0, 8)}@test.yogaos`,
        fullName: 'Shanti Lead Teacher',
      },
    });
    userA = uA.id;
    createdUserIds.push(userA);

    await prisma.organizationMember.create({
      data: {
        tenantId: tenantA,
        userId: userA,
        role: UserRole.OWNER,
        status: MemberStatus.ACTIVE,
      },
    });

    // Setup Tenant B
    const orgB = await prisma.organization.create({
      data: {
        name: `P14 Anand Yoga Studio ${crypto.randomUUID().slice(0, 6)}`,
        slug: `p14-anand-${crypto.randomUUID().slice(0, 8)}`,
      },
    });
    tenantB = orgB.id;
    createdOrgIds.push(tenantB);

    const uB = await prisma.user.create({
      data: {
        email: `anand-owner-${crypto.randomUUID().slice(0, 8)}@test.yogaos`,
        fullName: 'Anand Lead Teacher',
      },
    });
    userB = uB.id;
    createdUserIds.push(userB);

    await prisma.organizationMember.create({
      data: {
        tenantId: tenantB,
        userId: userB,
        role: UserRole.OWNER,
        status: MemberStatus.ACTIVE,
      },
    });
  });

  afterAll(async () => {
    // Clean up created Media
    if (createdMediaIds.length > 0) {
      await prisma.mediaAsset.deleteMany({ where: { id: { in: createdMediaIds } } });
    }

    // Clean up Organizations and Users
    for (const orgId of createdOrgIds) {
      await prisma.organizationMember.deleteMany({ where: { tenantId: orgId } });
      await prisma.organization.delete({ where: { id: orgId } }).catch(() => {});
    }

    for (const userId of createdUserIds) {
      await prisma.user.delete({ where: { id: userId } }).catch(() => {});
    }
  });

  describe('3. Media Asset Management & Validation', () => {
    it('creates and records media assets for Tenant A with metadata tracking', async () => {
      mediaAssetA1 = await mediaService.createMedia(
        tenantA,
        {
          title: 'Shanti Downward Dog Demonstration',
          description: 'High-definition posture alignment photo',
          mediaType: 'IMAGE',
          fileName: 'shanti-adho-mukha.jpg',
          fileSize: 1024 * 750,
          mimeType: 'image/jpeg',
          storageKey: `studios/${tenantA}/images/shanti-adho-mukha.jpg`,
          url: 'https://storage.yogaos.app/shanti/adho-mukha.jpg',
        },
        userA
      );

      expect(mediaAssetA1.id).toBeDefined();
      expect(mediaAssetA1.tenantId).toBe(tenantA);
      expect(mediaAssetA1.mediaStatus).toBe(MediaStatus.READY);
      createdMediaIds.push(mediaAssetA1.id);

      mediaAssetA2 = await mediaService.createMedia(
        tenantA,
        {
          title: 'Shanti Pranayama Breath Guidance',
          description: 'Audio guidance recording for ujjayi breathing',
          mediaType: 'AUDIO',
          fileName: 'shanti-ujjayi.mp3',
          fileSize: 1024 * 1024 * 12,
          mimeType: 'audio/mpeg',
          storageKey: `studios/${tenantA}/audio/shanti-ujjayi.mp3`,
          url: 'https://storage.yogaos.app/shanti/ujjayi.mp3',
          durationSeconds: 600,
        },
        userA
      );

      expect(mediaAssetA2.id).toBeDefined();
      expect(mediaAssetA2.durationSeconds).toBe(600);
      createdMediaIds.push(mediaAssetA2.id);
    });

    it('creates media asset for Tenant B', async () => {
      mediaAssetB1 = await mediaService.createMedia(
        tenantB,
        {
          title: 'Anand Studio Vinyasa Video',
          description: 'Teacher demonstration video',
          mediaType: 'VIDEO',
          fileName: 'anand-vinyasa.mp4',
          fileSize: 1024 * 1024 * 40,
          mimeType: 'video/mp4',
          storageKey: `studios/${tenantB}/video/anand-vinyasa.mp4`,
          url: 'https://storage.yogaos.app/anand/vinyasa.mp4',
          durationSeconds: 1200,
        },
        userB
      );

      expect(mediaAssetB1.id).toBeDefined();
      expect(mediaAssetB1.tenantId).toBe(tenantB);
      createdMediaIds.push(mediaAssetB1.id);
    });

    it('replaces media file without breaking database references', async () => {
      const replaced = await mediaService.replaceMedia(
        tenantA,
        mediaAssetA1.id,
        {
          fileName: 'shanti-adho-mukha-v2.jpg',
          fileSize: 1024 * 850,
          mimeType: 'image/jpeg',
          storageKey: `studios/${tenantA}/images/shanti-adho-mukha-v2.jpg`,
          url: 'https://storage.yogaos.app/shanti/adho-mukha-v2.jpg',
        },
        userA
      );

      expect(replaced.id).toBe(mediaAssetA1.id);
      expect(replaced.fileName).toBe('shanti-adho-mukha-v2.jpg');
      expect(replaced.fileSize).toBe(1024 * 850);
    });

    it('enforces tenant isolation: Tenant B cannot replace or archive Tenant A media', async () => {
      // Tenant B attempting to replace Tenant A's media
      await expect(
        mediaService.replaceMedia(
          tenantB,
          mediaAssetA1.id,
          {
            fileName: 'malicious.jpg',
            fileSize: 1024,
            mimeType: 'image/jpeg',
            storageKey: 'key',
            url: 'url',
          },
          userB
        )
      ).rejects.toThrow(NotFoundException);

      // Tenant B attempting to archive Tenant A's media
      await expect(
        mediaService.archiveMedia(tenantB, mediaAssetA1.id, userB)
      ).rejects.toThrow(NotFoundException);
    });
  });
});
