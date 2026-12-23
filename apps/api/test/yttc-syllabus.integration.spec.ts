import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@yogaos/database';
import { CryptoService } from '../src/common/services/crypto.service.js';
import { CourseSyllabusService, studyStreak } from '../src/modules/institute/course-syllabus.service.js';
import { YTTC_200_TEMPLATE } from '../src/modules/institute/yttc-syllabus-template.js';

describe('YTTC study streak', () => {
  // 2026-12-20 is a Sunday.
  it('counts days in a row and does not break on a Sunday without lessons', () => {
    expect(studyStreak(['2026-12-18', '2026-12-19', '2026-12-21', '2026-12-22'], '2026-12-22')).toEqual({ current: 4, best: 4 });
  });
  it('keeps the streak until today ends, then breaks after a missed weekday', () => {
    expect(studyStreak(['2026-12-21', '2026-12-22'], '2026-12-23').current).toBe(2);
    expect(studyStreak(['2026-12-21', '2026-12-22'], '2026-12-24')).toEqual({ current: 0, best: 2 });
    expect(studyStreak([], '2026-12-24')).toEqual({ current: 0, best: 0 });
  });
});

describe('YTTC syllabus, verified hours and certificate', () => {
  const crypto = new CryptoService(), svc = new CourseSyllabusService(crypto), stamp = `${Date.now()}`;
  let tenantId = '', ownerId = '', courseId = '', enrollmentId = '', studentId = '', token = '', otherToken = '';
  const bearer = () => `Bearer ${token}`;
  const owner = (over = {}) => ({ id: ownerId, activeTenantId: tenantId, activeRole: 'OWNER', effectivePermissions: ['institute:academics_manage'], ...over }) as any;
  const plan = async () => (await svc.traineePlans(bearer()))[0]!;
  const lesson = (over = {}) => ({ dayNumber: 1, minutes: 60, kind: 'THEORY', title: 'Anatomy', ...over });

  beforeAll(async () => {
    tenantId = (await prisma.organization.create({ data: { name: `Syl ${stamp}`, slug: `syl-${stamp}`, timezone: 'Asia/Kolkata' } })).id;
    ownerId = (await prisma.user.create({ data: { email: `syl.${stamp}@example.test`, fullName: 'Owner Name' } })).id;
    await prisma.organizationMember.create({ data: { tenantId, userId: ownerId, role: 'OWNER', status: 'ACTIVE' } });
    const branchId = (await prisma.branch.create({ data: { tenantId, name: 'B', slug: `syl-b-${stamp}`, streetAddress: '1', city: 'Pune', state: 'MH', stateCode: '27', postalCode: '411001', phone: '9800000004', email: `sb.${stamp}@example.test` } })).id;
    const mk = (fullName: string, d: string) => prisma.student.create({ data: { tenantId, homeBranchId: branchId, fullName, mobilePhone: `+91${d}${stamp.slice(-8)}`, status: 'ACTIVE', emergencyContactName: 'P', emergencyContactRelation: 'P', emergencyContactPhone: '+919900000003' } });
    studentId = (await mk('Trainee', '96')).id;
    const other = (await mk('Other', '95')).id;
    const categoryId = (await prisma.instituteCourseCategory.create({ data: { tenantId, name: 'Training' } })).id;
    const base = { tenantId, categoryId, kind: 'YTTC', status: 'OPEN', durationDays: 30, capacity: 10, syllabus: 'S', feeMinor: 0, requiredAttendance: 75, passPercent: 60 };
    courseId = (await prisma.instituteCourse.create({ data: { ...base, name: 'Short YTTC', hours: 3 } })).id;
    const big = (await prisma.instituteCourse.create({ data: { ...base, name: 'YTTC 200', hours: 200 } })).id;
    await prisma.instituteEnrollment.create({ data: { tenantId, courseId: big, studentId: other, status: 'ACTIVE', trainingMinutes: 0, attendancePercent: 0 } });
    enrollmentId = (await prisma.instituteEnrollment.create({ data: { tenantId, courseId, studentId, status: 'ACTIVE', trainingMinutes: 0, attendancePercent: 0 } })).id;
    const session = async (id: string) => {
      const t = 'st_' + crypto.generateRandomToken(32);
      await prisma.studentPortalSession.create({ data: { tenantId, studentId: id, academyJourney: 'training', tokenHash: crypto.hashToken(t), expiresAt: new Date(Date.now() + 3600000) } });
      return t;
    };
    token = await session(studentId); otherToken = await session(other);
  });

  afterAll(async () => {
    for (const m of ['studentPortalSession', 'instituteCertificate', 'instituteResult', 'instituteExam', 'instituteEnrollment', 'auditLog', 'instituteCourse', 'instituteCourseCategory', 'student', 'branch', 'organizationMember'] as const) await (prisma as any)[m].deleteMany({ where: { tenantId } });
    await prisma.organization.deleteMany({ where: { id: tenantId } });
    await prisma.user.deleteMany({ where: { id: ownerId } });
  });

  it('has a ready-made syllabus of exactly 200 hours for 200-hour courses only', async () => {
    expect(YTTC_200_TEMPLATE.reduce((n, l) => n + l.minutes, 0)).toBe(200 * 60);
    expect(new Set(YTTC_200_TEMPLATE.map((l) => l.dayNumber)).size).toBe(25);
    await expect(svc.applyTemplate(owner(), courseId)).rejects.toThrow(/200-hour/);
    const big = await prisma.instituteCourse.findFirstOrThrow({ where: { tenantId, hours: 200 } });
    expect((await svc.applyTemplate(owner(), big.id)).added).toBe(125);
    await expect(svc.applyTemplate(owner(), big.id)).rejects.toThrow(/already has lessons/);
  });

  it('lets only academic staff of the studio plan valid lessons', async () => {
    await expect(svc.addLesson(owner({ effectivePermissions: [] }), courseId, lesson())).rejects.toThrow(/permission/);
    await expect(svc.addLesson(owner({ activeTenantId: 'another-studio' }), courseId, lesson())).rejects.toThrow(/not found/);
    await expect(svc.addLesson(owner(), courseId, lesson({ linkUrl: 'javascript:alert(1)' }))).rejects.toThrow(/http/);
    await expect(svc.addLesson(owner(), courseId, lesson({ startTime: '25:00' }))).rejects.toThrow(/time/);
    await svc.addLesson(owner(), courseId, lesson({ startTime: '14:00' }));
    await svc.addLesson(owner(), courseId, lesson({ kind: 'PRACTICAL', title: 'Surya Namaskar', startTime: '06:00' }));
    await svc.addLesson(owner(), courseId, lesson({ kind: 'TEACHING', title: 'Teach a pose', dayNumber: 2, notes: 'secret notes' }));
    const w = await svc.workspace(owner(), courseId);
    expect(w.lessons.map((l) => l.title)).toEqual(['Surya Namaskar', 'Anatomy', 'Teach a pose']);
  });

  it('opens days in order and hides later lessons', async () => {
    const p = await plan(), [first, second, third] = p.lessons;
    expect(p.currentDay).toBe(1);
    expect([third!.open, third!.notes]).toEqual([false, null]);
    await expect(svc.setDone(bearer(), third!.id, { done: true })).rejects.toThrow(/earlier days/);
    await expect(svc.setDone(`Bearer ${otherToken}`, first!.id, { done: true })).rejects.toThrow(/not found/);
    await svc.setDone(bearer(), first!.id, { done: true });
    await svc.setDone(bearer(), second!.id, { done: true });
    const after = await plan();
    expect([after.currentDay, after.lessons[2]!.notes, after.doneMinutes, after.streak.current]).toEqual([2, 'secret notes', 120, 1]);
  });

  it('counts hours only after the studio verifies them', async () => {
    let p = await plan();
    expect([p.verifiedMinutes, p.canClaimCertificate]).toEqual([0, false]);
    const [a, b, c] = p.lessons.map((l) => l.id);
    await svc.setDone(bearer(), c!, { done: true });
    await expect(svc.claimCertificate(bearer(), enrollmentId)).rejects.toThrow(/locked/);
    await svc.verify(owner(), enrollmentId, { lessonIds: [a, b], verified: true });
    await svc.verify(owner(), enrollmentId, { lessonIds: [a], verified: true });
    p = await plan();
    expect([p.verifiedMinutes, p.lessons[0]!.verified]).toEqual([120, true]);
    await expect(svc.setDone(bearer(), a!, { done: false })).rejects.toThrow(/already verified/);
    await expect(svc.removeLesson(owner(), a!)).rejects.toThrow(/already completed/);
    await svc.verify(owner(), enrollmentId, { lessonIds: [b], verified: false });
    expect((await plan()).verifiedMinutes).toBe(60);
    await svc.verify(owner(), enrollmentId, { lessonIds: [b, c], verified: true });
    p = await plan();
    expect(p.checks.filter((x) => x.done).map((x) => x.key)).toEqual(['HOURS', 'ATTENDANCE', 'TEACHING', 'ASSIGNMENTS']);
  });

  it('unlocks one certificate when hours, attendance, teaching and both exams are complete', async () => {
    for (const kind of ['THEORY', 'PRACTICAL']) {
      await expect(svc.claimCertificate(bearer(), enrollmentId)).rejects.toThrow(/locked/);
      const exam = await prisma.instituteExam.create({ data: { tenantId, courseId, title: kind, kind, examDate: '2026-12-29' } });
      await prisma.instituteResult.create({ data: { tenantId, examId: exam.id, enrollmentId, score: 59 } });
      expect((await plan()).canClaimCertificate).toBe(false);
      await prisma.instituteResult.updateMany({ where: { examId: exam.id }, data: { score: 60 } });
    }
    expect((await plan()).canClaimCertificate).toBe(true);
    await expect(svc.claimCertificate(`Bearer ${otherToken}`, enrollmentId)).rejects.toThrow(/not found/);
    const first = await svc.claimCertificate(bearer(), enrollmentId);
    expect(await svc.claimCertificate(bearer(), enrollmentId)).toEqual(first);
    expect(await prisma.instituteCertificate.findUnique({ where: { number: first.number } })).toMatchObject({ studentName: 'Trainee', courseName: 'Short YTTC', trainingHours: 3, signatureName: 'Owner Name' });
    expect((await plan()).certificateNumber).toBe(first.number);
  });
});
