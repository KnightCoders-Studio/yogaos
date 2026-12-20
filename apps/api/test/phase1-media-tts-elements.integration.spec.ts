import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import {
  AsanaCategory,
  MediaType,
  MemberStatus,
  UserRole,
  prisma,
} from '@yogaos/database';
import { AuditService } from '../src/common/services/audit.service.js';
import { MediaService } from '../src/modules/media/media.service.js';
import { KokoroTtsProvider } from '../src/modules/media/tts/kokoro-tts.provider.js';
import { TtsService } from '../src/modules/media/tts/tts.service.js';
import { ElementTemplatesService } from '../src/modules/element-templates/element-templates.service.js';
import { SequencesService } from '../src/modules/sequences/sequences.service.js';

describe('Phase 1 Integration Tests (Media Protection, Kokoro TTS & Element Templates)', () => {
  const audit = new AuditService();
  const mediaService = new MediaService(audit);
  const ttsProvider = new KokoroTtsProvider();
  const ttsService = new TtsService(ttsProvider, mediaService);
  const templatesService = new ElementTemplatesService(audit);
  const sequencesService = new SequencesService(audit);

  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdFiles: string[] = [];

  let tenantA: string;
  let tenantB: string;
  let userA: string;
  let userB: string;
  let shortAudioA: any;
  let longAudioA: any;
  let audioB: any;
  let asanaA: any;

  beforeAll(async () => {
    const orgA = await prisma.organization.create({
      data: {
        name: `Phase1 Studio A ${crypto.randomUUID().slice(0, 6)}`,
        slug: `p1-a-${crypto.randomUUID().slice(0, 8)}`,
      },
    });
    tenantA = orgA.id;
    createdOrgIds.push(tenantA);

    const orgB = await prisma.organization.create({
      data: {
        name: `Phase1 Studio B ${crypto.randomUUID().slice(0, 6)}`,
        slug: `p1-b-${crypto.randomUUID().slice(0, 8)}`,
      },
    });
    tenantB = orgB.id;
    createdOrgIds.push(tenantB);

    const uA = await prisma.user.create({
      data: {
        email: `p1-owner-a-${crypto.randomUUID().slice(0, 8)}@test.yogaos`,
        fullName: 'Phase 1 Owner A',
      },
    });
    userA = uA.id;
    createdUserIds.push(userA);

    const uB = await prisma.user.create({
      data: {
        email: `p1-owner-b-${crypto.randomUUID().slice(0, 8)}@test.yogaos`,
        fullName: 'Phase 1 Owner B',
      },
    });
    userB = uB.id;
    createdUserIds.push(userB);

    await prisma.organizationMember.createMany({
      data: [
        { tenantId: tenantA, userId: userA, role: UserRole.OWNER, status: MemberStatus.ACTIVE },
        { tenantId: tenantB, userId: userB, role: UserRole.OWNER, status: MemberStatus.ACTIVE },
      ],
    });

    shortAudioA = await mediaService.createMedia(
      tenantA,
      {
        title: 'Short Cue 2s',
        mediaType: MediaType.AUDIO,
        fileName: 'up.mp3',
        fileSize: 12000,
        mimeType: 'audio/mpeg',
        storageKey: 'studios/a/up.mp3',
        url: 'http://localhost:4000/v1/media/files/up.mp3',
        sha256Hash: 'a'.repeat(64),
        durationSeconds: 2,
        metadata: { durationMs: 2000 },
      },
      userA
    );

    longAudioA = await mediaService.createMedia(
      tenantA,
      {
        title: 'Long Cue 6s',
        mediaType: MediaType.AUDIO,
        fileName: 'long.mp3',
        fileSize: 36000,
        mimeType: 'audio/mpeg',
        storageKey: 'studios/a/long.mp3',
        url: 'http://localhost:4000/v1/media/files/long.mp3',
        sha256Hash: 'b'.repeat(64),
        durationSeconds: 6,
        metadata: { durationMs: 6000 },
      },
      userA
    );

    audioB = await mediaService.createMedia(
      tenantB,
      {
        title: 'Tenant B Audio',
        mediaType: MediaType.AUDIO,
        fileName: 'b.mp3',
        fileSize: 10000,
        mimeType: 'audio/mpeg',
        storageKey: 'studios/b/b.mp3',
        url: 'http://localhost:4000/v1/media/files/b.mp3',
        sha256Hash: 'c'.repeat(64),
        durationSeconds: 3,
        metadata: { durationMs: 3000 },
      },
      userB
    );

    asanaA = await prisma.asana.create({
      data: {
        tenantId: tenantA,
        sanskritName: 'Tadasana',
        englishName: 'Mountain Pose',
        category: AsanaCategory.STANDING,
        createdByUserId: userA,
      },
    });
  });

  afterAll(async () => {
    ttsProvider.onModuleDestroy();
    for (const filePath of createdFiles) {
      fs.rmSync(filePath, { force: true });
    }
    if (createdOrgIds.length > 0) {
      await prisma.organization.deleteMany({ where: { id: { in: createdOrgIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
  });

  it('creates timer, repetition loop (120s), voiceover, and supporting audio templates with CRUD', async () => {
    const timer = await templatesService.create(
      tenantA,
      {
        title: '30s Hold Timer',
        elementType: 'TIMER',
        config: {
          title: '30s Hold Timer',
          durationMs: 30000,
          mode: 'COUNTDOWN',
          displayText: 'Hold Steady',
          participantScreenVisible: true,
        },
        tags: ['hold'],
      },
      userA
    );
    expect(timer.defaultDurationMs).toBe(30000);

    const loop = await templatesService.create(
      tenantA,
      {
        title: 'UP/DOWN 15 Reps',
        elementType: 'REPETITION_LOOP',
        config: {
          title: 'UP/DOWN 15 Reps',
          phaseAText: 'UP',
          phaseADurationMs: 4000,
          phaseBText: 'DOWN',
          phaseBDurationMs: 4000,
          repetitions: 15,
          visualCueVisible: true,
          spokenCuesEnabled: true,
          phaseAAudioMediaId: shortAudioA.id,
          phaseBAudioMediaId: shortAudioA.id,
        },
      },
      userA
    );
    expect(loop.defaultDurationMs).toBe(120000);

    // Reject phase audio exceeding phase duration (6s audio > 4s phase)
    await expect(
      templatesService.create(
        tenantA,
        {
          title: 'Too Long Cue Loop',
          elementType: 'REPETITION_LOOP',
          config: {
            title: 'Too Long Cue Loop',
            phaseAText: 'UP',
            phaseADurationMs: 4000,
            phaseBText: 'DOWN',
            phaseBDurationMs: 4000,
            repetitions: 10,
            visualCueVisible: true,
            spokenCuesEnabled: true,
            phaseAAudioMediaId: longAudioA.id,
          },
        },
        userA
      )
    ).rejects.toThrow(BadRequestException);

    // Duplicate & update & archive
    const dup = await templatesService.duplicate(tenantA, loop.id, userA);
    expect(dup.title).toBe('UP/DOWN 15 Reps (Copy)');
    expect(dup.defaultDurationMs).toBe(120000);

    const updated = await templatesService.update(
      tenantA,
      dup.id,
      {
        title: 'INHALE/EXHALE 10 Reps',
        config: {
          title: 'INHALE/EXHALE 10 Reps',
          phaseAText: 'INHALE',
          phaseADurationMs: 5000,
          phaseBText: 'EXHALE',
          phaseBDurationMs: 5000,
          repetitions: 10,
          visualCueVisible: true,
          spokenCuesEnabled: false,
        },
      },
      userA
    );
    expect(updated.defaultDurationMs).toBe(100000);
    // Original template remains unchanged
    const orig = await templatesService.getById(tenantA, loop.id);
    expect(orig.defaultDurationMs).toBe(120000);

    await templatesService.archive(tenantA, dup.id, userA);
    const activeList = await templatesService.list(tenantA, { includeArchived: false });
    expect(activeList.items.some((t) => t.id === dup.id)).toBe(false);

    // Cross-tenant isolation
    await expect(templatesService.getById(tenantB, loop.id)).rejects.toThrow(NotFoundException);
    await expect(
      templatesService.create(
        tenantA,
        {
          title: 'Cross Tenant Audio',
          elementType: 'SUPPORTING_AUDIO',
          config: {
            title: 'Cross Tenant Audio',
            mediaAssetId: audioB.id,
            assignedDurationMs: 60000,
            loop: true,
            volume: 0.35,
            duckDuringVoiceover: true,
          },
        },
        userA
      )
    ).rejects.toThrow(ForbiddenException);
  });

  it('protects media assets referenced by published sequences from replacement and archival', async () => {
    const seq = await sequencesService.createSequence(
      tenantA,
      {
        title: 'Published Guard Sequence',
        steps: [
          {
            stepOrder: 1,
            asanaId: asanaA.id,
            durationSeconds: 30,
            voiceAudioMediaId: shortAudioA.id,
          },
        ],
      },
      userA
    );
    await sequencesService.publishSequence(tenantA, seq.id, {}, userA);

    await expect(
      mediaService.replaceMedia(
        tenantA,
        shortAudioA.id,
        {
          fileName: 'new.mp3',
          fileSize: 14000,
          mimeType: 'audio/mpeg',
          storageKey: 'studios/a/new.mp3',
          url: 'http://localhost:4000/v1/media/files/new.mp3',
        },
        userA
      )
    ).rejects.toThrow(ConflictException);

    await expect(mediaService.archiveMedia(tenantA, shortAudioA.id, userA)).rejects.toThrow(
      ConflictException
    );
  });

  // Needs the Kokoro model weights (not in git); skipped on machines without them.
  const ttsModelDir = process.env.TTS_MODEL_DIR || path.resolve(process.cwd(), 'tts-models');
  const ttsModelsPresent = ['kokoro-v1.0.int8.onnx', 'voices-v1.0.bin'].every((f) => fs.existsSync(path.join(ttsModelDir, f)));
  it.skipIf(!ttsModelsPresent)(
    'generates real Kokoro TTS audio, caches per tenant, and preserves immutability on regeneration',
    { timeout: 60000 },
    async () => {
      const voices = ttsService.listVoices();
      expect(voices.some((v) => v.language === 'en-us')).toBe(true);
      expect(voices.some((v) => v.language === 'hi')).toBe(true);
      expect(voices.some((v) => v.language === 'hinglish')).toBe(true);

      const p1 = await ttsService.generatePreview(tenantA, {
        text: 'Inhale deeply and lift your arms.',
        language: 'en-us',
        voiceId: 'af_bella',
        speed: 0.95,
      });
      expect(p1.cached).toBe(false);
      expect(p1.durationMs).toBeGreaterThan(500);
      expect(p1.audioDataUrl.startsWith('data:audio/')).toBe(true);

      const p2 = await ttsService.generatePreview(tenantA, {
        text: 'Inhale deeply and lift your arms.',
        language: 'en-us',
        voiceId: 'af_bella',
        speed: 0.95,
      });
      expect(p2.cached).toBe(true);
      expect(p2.textHash).toBe(p1.textHash);

      // Tenant B must not reuse Tenant A's preview cache
      const pB = await ttsService.generatePreview(tenantB, {
        text: 'Inhale deeply and lift your arms.',
        language: 'en-us',
        voiceId: 'af_bella',
        speed: 0.95,
      });
      expect(pB.cached).toBe(false);

      const saved1 = await ttsService.saveGeneratedAudio(
        tenantA,
        {
          title: 'Inhale Lift Cue',
          text: 'Inhale deeply and lift your arms.',
          language: 'en-us',
          voiceId: 'af_bella',
          speed: 0.95,
        },
        userA,
        { protocol: 'http', host: 'localhost:4000' }
      );
      expect(saved1.reusedExisting).toBe(false);
      expect(saved1.asset.sourceKind).toBe('TTS_GENERATED');
      expect(saved1.asset.sha256Hash).toHaveLength(64);
      const file1 = path.join(
        path.resolve(process.cwd(), 'uploads'),
        path.basename(decodeURIComponent(saved1.asset.url))
      );
      expect(fs.existsSync(file1)).toBe(true);
      createdFiles.push(file1);

      // Regenerating creates a brand-new asset rather than mutating saved1
      const saved2 = await ttsService.saveGeneratedAudio(
        tenantA,
        {
          title: 'Inhale Lift Cue v2',
          text: 'Inhale deeply and lift your arms.',
          language: 'en-us',
          voiceId: 'af_bella',
          speed: 0.95,
          regenerate: true,
        },
        userA,
        { protocol: 'http', host: 'localhost:4000' }
      );
      expect(saved2.reusedExisting).toBe(false);
      expect(saved2.asset.id).not.toBe(saved1.asset.id);
      const file2 = path.join(
        path.resolve(process.cwd(), 'uploads'),
        path.basename(decodeURIComponent(saved2.asset.url))
      );
      expect(fs.existsSync(file2)).toBe(true);
      createdFiles.push(file2);
    }
  );
});
