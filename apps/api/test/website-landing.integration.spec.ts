import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@yogaos/database';
import { createDefaultStudioWebsiteConfig, createDefaultWebsiteLanding, landingItem, landingOrder, mergeLandingItems, StudioWebsiteConfigSchema, WEBSITE_LANDING_BLOCKS } from '@yogaos/contracts';
import { WebsiteService } from '../src/modules/website/website.service.js';

describe('website home page cards', () => {
  it('keeps the owner order, adds new studio records and drops deleted ones', () => {
    const items = [landingItem('a', { title: 'Guest teacher' }), landingItem('b', { refId: 't2', visible: false }), landingItem('c', { refId: 'gone' })];
    const merged = mergeLandingItems(items, [{ id: 't1' }, { id: 't2' }]);
    expect(merged.map(({ item, record }) => [item.id, record?.id ?? null, item.visible])).toEqual([['a', null, true], ['b', 't2', false], ['ref-t1', 't1', true]]);
  });
  it('lists every block once, also when a saved order is incomplete', () => {
    const landing = { ...createDefaultWebsiteLanding('Lotus'), order: ['faq', 'about', 'faq'] as any };
    expect(landingOrder(landing).slice(0, 2)).toEqual(['faq', 'about']);
    expect([...landingOrder(landing)].sort()).toEqual([...WEBSITE_LANDING_BLOCKS].sort());
  });
  it('rejects script links in photos', () => {
    const config = createDefaultStudioWebsiteConfig('Lotus', 'lotus');
    expect(StudioWebsiteConfigSchema.safeParse(config).success).toBe(true);
    config.landing!.gallery.items[0]!.imageUrl = 'javascript:alert(1)';
    expect(StudioWebsiteConfigSchema.safeParse(config).success).toBe(false);
  });
});

describe('publishing the home page', () => {
  const svc = new WebsiteService({ log: async () => undefined } as any), stamp = `${Date.now()}`, slug = `web-${stamp}`;
  let tenantId = '';
  beforeAll(async () => {
    tenantId = (await prisma.organization.create({ data: { name: 'Web Studio', slug } })).id;
    const categoryId = (await prisma.instituteCourseCategory.create({ data: { tenantId, name: 'Training' } })).id;
    const base = { tenantId, categoryId, kind: 'YTTC', hours: 200, durationDays: 30, capacity: 10, syllabus: 'S', feeMinor: 900000, requiredAttendance: 75, passPercent: 60 };
    await prisma.instituteCourse.create({ data: { ...base, name: 'Open course', status: 'OPEN' } });
    await prisma.instituteCourse.create({ data: { ...base, name: 'Draft course', status: 'DRAFT' } });
  });
  afterAll(async () => {
    for (const m of ['studioWebsite', 'instituteCourse', 'instituteCourseCategory'] as const) await (prisma as any)[m].deleteMany({ where: { tenantId } });
    await prisma.organization.deleteMany({ where: { id: tenantId } });
  });

  it('starts from the current public page and hides courses until something is published', async () => {
    expect((await svc.getOwnerState(tenantId)).draftConfig.landing?.services.title).toBe('Our services');
    expect(await svc.getPublicShowcase(slug)).not.toHaveProperty('courses');
    expect((await svc.getOwnerPreview(tenantId)).courses.map((c) => c.name)).toEqual(['Open course']);
  });

  it('shows visitors a change only after publishing', async () => {
    const { draftConfig } = await svc.getOwnerState(tenantId);
    const landing = draftConfig.landing!;
    landing.theme = 'blue';
    landing.hidden = ['steps'];
    landing.teachers.items = [landingItem('guest', { title: 'Asha', subtitle: 'Guest teacher', imageUrl: 'https://example.test/a.jpg' })];
    await svc.saveDraft(tenantId, null as any, draftConfig);
    await expect(svc.getPublicWebsite(slug)).rejects.toThrow(/No published website/);
    await svc.publish(tenantId, null as any);
    const live = await svc.getPublicWebsite(slug);
    expect(live.config.landing).toMatchObject({ theme: 'blue', hidden: ['steps'], teachers: { items: [{ title: 'Asha' }] } });
    expect(live.courses.map((c) => c.name)).toEqual(['Open course']);
    landing.theme = 'rose';
    await svc.saveDraft(tenantId, null as any, draftConfig);
    expect((await svc.getPublicWebsite(slug)).config.landing?.theme).toBe('blue');
  });

  it('gives websites saved before the home page editor the default home page', async () => {
    const { landing: _landing, ...old } = createDefaultStudioWebsiteConfig('Old Studio', slug);
    await prisma.studioWebsite.update({ where: { tenantId }, data: { draftConfig: old as any, publishedConfig: old as any } });
    expect((await svc.getPublicWebsite(slug)).config.landing?.about.title).toBe('Welcome to Old Studio');
    expect((await svc.getOwnerState(tenantId)).draftConfig.landing?.theme).toBe('green');
  });
});
