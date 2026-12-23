import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@yogaos/database';
import { CryptoService } from '../src/common/services/crypto.service.js';
import { courseDayToday, isSunday, lessonDates, shiftDay } from '../src/modules/institute/course-schedule.js';
import { CourseSyllabusService } from '../src/modules/institute/course-syllabus.service.js';

describe('Syllabus days become dates', () => {
  // 2026-12-24 is a Thursday, 2026-12-27 a Sunday.
  const lessons = [{ id: 'a', dayNumber: 1 }, { id: 'b', dayNumber: 1 }, { id: 'c', dayNumber: 2 }, { id: 'd', dayNumber: 3 }, { id: 'e', dayNumber: 5 }];
  const dates = (taken: Parameters<typeof lessonDates>[1], start: string | null, today: string) => Object.fromEntries([...lessonDates(lessons, taken, start, today)].map(([k, v]) => [k, v.date ?? v.state]));
  const on = (lessonId: string, dayNumber: number, attendedOn: string) => ({ lessonId, dayNumber, attendedOn });

  it('starts on the first day of the batch, one course day a day, never on a Sunday', () => {
    expect(dates([], '2026-12-25', '2026-12-24')).toEqual({ a: '2026-12-25', b: '2026-12-25', c: '2026-12-26', d: '2026-12-28', e: '2026-12-29' });
    expect(dates([], '2026-12-27', '2026-12-24').a).toBe('2026-12-28');
  });
  it('moves on when a day was not held', () => {
    expect(dates([], '2026-12-20', '2026-12-24').a).toBe('2026-12-24');
    expect(dates([on('a', 1, '2026-12-21'), on('b', 1, '2026-12-21')], '2026-12-21', '2026-12-24')).toEqual({ a: '2026-12-21', b: '2026-12-21', c: '2026-12-24', d: '2026-12-25', e: '2026-12-26' });
  });
  it('keeps the rest of today on today and has no date for a class that was passed over', () => {
    expect(dates([on('a', 1, '2026-12-24')], null, '2026-12-24')).toMatchObject({ a: '2026-12-24', b: '2026-12-24', c: '2026-12-25' });
    expect(dates([on('a', 1, '2026-12-23'), on('c', 2, '2026-12-24')], null, '2026-12-24')).toMatchObject({ b: 'NOT_HELD', c: '2026-12-24', d: '2026-12-25' });
  });
  it('keeps the first date of a class that someone made up later', () => {
    const taken = [on('a', 1, '2026-12-22'), on('c', 2, '2026-12-23'), on('a', 1, '2026-12-24')];
    expect(dates(taken, null, '2026-12-24')).toMatchObject({ a: '2026-12-22', d: '2026-12-24' });
    expect(courseDayToday([1, 2, 3], taken, '2026-12-24').day).toBe(3);
  });
  it('plans nothing after the last day', () => {
    expect(courseDayToday([1], [on('a', 1, '2026-12-23')], '2026-12-24').day).toBeUndefined();
  });
});

