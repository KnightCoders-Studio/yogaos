import { Readable } from 'node:stream';
import { basename, resolve } from 'node:path';
import { existsSync, rmSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '@yogaos/database';
import { CreateMediaAssetSchema, MediaListQuerySchema } from '@yogaos/contracts';
import { CryptoService } from '../src/common/services/crypto.service.js';
import { CourseSyllabusService } from '../src/modules/institute/course-syllabus.service.js';
import { MediaService } from '../src/modules/media/media.service.js';
import { MediaController } from '../src/modules/media/media.controller.js';
import { MediaFilesController } from '../src/modules/media/media-files.controller.js';

describe('media purpose and private PDFs', () => {
  const stamp = Date.now(), media = new MediaService({ log: vi.fn() } as any), controller = new MediaController(media), files: string[] = [];
  let tenantId = '', other = '', userId = '';
  const base = { fileName: 'a.png', fileSize: 10, mimeType: 'image/png', url: 'https://example.test/a.png', storageKey: 'qa/a' };
  const add = (title: string, over = {}) => media.createMedia(tenantId, CreateMediaAssetSchema.parse({ ...base, title, mediaType: 'IMAGE', ...over }), userId);
  const titles = async (query: object) => (await media.listMedia(tenantId, MediaListQuerySchema.parse({ includeShared: false, ...query }))).items.map((m) => m.title).sort();
  const upload = async (filename: string, content: string, mediaType = 'DOCUMENT', mimetype = 'application/pdf') => {
    const part = { file: Readable.from([Buffer.from(content)]), filename, mimetype, fields: { mediaType: { value: mediaType } } };
    const { data } = await controller.uploadMultipart({ activeTenantId: tenantId } as any, { isMultipart: () => true, file: async () => part, protocol: 'http', headers: { host: 'localhost:4000' } } as any);
    files.push(resolve('uploads', basename(data.storageKey)));
    return data;
  };

  beforeAll(async () => {
    tenantId = (await prisma.organization.create({ data: { name: 'MP', slug: `mp-${stamp}` } })).id;
    other = (await prisma.organization.create({ data: { name: 'MP2', slug: `mp2-${stamp}` } })).id;
    userId = (await prisma.user.create({ data: { email: `mp.${stamp}@example.test`, fullName: 'MP' } })).id;
  });
  afterAll(async () => {
    for (const f of files) rmSync(f, { force: true });
    for (const m of ['studentPortalSession', 'instituteEnrollment', 'instituteCourse', 'instituteCourseCategory', 'student', 'branch'] as const) await (prisma as any)[m].deleteMany({ where: { tenantId } });
    await prisma.organization.deleteMany({ where: { id: { in: [tenantId, other] } } });
    await prisma.user.deleteMany({ where: { id: userId } });
  });

  it('keeps product and website photos out of the teaching list, and a file can be moved', async () => {
    const mat = await add('Mat', { purpose: 'PRODUCT' });
    await add('Banner', { purpose: 'WEBSITE' }); await add('Anatomy chart');
    expect(await titles({ purpose: 'TEACHING', libraryCategory: 'VISUALS' })).toEqual(['Anatomy chart']);
    expect(await titles({ purpose: 'PRODUCT' })).toEqual(['Mat']);
    expect(await titles({ purpose: 'PRODUCT', search: 'zzz' })).toEqual([]);
    expect(await titles({})).toEqual(['Anatomy chart', 'Banner', 'Mat']);
    await media.updateMedia(tenantId, mat.id, { title: 'Mat 2' }, userId);
    expect(await titles({ purpose: 'PRODUCT' })).toEqual(['Mat 2']);
    await media.updateMedia(tenantId, mat.id, { purpose: 'TEACHING' }, userId);
    expect(await titles({ purpose: 'TEACHING' })).toEqual(['Anatomy chart', 'Mat 2']);
  });

  it('stores a PDF without a public link and gives it only to its own studio', async () => {
    const up = await upload('notes.jpg', '%PDF-1.4 test');
    expect(up.storageKey).toMatch(/\.pdf$/);
    const doc = await add('Notes', { ...up, mediaType: 'DOCUMENT' });
    await expect(new MediaFilesController().serveFile(basename(up.storageKey), undefined, { headers: {} } as any, {} as any)).rejects.toThrow(/not found/);
    expect((await media.documentFile(tenantId, doc.id)).size).toBe(13);
    await expect(media.documentFile(other, doc.id)).rejects.toThrow(/not found/);
    await expect(media.documentFile(tenantId, (await add('Photo')).id)).rejects.toThrow(/not found/);
  });

  it('opens a lesson PDF for the enrolled trainee only', async () => {
    const crypto = new CryptoService(), svc = new CourseSyllabusService(crypto);
    const branchId = (await prisma.branch.create({ data: { tenantId, name: 'B', slug: `mp-b-${stamp}`, streetAddress: '1', city: 'Pune', state: 'MH', stateCode: '27', postalCode: '411001', phone: '9800000005', email: `mpb.${stamp}@example.test` } })).id;
    const categoryId = (await prisma.instituteCourseCategory.create({ data: { tenantId, name: 'T' } })).id;
    const course = async (name: string) => (await prisma.instituteCourse.create({ data: { tenantId, categoryId, kind: 'YTTC', status: 'OPEN', name, hours: 200, durationDays: 30, capacity: 10, syllabus: 'S', feeMinor: 0, requiredAttendance: 75, passPercent: 60 } })).id;
    const courseId = await course('Y'), otherCourse = await course('Z');
    const doc = await add('Handout', { ...(await upload('handout.pdf', '%PDF-1.4 handout')), mediaType: 'DOCUMENT' });
    const lesson = await prisma.courseLesson.create({ data: { tenantId, courseId, dayNumber: 1, title: 'Bones', kind: 'THEORY', minutes: 60, mediaAssetId: doc.id } });
    const trainee = async (fullName: string, digits: string) => {
      const student = await prisma.student.create({ data: { tenantId, homeBranchId: branchId, fullName, mobilePhone: `+91${digits}${String(stamp).slice(-8)}`, status: 'ACTIVE', emergencyContactName: 'P', emergencyContactRelation: 'P', emergencyContactPhone: '+919900000003' } });
      const token = 'st_' + crypto.generateRandomToken(32);
      await prisma.studentPortalSession.create({ data: { tenantId, studentId: student.id, academyJourney: 'training', tokenHash: crypto.hashToken(token), expiresAt: new Date(Date.now() + 3600000) } });
      return { id: student.id, auth: `Bearer ${token}` };
    };
    const mine = await trainee('Mine', '93'), stranger = await trainee('Stranger', '94');
    for (const [c, s] of [[courseId, mine], [otherCourse, stranger]] as const) await prisma.instituteEnrollment.create({ data: { tenantId, courseId: c, studentId: s.id, status: 'ACTIVE', trainingMinutes: 0, attendancePercent: 0 } });
    expect((await svc.traineePlans(mine.auth))[0]!.lessons[0]!.media).toEqual({ title: 'Handout', type: 'DOCUMENT', url: null });
    expect((await svc.lessonFile(mine.auth, lesson.id)).size).toBe(16);
    await expect(svc.lessonFile(stranger.auth, lesson.id)).rejects.toThrow(/not found/);
  });

  it('refuses a file that only claims to be a PDF', async () => {
    await expect(upload('x.pdf', '<html>hello</html>')).rejects.toThrow(/not a PDF/);
    await expect(upload('x.docx', 'PK', 'DOCUMENT', 'application/msword')).rejects.toThrow(/Invalid MIME/);
    expect(files.every((f) => existsSync(f))).toBe(true);
  });
});
