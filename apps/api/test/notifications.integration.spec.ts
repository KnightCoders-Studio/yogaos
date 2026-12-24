import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@yogaos/database';
import { PushDeviceSchema } from '@yogaos/contracts';

const sendNotification = vi.hoisted(() => vi.fn());
vi.mock('web-push', () => ({ default: { sendNotification } }));

import { AuditService } from '../src/common/services/audit.service.js';
import { CryptoService } from '../src/common/services/crypto.service.js';
import { BatchFeesService } from '../src/modules/classes/batch-fees.service.js';
import { CourseSyllabusService } from '../src/modules/institute/course-syllabus.service.js';
import { classNotes, dailyNotes, taskNotes, updateNotes, type Note } from '../src/modules/notifications/notification-events.js';
import { NotificationsService } from '../src/modules/notifications/notifications.service.js';
import { PushService } from '../src/modules/notifications/push.service.js';

/** The functions look at every studio, so results are cut down to this one and nothing is saved for the others. */
describe('notifications', () => {
  const stamp = `${Date.now()}`, crypto = new CryptoService(), syllabus = new CourseSyllabusService(crypto), fees = new BatchFeesService(new AuditService()), push = new PushService();
  const service = new NotificationsService(push, syllabus, fees);
  // A Wednesday; class from 18:00 to 19:00 in India.
  const at = (time: string, day = '2026-11-18') => new Date(`${day}T${time}:00+05:30`);
  let tenantId = '', owner = '', teacher = '', branchId = '', batchId = '', sessionId = '', a = '', b = '', trainee = '', lessonId = '', enrollmentId = '';
  const owners = () => new Map([[tenantId, [owner]]]);
  const mine = (notes: Note[]) => notes.filter((n) => n.tenantId === tenantId);
  const classes = async (now: Date) => mine(await classNotes(now, owners(), syllabus));
  const updates = async () => mine(await updateNotes(new Date(), owners()));
  const about = (notes: Note[], prefix: string) => notes.filter((n) => n.key.startsWith(prefix));

  beforeAll(async () => {
    tenantId = (await prisma.organization.create({ data: { name: `NT ${stamp}`, slug: `nt-${stamp}`, timezone: 'Asia/Kolkata' } })).id;
    const user = async (n: string) => (await prisma.user.create({ data: { email: `nt.${n}.${stamp}@example.test`, fullName: n } })).id;
    owner = await user('Olive'); teacher = await user('Tara');
    branchId = (await prisma.branch.create({ data: { tenantId, name: 'Main', slug: `nt-${stamp}`, streetAddress: '1', city: 'Pune', state: 'MH', stateCode: '27', postalCode: '411001', phone: '9800000004', email: `nt.${stamp}@example.test` } })).id;
    const student = async (n: string, i: number) => (await prisma.student.create({ data: { tenantId, homeBranchId: branchId, fullName: n, mobilePhone: `+919${i}${stamp.slice(-8)}`, status: 'ACTIVE', emergencyContactName: 'P', emergencyContactRelation: 'P', emergencyContactPhone: '+919900000003' } })).id;
    a = await student('Asha', 1); b = await student('Bela', 2); trainee = await student('Tina', 3);
    batchId = (await prisma.classBatch.create({ data: { tenantId, branchId, name: 'Evening Hatha', status: 'PUBLISHED', batchModelVersion: 2, capacity: 10, startDate: new Date('2026-01-01'), instructorId: teacher } })).id;
    await prisma.batchEnrollment.create({ data: { tenantId, branchId, batchId, studentId: a } });
    // Bela's place in the batch ended before the class.
    await prisma.batchEnrollment.create({ data: { tenantId, branchId, batchId, studentId: b, endDate: new Date('2026-11-17') } });
    sessionId = (await prisma.classSessionInstance.create({ data: { tenantId, branchId, batchId, instructorId: teacher, sessionDate: new Date('2026-11-18'), startTimestamp: at('18:00'), endTimestamp: at('19:00') } })).id;
    const categoryId = (await prisma.instituteCourseCategory.create({ data: { tenantId, name: 'YTTC' } as any })).id;
    const profile = await prisma.instructorProfile.create({ data: { tenantId, userId: teacher, displayName: 'Tara' } });
    const courseId = (await prisma.instituteCourse.create({ data: { tenantId, categoryId, name: 'YTTC 200', kind: 'YTTC', hours: 200, durationDays: 30, feeMinor: 100, capacity: 10, instructorId: profile.id, syllabus: 'x', requiredAttendance: 80, passPercent: 50, status: 'OPEN' } })).id;
    lessonId = (await prisma.courseLesson.create({ data: { tenantId, courseId, dayNumber: 1, startTime: '10:00', kind: 'THEORY', title: 'Anatomy', minutes: 60 } })).id;
    enrollmentId = (await prisma.instituteEnrollment.create({ data: { tenantId, courseId, studentId: trainee, trainingMinutes: 0, attendancePercent: 0, status: 'ACTIVE' } })).id;
  });

  beforeEach(() => { sendNotification.mockReset().mockResolvedValue({}); });

  afterAll(async () => {
    for (const m of ['notification', 'pushDevice', 'reminder', 'courseLessonProgress', 'instituteEnrollment', 'courseLesson', 'instituteCourse', 'instituteCourseCategory', 'instructorProfile', 'lead', 'paymentTransaction', 'sessionAttendance', 'classSessionInstance', 'batchEnrollment', 'classBatch', 'auditLog', 'student', 'branch'] as const) await (prisma as any)[m].deleteMany({ where: { tenantId } });
    await prisma.organization.deleteMany({ where: { id: tenantId } });
    await prisma.user.deleteMany({ where: { id: { in: [owner, teacher] } } });
  });

  it('reminds the student and the teacher 15 minutes before the class', async () => {
    expect(await classes(at('17:44'))).toEqual([]);
    const notes = await classes(at('17:45'));
    expect(notes.map((n) => [n.to, n.id, n.title])).toEqual([['STUDENT', a, 'Class in 15 minutes'], ['STAFF', teacher, 'Class in 15 minutes']]);
    expect(notes[0]!.body).toBe('Evening Hatha starts at 6:00 PM.');
    // The same class keeps its key, so the next look tells nobody again.
    expect((await classes(at('17:50'))).map((n) => n.key)).toEqual(notes.map((n) => n.key));
  });

  it('tells the unmarked student 15 minutes into the class, and the teacher and owner', async () => {
    expect(await classes(at('18:14'))).toEqual([]);
    const notes = await classes(at('18:15'));
    expect(notes.map((n) => [n.id, n.title])).toEqual([[a, 'Your class has started'], [teacher, 'Take attendance'], [owner, 'Has this class started?']]);
    // Shortly after the end the teacher hears that marks are missing; the student does not.
    expect(await classes(at('19:05'))).toEqual([]);
    expect((await classes(at('19:12'))).map((n) => [n.id, n.title])).toEqual([[teacher, 'Attendance is missing']]);
    expect(await classes(at('20:01'))).toEqual([]);
    await prisma.sessionAttendance.create({ data: { tenantId, sessionInstanceId: sessionId, studentId: a, status: 'PRESENT' } });
    expect(await classes(at('18:15'))).toEqual([]);
    expect(await classes(at('19:12'))).toEqual([]);
  });

  it('does the same for YTTC classes of the day, but not on Sundays', async () => {
    expect((await classes(at('09:45'))).map((n) => [n.id, n.title, n.href])).toEqual([[trainee, 'Class in 15 minutes', '/training'], [teacher, 'Class in 15 minutes', '/instructor/attendance']]);
    expect((await classes(at('10:20'))).map((n) => n.id)).toEqual([trainee, teacher, owner]);
    expect(await classes(at('09:45', '2026-11-22'))).toEqual([]);
    const row = await prisma.courseLessonProgress.create({ data: { tenantId, lessonId, enrollmentId, attendance: 'PRESENT', attendedOn: '2026-11-18' } });
    expect(await classes(at('10:20'))).toEqual([]);
    await prisma.courseLessonProgress.delete({ where: { id: row.id } });
  });

  it('tells each person about the changes that concern them', async () => {
    const pay = (recordedByUserId: string | null) => prisma.paymentTransaction.create({ data: { tenantId, branchId, studentId: a, amount: 2000, paymentMode: 'CASH', recordedByUserId } });
    const [byOwner, online] = [await pay(owner), await pay(null)];
    await prisma.lead.create({ data: { tenantId, fullName: 'Lina', phone: '99' } });
    const start = new Date(Date.now() + 86_400_000), next = await prisma.classSessionInstance.create({ data: { tenantId, branchId, batchId, instructorId: teacher, sessionDate: start, startTimestamp: start, endTimestamp: new Date(start.getTime() + 3_600_000) } });
    const log = (action: string, resourceId: string, details = {}) => prisma.auditLog.create({ data: { tenantId, userId: owner, action, resourceType: 'x', resourceId, details } });
    await log('CLASS_SESSION_RESCHEDULED', next.id);
    await log('BATCH_WEEKLY_SCHEDULE_SAVED', batchId); await log('BATCH_WEEKLY_SLOT_UPDATED', 'slot', { batchId });
    const n = await updates(), people = (prefix: string) => about(n, prefix).map((x) => x.id);
    expect(people(`paid:${byOwner.id}`)).toEqual([a]);
    expect(people(`paid:${online.id}`)).toEqual([a, owner]);
    expect(about(n, 'paid:')[0]!.body).toContain('₹2,000');
    expect(people('lead:')).toEqual([owner]);
    expect(people('moved:')).toEqual([a, teacher]);
    expect(new Set(about(n, 'timetable:').map((x) => `${x.id}/${x.key}`)).size).toBeLessThanOrEqual(4);
    expect(new Set(people('timetable:'))).toEqual(new Set([a, teacher]));
    expect(new Set(people('joined:'))).toEqual(new Set([a, b, trainee, teacher]));
    expect(people('teaches:')).toEqual([teacher]);
    await prisma.classSessionInstance.update({ where: { id: next.id }, data: { status: 'CANCELLED', cancellationReason: 'Teacher is ill' } });
    const after = await updates();
    expect(about(after, 'moved:')).toEqual([]);
    expect(about(after, 'cancelled:').map((x) => x.id)).toEqual([a, teacher]);
    expect(about(after, 'cancelled:')[0]!.body).toContain('Reason: Teacher is ill');
  });

  it('tells about fees once a day, only in the daytime', async () => {
    const today = new Date().toISOString().slice(0, 10), enrollment = await prisma.batchEnrollment.findFirstOrThrow({ where: { tenantId, studentId: a } });
    await prisma.paymentTransaction.create({ data: { tenantId, branchId, studentId: a, amount: 1000, paymentMode: 'CASH', batchEnrollmentId: enrollment.id, periodStart: new Date('2026-01-01'), periodEnd: new Date('2026-01-31') } });
    expect(await dailyNotes(at('08:59', today), owners(), fees)).toEqual([]);
    const notes = await dailyNotes(at('09:00', today), owners(), fees);
    expect(notes.map((n) => [n.id, n.title])).toEqual([[a, 'Your class fee is due'], [owner, '1 fee overdue']]);
  });

  it('tells about reminders that staff wrote themselves, at the time and before it', async () => {
    const due = new Date('2026-11-18T12:00:00Z'), before = (m: number) => new Date(due.getTime() - m * 60_000);
    const r = await prisma.reminder.create({ data: { tenantId, title: 'Call Asha', createdByActorId: owner, recipientActorId: teacher, dueAt: due, advanceMinutes: [15, 60] } });
    const steps = async (m: number) => mine(await taskNotes(before(m))).map((n) => [n.key.split(':').at(-1), n.body]);
    expect(await steps(61)).toEqual([]);
    expect(await steps(60)).toEqual([['60', 'Due in 1 hour.']]);
    expect(await steps(10)).toEqual([['15', 'Due in 10 minutes.']]);
    expect(await steps(0)).toEqual([['0', 'It is time.']]);
    await prisma.reminder.update({ where: { id: r.id }, data: { status: 'COMPLETED' } });
    expect(await steps(0)).toEqual([]);
  });

  it('saves and sends an alert once, shows it only to that person, and forgets devices that are gone', async () => {
    const student = { tenantId, actorType: 'STUDENT' as const, actorId: a }, device = { endpoint: `https://fcm.googleapis.com/fcm/send/${stamp}`, keys: { p256dh: 'abc', auth: 'def' } };
    await service.addDevice({ ...student, actorId: b }, device);
    await service.addDevice(student, device);
    expect(await prisma.pushDevice.findMany({ where: { tenantId }, select: { recipientId: true } })).toEqual([{ recipientId: a }]);
    const deliver = (notes: Note[]) => (service as any).deliver(notes) as Promise<number>;
    const note = (key: string, id = a): Note => ({ tenantId, to: 'STUDENT', id, key, title: 'T', body: 'B', href: '/student' });
    expect(await deliver([note('class:soon:1'), note('class:soon:1'), note('x', b)])).toBe(2);
    expect(await deliver([note('class:soon:1')])).toBe(0);
    expect(sendNotification).toHaveBeenCalledTimes(1);
    expect(sendNotification.mock.calls[0]![2]).toMatchObject({ TTL: 900, vapidDetails: { publicKey: push.publicKey } });
    expect(await service.feed(student)).toMatchObject({ unread: 1, items: [{ kind: 'class', title: 'T', read: false }] });
    await service.markRead(student);
    expect((await service.feed(student)).unread).toBe(0);
    expect((await service.feed({ ...student, actorId: b })).unread).toBe(1);
    expect((await service.feed({ ...student, actorType: 'STAFF' })).items).toEqual([]);
    sendNotification.mockRejectedValue(Object.assign(new Error('gone'), { statusCode: 410 }));
    await deliver([note('y')]);
    expect(await prisma.pushDevice.count({ where: { tenantId } })).toBe(0);
  });

  it('sends a test alert only to the one device that asked, and says when it was refused', async () => {
    const student = { tenantId, actorType: 'STUDENT' as const, actorId: a }, keys = { p256dh: 'abc', auth: 'def' };
    const [phone, laptop] = ['phone', 'laptop'].map((d) => `https://fcm.googleapis.com/fcm/send/${stamp}-${d}`) as [string, string];
    for (const endpoint of [phone, laptop]) await service.addDevice(student, { endpoint, keys });
    const before = await prisma.notification.count({ where: { tenantId } });
    expect(await service.testDevice(student, phone)).toBe(true);
    expect(sendNotification.mock.calls.map((c) => c[0].endpoint)).toEqual([phone]);
    expect(await service.testDevice({ ...student, actorId: b }, phone)).toBe(false);
    expect(await prisma.notification.count({ where: { tenantId } })).toBe(before);
    sendNotification.mockRejectedValue(Object.assign(new Error('gone'), { statusCode: 410 }));
    expect(await service.testDevice(student, phone)).toBe(false);
    await prisma.pushDevice.deleteMany({ where: { tenantId } });
  });

  it('sends only to real push services', () => {
    const ok = (endpoint: string) => PushDeviceSchema.safeParse({ endpoint, keys: { p256dh: 'a', auth: 'b' } }).success;
    expect(['https://fcm.googleapis.com/fcm/send/x', 'https://web.push.apple.com/x', 'https://updates.push.services.mozilla.com/x', 'https://wns2-par02p.notify.windows.com/w'].every(ok)).toBe(true);
    expect(['http://fcm.googleapis.com/x', 'https://evilfcm.googleapis.com.example.com/x', 'https://127.0.0.1/x', 'https://fcm.googleapis.com:8443/x', 'https://notpush.apple.com/x'].some(ok)).toBe(false);
  });
});
