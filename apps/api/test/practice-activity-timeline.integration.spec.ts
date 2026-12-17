import { describe, expect, it } from 'vitest';
import { prisma } from '@yogaos/database';
import { PracticeActivitiesService } from '../src/modules/practice-activities/practice-activities.service.js';
import { TimelineDocumentV2Schema } from '@yogaos/timeline-engine';

describe('Practice activity timeline save and reload', () => {
  it('round-trips canvas, tracks and spoken cue asset references through Prisma JSON', async () => {
    const organization = await prisma.organization.findFirst({ select: { id: true } });
    if (!organization) return;
    const member = await prisma.organizationMember.findFirst({ where: { tenantId: organization.id }, select: { userId: true } });
    if (!member) return;
    const timerId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const voiceId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const visualId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const supportingId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    const timeline = TimelineDocumentV2Schema.parse({
      schemaVersion: 2,
      canvas: { width: 1080, height: 1920 },
      groups: [],
      items: [
        { id: visualId, type: 'VISUAL', track: 'visuals', startMs: 0, durationMs: 5000, config: { title: 'Visual', mediaAssetId: supportingId, mediaType: 'IMAGE' } },
        { id: voiceId, type: 'VOICEOVER', track: 'voiceover', startMs: 0, durationMs: 5000, config: { title: 'Voice', mediaAssetId: supportingId, assignedDurationMs: 5000, text: 'Breathe' } },
        { id: timerId, type: 'TIMER', track: 'elements', startMs: 0, durationMs: 5000, config: { title: 'Timer', durationMs: 5000, spokenCuesEnabled: true, spokenLanguage: 'en-us', spokenVoiceId: 'af_bella', spokenAssets: [{ text: '5', mediaAssetId: supportingId, durationMs: 500 }] } },
        { id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', type: 'REPETITION_LOOP', track: 'elements', startMs: 5000, durationMs: 30000, config: { title: 'Breath', phaseAText: 'Inhale', phaseADurationMs: 4000, phaseBText: 'Exhale', phaseBDurationMs: 6000, repetitions: 3, spokenCuesEnabled: true, spokenLanguage: 'en-us', spokenVoiceId: 'af_bella', spokenAssets: [{ text: 'Inhale', mediaAssetId: supportingId, durationMs: 500 }] } },
        { id: 'ffffffff-ffff-4fff-8fff-ffffffffffff', type: 'SUPPORTING_AUDIO', track: 'supporting_audio', startMs: 0, durationMs: 35000, config: { title: 'Music', mediaAssetId: supportingId, assignedDurationMs: 35000, loop: true } },
      ],
      totalDurationMs: 35000,
    });
    const service = new PracticeActivitiesService();
    const created = await service.create(organization.id, member.userId, { title: `QA timeline ${Date.now()}`, category: 'CUSTOM', tags: ['qa'], asanaId: null, timeline });
    try {
      const loaded = await service.get(organization.id, created.id);
      const restored = TimelineDocumentV2Schema.parse(loaded.timeline);
      expect(restored.canvas).toEqual({ width: 1080, height: 1920 });
      expect(restored.items.map((item) => item.track)).toEqual(['visuals', 'voiceover', 'elements', 'elements', 'supporting_audio']);
      expect(restored.items.find((item) => item.type === 'TIMER')?.config.spokenAssets[0].mediaAssetId).toBe(supportingId);
      expect(restored.items.find((item) => item.type === 'REPETITION_LOOP')?.durationMs).toBe(30000);
    } finally {
      await (prisma as any).practiceActivity.delete({ where: { id: created.id } });
    }
  });
});