describe('YTTC batch schedule from the syllabus', () => {
  const crypto = new CryptoService(), svc = new CourseSyllabusService(crypto), stamp = `${Date.now()}`;
  let tenantId = '', ownerId = '', teacherId = '', strangerId = '', courseId = '', batchId = '', regularId = '', enrollmentId = '', token = '';
  const user = (id: string, role: string, permission: string) => ({ id, activeTenantId: tenantId, activeRole: role, allBranches: true, effectivePermissions: [permission] }) as any;
  const owner = () => user(ownerId, 'OWNER', 'institute:academics_manage'), teacher = (id = teacherId) => user(id, 'INSTRUCTOR', 'institute:teach_assigned');
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const workday = (key: string) => (isSunday(key) ? shiftDay(key, 1) : key);
  const group = async (u = owner()) => (await svc.schedule(u)).groups.find((g) => g.batchId === batchId)!;

  beforeAll(async () => {
    tenantId = (await prisma.organization.create({ data: { name: `YS ${stamp}`, slug: `ys-${stamp}`, timezone: 'Asia/Kolkata' } })).id;
    const mkUser = async (n: string) => (await prisma.user.create({ data: { email: `ys${n}.${stamp}@example.test`, fullName: `User ${n}` } })).id;
    [ownerId, teacherId, strangerId] = [await mkUser('o'), await mkUser('t'), await mkUser('s')];
    for (const userId of [teacherId, strangerId]) await prisma.instructorProfile.create({ data: { tenantId, userId, displayName: 'Teacher' } });
    const branchId = (await prisma.branch.create({ data: { tenantId, name: 'B', slug: `ys-b-${stamp}`, streetAddress: '1', city: 'Pune', state: 'MH', stateCode: '27', postalCode: '411001', phone: '9800000004', email: `ysb.${stamp}@example.test` } })).id;
    const categoryId = (await prisma.instituteCourseCategory.create({ data: { tenantId, name: 'Training' } })).id;
    courseId = (await prisma.instituteCourse.create({ data: { tenantId, categoryId, kind: 'YTTC', name: 'YTTC', status: 'OPEN', hours: 3, durationDays: 3, capacity: 10, syllabus: 'S', requiredAttendance: 75, passPercent: 60, feeMinor: 0 } })).id;
    const batch = (name: string, category: 'YTTC' | 'PRACTICING') => prisma.classBatch.create({ data: { tenantId, branchId, name, category, status: 'PUBLISHED', batchModelVersion: 2, instructorId: teacherId, startDate: new Date(`${today}T00:00:00Z`) } });
    batchId = (await batch('YTTC Jan', 'YTTC')).id; regularId = (await batch('Morning', 'PRACTICING')).id;
    await prisma.courseOffering.create({ data: { tenantId, courseId, batchId, status: 'PUBLISHED', opensAt: new Date(), closesAt: new Date(Date.now() + 86400000) } });
    const studentId = (await prisma.student.create({ data: { tenantId, homeBranchId: branchId, fullName: 'Trainee', mobilePhone: `+9196${stamp.slice(-8)}`, status: 'ACTIVE', emergencyContactName: 'P', emergencyContactRelation: 'P', emergencyContactPhone: '+919900000003' } })).id;
    enrollmentId = (await prisma.instituteEnrollment.create({ data: { tenantId, courseId, batchId, studentId, status: 'ACTIVE', trainingMinutes: 0, attendancePercent: 0 } })).id;
    token = 'st_' + crypto.generateRandomToken(32);
    await prisma.studentPortalSession.create({ data: { tenantId, studentId, academyJourney: 'training', tokenHash: crypto.hashToken(token), expiresAt: new Date(Date.now() + 3600000) } });
  });

  afterAll(async () => {
    for (const m of ['studentPortalSession', 'instituteEnrollment', 'courseOffering', 'classBatch', 'auditLog', 'instituteCourse', 'instituteCourseCategory', 'instructorProfile', 'student', 'branch'] as const) await (prisma as any)[m].deleteMany({ where: { tenantId } });
    await prisma.organization.deleteMany({ where: { id: tenantId } });
    await prisma.user.deleteMany({ where: { id: { in: [ownerId, teacherId, strangerId] } } });
  });

  it('shows a syllabus lesson on the calendar as soon as it is added, without creating class sessions', async () => {
    expect((await group()).classes).toEqual([]);
    for (const [dayNumber, startTime, title] of [[1, '06:00', 'Asana'], [1, '14:00', 'Anatomy'], [2, '06:00', 'Pranayama'], [3, '', 'Self study']] as const) await svc.addLesson(owner(), courseId, { dayNumber, startTime, title, kind: 'THEORY', minutes: 60 });
    const first = workday(today), g = await group();
    expect(g).toMatchObject({ batchName: 'YTTC Jan', teacherId, trainees: 1, started: false, running: true });
    expect(g.classes.slice(0, 2).map((c) => [c.title, c.date, c.startsAt])).toEqual([['Asana', first, new Date(`${first}T06:00:00+05:30`).toISOString()], ['Anatomy', first, new Date(`${first}T14:00:00+05:30`).toISOString()]]);
    expect(g.classes[2]!.date).toBe(workday(shiftDay(first, 1)));
    expect(g.classes[3]).toMatchObject({ startsAt: null, date: workday(shiftDay(workday(shiftDay(first, 1)), 1)) });
    expect(await prisma.classSessionInstance.count({ where: { tenantId } })).toBe(0);
  });

  it('gives a teacher only their own batches and others nothing', async () => {
    expect((await group(teacher())).classes).toHaveLength(4);
    expect((await svc.schedule(teacher(strangerId))).groups).toEqual([]);
    expect((await svc.schedule(user(ownerId, 'RECEPTIONIST', 'other'))).groups).toEqual([]);
  });

  it('lets the owner choose the first day until the training has started', async () => {
    const start = workday(shiftDay(today, 10));
    await expect(svc.setStart(teacher(), batchId, { startDate: start })).rejects.toThrow(/permission/);
    await expect(svc.setStart(owner(), regularId, { startDate: start })).rejects.toThrow(/not found/);
    await expect(svc.setStart(owner(), batchId, { startDate: '2026-02-31' })).rejects.toThrow(/first day/);
    await svc.setStart(owner(), batchId, { startDate: start });
    expect((await group()).classes[0]!.date).toBe(start);
    const [plan] = await svc.traineePlans(`Bearer ${token}`);
    expect(plan!.lessons[0]!.date).toBe(start);

    // Held early: the dates follow the attendance from now on.
    const lesson = (await group()).classes[0]!;
    await svc.takeAttendance(teacher(), courseId, { lessonId: lesson.id, date: today, marks: [{ enrollmentId, status: 'PRESENT' }] });
    const g = await group();
    expect([g.started, g.classes[0]!.state, g.classes[0]!.date, g.classes[1]!.state, g.classes[1]!.date]).toEqual([true, 'HELD', today, 'PLANNED', today]);
    expect(g.classes[2]!.date).toBe(workday(shiftDay(today, 1)));
    await expect(svc.setStart(owner(), batchId, { startDate: start })).rejects.toThrow(/already started/);
  });

  it('follows a syllabus change', async () => {
    const lesson = (await group()).classes[2]!;
    await svc.updateLesson(owner(), lesson.id, { dayNumber: 2, startTime: '07:30', title: 'Pranayama', kind: 'PRACTICAL', minutes: 90 });
    expect((await group()).classes[2]).toMatchObject({ startsAt: new Date(`${lesson.date}T07:30:00+05:30`).toISOString(), endsAt: new Date(`${lesson.date}T09:00:00+05:30`).toISOString() });
  });
});
