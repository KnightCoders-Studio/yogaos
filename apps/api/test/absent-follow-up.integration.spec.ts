import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@yogaos/database';
import { AuditService } from '../src/common/services/audit.service.js';
import type { AuthenticatedUser } from '../src/common/decorators/current-user.decorator.js';
import { BatchFeesService } from '../src/modules/classes/batch-fees.service.js';
import { absenceFollowUps, callState } from '../src/modules/follow-ups/absent-students.js';
import { FollowUpsController } from '../src/modules/follow-ups/follow-ups.controller.js';
import { dailyNotes } from '../src/modules/notifications/notification-events.js';

describe('absent follow-up', () => {
  const stamp = `${Date.now()}`, api = new FollowUpsController(new AuditService()), DAY = 86_400_000, everything = { allBranches: true, allowedBranchIds: [] };
  const ids: Record<string, string> = {}, sessions: string[] = [];
  let tenantId = '';
  const dayOf = (ago: number) => new Date(Date.now() - ago * DAY).toISOString().slice(0, 10);
  const as = (id: string, activeRole: string, extra = {}) => ({ id, activeTenantId: tenantId, activeRole, allBranches: true, allowedBranchIds: [], ...extra }) as unknown as AuthenticatedUser;
  const names = async (user: AuthenticatedUser) => (await api.list(user)).data.students.map((s) => s.name);
  const mark = (who: string, status: 'PRESENT' | 'ABSENT' | 'EXCUSED' | 'LATE', at: number) => prisma.sessionAttendance.create({ data: { tenantId, sessionInstanceId: sessions[at]!, studentId: ids[who]!, status } });

  beforeAll(async () => {
    tenantId = (await prisma.organization.create({ data: { name: `FU ${stamp}`, slug: `fu-${stamp}`, timezone: 'UTC' } })).id;
    for (const n of ['owner', 'tara', 'ravi']) ids[n] = (await prisma.user.create({ data: { email: `fu.${n}.${stamp}@example.test`, fullName: n } })).id;
    const branch = async (n: string) => (await prisma.branch.create({ data: { tenantId, name: n, slug: `fu-${n}-${stamp}`, streetAddress: '1', city: 'Pune', state: 'MH', stateCode: '27', postalCode: '411001', phone: '9800000004', email: `fu.${stamp}@example.test` } })).id;
    ids.main = await branch('main'); ids.other = await branch('other');
    const batchId = (await prisma.classBatch.create({ data: { tenantId, branchId: ids.main, name: 'Morning Flow', status: 'PUBLISHED', batchModelVersion: 2, capacity: 20, startDate: new Date('2026-01-01'), instructorId: ids.tara } })).id;
    // sessions[0] is the oldest, five days ago; the last one was yesterday.
    for (let ago = 5; ago >= 1; ago--) {
      const start = new Date(`${dayOf(ago)}T06:00:00Z`);
      sessions.push((await prisma.classSessionInstance.create({ data: { tenantId, branchId: ids.main, batchId, instructorId: ids.tara!, sessionDate: new Date(dayOf(ago)), startTimestamp: start, endTimestamp: new Date(start.getTime() + 3_600_000), status: 'COMPLETED' } })).id);
    }
    for (const [i, n] of ['gone', 'two', 'back', 'left', 'excused', 'trainee'].entries()) {
      ids[n] = (await prisma.student.create({ data: { tenantId, homeBranchId: ids.main, fullName: n, mobilePhone: `+919${i}${stamp.slice(-8)}`, status: 'ACTIVE', emergencyContactName: 'P', emergencyContactRelation: 'P', emergencyContactPhone: '+919900000003' } })).id;
      if (n !== 'trainee') await prisma.batchEnrollment.create({ data: { tenantId, branchId: ids.main, batchId, studentId: ids[n]!, status: n === 'left' ? 'CANCELLED' : 'ACTIVE' } });
    }
    await mark('gone', 'PRESENT', 0); for (const i of [1, 2, 3, 4]) await mark('gone', 'ABSENT', i);
    await mark('two', 'PRESENT', 2); for (const i of [3, 4]) await mark('two', 'ABSENT', i);
    for (const i of [0, 1, 2, 3]) await mark('back', 'ABSENT', i); await mark('back', 'LATE', 4);
    for (const i of [1, 2, 3, 4]) await mark('left', 'ABSENT', i);
    for (const i of [0, 1, 3]) await mark('excused', 'ABSENT', i); for (const i of [2, 4]) await mark('excused', 'EXCUSED', i);
    const categoryId = (await prisma.instituteCourseCategory.create({ data: { tenantId, name: 'YTTC' } as any })).id;
    const profile = await prisma.instructorProfile.create({ data: { tenantId, userId: ids.ravi!, displayName: 'Ravi' } });
    const courseId = (await prisma.instituteCourse.create({ data: { tenantId, categoryId, name: 'YTTC 200', kind: 'YTTC', hours: 200, durationDays: 30, feeMinor: 100, capacity: 10, instructorId: profile.id, syllabus: 'x', requiredAttendance: 80, passPercent: 50, status: 'OPEN' } })).id;
    const enrollmentId = (await prisma.instituteEnrollment.create({ data: { tenantId, courseId, studentId: ids.trainee!, trainingMinutes: 0, attendancePercent: 0, status: 'ACTIVE' } })).id;
    // Two lessons on one day are one missed day.
    for (const [dayNumber, ago] of [[1, 3], [1, 3], [2, 2], [3, 1]] as const) {
      const lesson = await prisma.courseLesson.create({ data: { tenantId, courseId, dayNumber, kind: 'THEORY', title: 'Anatomy', minutes: 60 } });
      await prisma.courseLessonProgress.create({ data: { tenantId, lessonId: lesson.id, enrollmentId, attendance: 'ABSENT', attendedOn: dayOf(ago) } });
    }
  });

  afterAll(async () => {
    for (const m of ['notification', 'studentActivity', 'courseLessonProgress', 'instituteEnrollment', 'courseLesson', 'instituteCourse', 'instituteCourseCategory', 'instructorProfile', 'sessionAttendance', 'classSessionInstance', 'batchEnrollment', 'classBatch', 'auditLog', 'student', 'branch'] as const) await (prisma as any)[m].deleteMany({ where: { tenantId } });
    await prisma.organization.deleteMany({ where: { id: tenantId } });
    await prisma.user.deleteMany({ where: { id: { in: [ids.owner!, ids.tara!, ids.ravi!] } } });
  });

  it('lists only students who missed 3 class days in a row and still have their place', async () => {
    const { students } = (await api.list(as(ids.owner!, 'OWNER'))).data;
    expect(students.map((s) => [s.name, s.missed, s.lastCame, s.state, s.trainee])).toEqual([['gone', 4, dayOf(5), 'CALL', false], ['excused', 3, null, 'CALL', false], ['trainee', 3, null, 'CALL', true]]);
    expect(students[0]).not.toHaveProperty('teacherIds');
  });

  it('shows a teacher their own students, and other staff their branches', async () => {
    expect(await names(as(ids.tara!, 'INSTRUCTOR'))).toEqual(['gone', 'excused']);
    expect(await names(as(ids.ravi!, 'INSTRUCTOR'))).toEqual(['trainee']);
    expect(await names(as(ids.owner!, 'RECEPTIONIST', { allBranches: false, allowedBranchIds: [ids.other] }))).toEqual([]);
    expect(await names(as(ids.owner!, 'RECEPTIONIST', { allBranches: false, allowedBranchIds: [ids.main] }))).toHaveLength(3);
    await expect(api.log(as(ids.ravi!, 'INSTRUCTOR'), ids.gone!, { reason: 'ILL' })).rejects.toThrow('not on your follow-up list');
  });

  it('tells the owner about everybody and each teacher about their own, once a day', async () => {
    const notes = (await dailyNotes(new Date(`${dayOf(0)}T10:00:00Z`), new Map([[tenantId, [ids.owner!]]]), new BatchFeesService(new AuditService()))).filter((n) => n.key.startsWith('absent:'));
    expect(notes.map((n) => [n.id, n.title, n.key]).sort()).toEqual([[ids.owner, '3 students to call', `absent:${dayOf(0)}`], [ids.tara, '2 students to call', `absent:${dayOf(0)}`], [ids.ravi, '1 student to call', `absent:${dayOf(0)}`]].sort());
  });

  it('saves a call, waits for the chosen day and shows who came back', async () => {
    const owner = as(ids.owner!, 'OWNER');
    await expect(api.log(owner, ids.gone!, { reason: 'NOPE' })).rejects.toThrow();
    await expect(api.log(owner, ids.gone!, { reason: 'OTHER' })).rejects.toThrow('Write the reason');
    await expect(api.log(owner, ids.gone!, { reason: 'ILL', callAgainOn: dayOf(0) })).rejects.toThrow('after today');
    const { data } = await api.log(owner, ids.gone!, { reason: 'TRAVEL', note: 'Home until Friday', callAgainOn: dayOf(-3) });
    expect(data.students.find((s) => s.name === 'gone')).toMatchObject({ state: 'WAITING', calls: [{ reason: 'TRAVEL', note: 'Home until Friday', by: 'owner', callAgainOn: dayOf(-3) }] });
    expect((await absenceFollowUps(tenantId, everything, new Date(Date.now() + 3 * DAY))).students.find((s) => s.name === 'gone')!.state).toBe('CALL');
    // They attend a class today: off the list, and under "came back".
    const now = new Date(Date.now() - 60_000);
    const today = await prisma.classSessionInstance.create({ data: { tenantId, branchId: ids.main!, instructorId: ids.tara!, sessionDate: new Date(now.toISOString().slice(0, 10)), startTimestamp: now, endTimestamp: new Date() } });
    await prisma.sessionAttendance.create({ data: { tenantId, sessionInstanceId: today.id, studentId: ids.gone!, status: 'PRESENT' } });
    const after = (await api.list(owner)).data;
    expect(after.students.map((s) => s.name)).not.toContain('gone');
    expect(after.cameBack.map((s) => [s.name, s.call.reason])).toEqual([['gone', 'TRAVEL']]);
  });

  it('decides when to call again', () => {
    const days = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'], call = (reason: any, day: string, callAgainOn: string | null = null) => callState(days, { reason, day, callAgainOn }, '2026-12-06');
    expect(call('NO_ANSWER', '2026-12-06')).toBe('WAITING');
    expect(call('NO_ANSWER', '2026-12-05')).toBe('CALL');
    expect(call('ILL', '2026-12-04')).toBe('WAITING');
    expect(call('ILL', '2026-12-03')).toBe('CALL');
    expect(call('LEAVING', '2026-12-01')).toBe('WAITING');
    expect(call('LEAVING', '2026-12-01', '2026-12-06')).toBe('CALL');
  });
});
