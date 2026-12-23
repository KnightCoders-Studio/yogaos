import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '@yogaos/database';
import { AuditService } from '../src/common/services/audit.service.js';
import { CryptoService } from '../src/common/services/crypto.service.js';
import { classForArrival } from '../src/modules/classes/arrival-window.js';
import { SessionAttendanceService } from '../src/modules/classes/session-attendance.service.js';
import { FaceAttendanceService, matchFace } from '../src/modules/face-attendance/face-attendance.service.js';
import { TeacherAttendanceService } from '../src/modules/teacher-attendance/teacher-attendance.service.js';
import { CourseSyllabusService } from '../src/modules/institute/course-syllabus.service.js';

/** A 512-number unit "face"; `mix` leans it towards a second direction. */
const face = (axis: number, mix = 0, other = 511) => { const v = Array<number>(512).fill(0); v[axis] = Math.sqrt(1 - mix * mix); v[other] = mix; return v; };

describe('class a person has come for', () => {
  const five = { start: 300, end: 360 }, six = { start: 360, end: 420 };
  it('opens 30 minutes before, prefers the running class and leaves the second half to the teacher', () => {
    expect(classForArrival([five, six], 269, 30)).toBeNull();
    expect(classForArrival([five, six], 270, 30)).toEqual({ item: five, tooLate: false });
    expect(classForArrival([five, six], 330, 30)).toEqual({ item: five, tooLate: false });
    // Early for the 6 o'clock class is not attendance of the 5 o'clock one.
    expect(classForArrival([five, six], 335, 30)).toEqual({ item: six, tooLate: false });
    expect(classForArrival([five], 335, 30)).toEqual({ item: five, tooLate: true });
    expect(classForArrival([five], 360, 30)).toBeNull();
  });
});

describe('face matching', () => {
  const known = [{ id: 'a', vectors: [face(0)] }, { id: 'b', vectors: [face(1)] }];
  it('accepts only a clearly closest student', () => {
    expect(matchFace(face(0, 0.3), known)?.id).toBe('a');
    expect(matchFace(face(5), known)).toBeNull();
    expect(matchFace(face(0, 0.7, 1), known)).toBeNull();
    expect(matchFace(face(0), [])).toBeNull();
  });
});

describe('camera attendance', () => {
  const stamp = `${Date.now()}`, crypto = new CryptoService(), audit = new AuditService();
  const engine = { modelId: 'test-model', installed: () => true, enroll: vi.fn(), scan: vi.fn() };
  const svc = new FaceAttendanceService(engine as any, crypto, audit, new SessionAttendanceService({} as any, audit), new CourseSyllabusService(crypto), new TeacherAttendanceService(new CourseSyllabusService(crypto), audit));
  let tenantId = '', branchId = '', otherBranch = '', ownerId = '', teacherId = '', asha = '', ravi = '', tara = '', batchId = '', sessionId = '', enrollmentId = '';
  const user = (over = {}) => ({ id: ownerId, activeTenantId: tenantId, activeRole: 'OWNER', allBranches: true, effectivePermissions: [], ...over }) as any;
  const teacher = () => user({ id: teacherId, activeRole: 'INSTRUCTOR' });
  const frames = Array<string>(4).fill('data:image/jpeg;base64,QUJD'), body = () => ({ branchId, frames, timestamps: [0, 0.15, 0.3, 0.45] });
  // Wednesday 5:50 am in India, ten minutes before the 6:00 classes.
  const at = (hhmm: string, day = '2026-12-23') => new Date(`${day}T${hhmm}:00+05:30`);
  const look = (axis: number, now: Date, by = user(), over = {}) => { engine.scan.mockResolvedValueOnce({ verdict: 'LIVE', vector: face(axis, 0.2) }); return svc.scan(by, { ...body(), ...over }, now) as Promise<any>; };
  const register = (id: string, axis: number, by = user()) => { engine.enroll.mockResolvedValueOnce([face(axis), face(axis, 0.1), face(axis, 0.2)]); return svc.register(by, id, { frames: frames.slice(1), consent: true }); };

  beforeAll(async () => {
    tenantId = (await prisma.organization.create({ data: { name: `Face ${stamp}`, slug: `face-${stamp}`, timezone: 'Asia/Kolkata' } })).id;
    ownerId = (await prisma.user.create({ data: { email: `fo.${stamp}@example.test`, fullName: 'Owner' } })).id;
    teacherId = (await prisma.user.create({ data: { email: `ft.${stamp}@example.test`, fullName: 'Teacher' } })).id;
    await prisma.instructorProfile.create({ data: { tenantId, userId: teacherId, displayName: 'Teacher' } });
    const branch = async (n: string) => (await prisma.branch.create({ data: { tenantId, name: n, slug: `face-${n}-${stamp}`, streetAddress: '1', city: 'Pune', state: 'MH', stateCode: '27', postalCode: '411001', phone: '9800000004', email: `${n}.${stamp}@example.test` } })).id;
    branchId = await branch('main'); otherBranch = await branch('second');
    const mk = async (fullName: string, d: string) => (await prisma.student.create({ data: { tenantId, homeBranchId: branchId, fullName, mobilePhone: `+91${d}${stamp.slice(-8)}`, status: 'ACTIVE', emergencyContactName: 'P', emergencyContactRelation: 'P', emergencyContactPhone: '+919900000003' } })).id;
    asha = await mk('Asha', '91'); ravi = await mk('Ravi', '92'); tara = await mk('Tara', '93');
    batchId = (await prisma.classBatch.create({ data: { tenantId, branchId, name: 'Morning', status: 'ACTIVE', startDate: at('00:00', '2026-12-01') } })).id;
    for (const studentId of [asha, ravi]) await prisma.batchEnrollment.create({ data: { tenantId, branchId, batchId, studentId } });
    const session = async (over = {}) => (await prisma.classSessionInstance.create({ data: { tenantId, branchId, batchId, instructorId: ownerId, title: 'Hatha', sessionDate: new Date('2026-12-23T00:00:00Z'), startTimestamp: at('06:00'), endTimestamp: at('07:00'), ...over } })).id;
    sessionId = await session();
    await session({ title: 'Online', deliveryMode: 'ONLINE', startTimestamp: at('05:45') });
    await session({ title: 'Cancelled', status: 'CANCELLED', startTimestamp: at('05:45') });
    const categoryId = (await prisma.instituteCourseCategory.create({ data: { tenantId, name: 'Training' } })).id;
    const courseId = (await prisma.instituteCourse.create({ data: { tenantId, categoryId, kind: 'YTTC', status: 'OPEN', name: 'YTTC', hours: 200, durationDays: 30, capacity: 10, syllabus: 'S', feeMinor: 0, requiredAttendance: 75, passPercent: 60 } })).id;
    for (const [dayNumber, startTime, title] of [[1, '06:00', 'Asana 1'], [1, '09:00', 'Anatomy 1'], [2, '06:00', 'Asana 2']] as const) await prisma.courseLesson.create({ data: { tenantId, courseId, dayNumber, startTime, title, kind: 'PRACTICAL', minutes: 60 } });
    enrollmentId = (await prisma.instituteEnrollment.create({ data: { tenantId, courseId, studentId: tara, status: 'ACTIVE', trainingMinutes: 0, attendancePercent: 0 } })).id;
  });

  afterAll(async () => {
    for (const m of ['classSessionInstance', 'classBatch', 'instituteEnrollment', 'auditLog', 'instituteCourse', 'instituteCourseCategory', 'instructorProfile', 'student', 'branch'] as const) await (prisma as any)[m].deleteMany({ where: { tenantId } });
    await prisma.organization.deleteMany({ where: { id: tenantId } });
    await prisma.user.deleteMany({ where: { id: { in: [ownerId, teacherId] } } });
  });

  it('registers a face only with consent, encrypted, and never for two students', async () => {
    await expect(svc.register(user(), asha, { frames: frames.slice(1) })).rejects.toThrow(/agree/);
    await expect(svc.register(user(), asha, { frames: ['<svg>', 'a', 'b'], consent: true })).rejects.toThrow(/photos again/);
    await expect(svc.register(user({ activeTenantId: 'another-studio' }), asha, { frames: frames.slice(1), consent: true })).rejects.toThrow(/not found/);
    await expect(svc.register(user({ activeRole: 'RECEPTIONIST', allBranches: false, allowedBranchIds: [otherBranch] }), asha, { frames: frames.slice(1), consent: true })).rejects.toThrow(/not found/);
    await register(asha, 0); await register(ravi, 1); await register(tara, 2);
    await expect(register(ravi, 0)).rejects.toThrow(/already registered for Asha/);
    const row = await prisma.studentFace.findUniqueOrThrow({ where: { studentId: asha } });
    expect(Object.keys(row.encrypted as object).sort()).toEqual(['ciphertext', 'iv', 'keyVersion', 'tag']);
    expect(await prisma.studentConsent.count({ where: { studentId: asha, consentType: 'FACE_ATTENDANCE', isAgreed: true } })).toBe(1);
    expect((await svc.overview(user())).students.map((s) => !!s.registeredAt)).toEqual([true, true, true]);
    expect((await svc.overview(teacher())).students).toEqual([]);
  });

  it('marks an enrolled student present once, only at class time and only at this branch', async () => {
    expect((await look(0, at('05:29'))).classes).toEqual([]);
    expect((await look(0, at('05:50'), user(), { branchId: otherBranch })).classes).toEqual([]);
    expect(await look(0, at('05:50'))).toMatchObject({ result: 'RECOGNISED', name: 'Asha', classes: [{ title: 'Hatha', outcome: 'MARKED', status: 'PRESENT' }] });
    expect((await look(0, at('05:51'))).classes).toMatchObject([{ outcome: 'ALREADY', status: 'PRESENT' }]);
    expect(await prisma.sessionAttendance.findMany({ where: { tenantId }, select: { sessionInstanceId: true, studentId: true, status: true, source: true } })).toEqual([{ sessionInstanceId: sessionId, studentId: asha, status: 'PRESENT', source: 'FACE' }]);
  });

  it('marks the second half of a class late and never changes a teacher mark', async () => {
    expect((await look(1, at('06:40'))).classes).toMatchObject([{ outcome: 'MARKED', status: 'LATE' }]);
    await prisma.sessionAttendance.updateMany({ where: { studentId: ravi }, data: { status: 'ABSENT', source: 'ROSTER' } });
    expect((await look(1, at('06:05'))).classes).toMatchObject([{ outcome: 'ALREADY', status: 'ABSENT' }]);
    expect((await prisma.sessionAttendance.findFirstOrThrow({ where: { studentId: ravi } })).status).toBe('ABSENT');
  });

  it('marks nobody for a photo, an unknown face or a class of another teacher', async () => {
    const before = await prisma.sessionAttendance.count({ where: { tenantId } });
    engine.scan.mockResolvedValueOnce({ verdict: 'SPOOF' });
    expect(await svc.scan(user(), body(), at('05:50'))).toEqual({ result: 'PHOTO' });
    engine.scan.mockResolvedValueOnce({ verdict: 'RETRY' });
    expect(await svc.scan(user(), body(), at('05:50'))).toEqual({ result: 'RETRY' });
    expect(await look(9, at('05:50'))).toEqual({ result: 'UNKNOWN' });
    expect((await look(0, at('05:50'), teacher())).classes).toEqual([]);
    await expect(svc.scan(user({ allBranches: false, activeRole: 'RECEPTIONIST', allowedBranchIds: [otherBranch] }), body())).rejects.toThrow(/unassigned branch/);
    await expect(svc.scan(user(), { ...body(), timestamps: [0, 0, 0, 0] })).rejects.toThrow(/photos again/);
    expect(await prisma.sessionAttendance.count({ where: { tenantId } })).toBe(before);
  });

  it('gives a YTTC trainee the hours of the class of the right course day', async () => {
    const minutes = async () => (await prisma.instituteEnrollment.findUniqueOrThrow({ where: { id: enrollmentId } })).trainingMinutes;
    expect((await look(2, at('05:50'))).classes).toMatchObject([{ title: 'Asana 1 (day 1)', outcome: 'MARKED' }]);
    expect((await look(2, at('08:45'))).classes).toMatchObject([{ title: 'Anatomy 1 (day 1)', outcome: 'MARKED' }]);
    expect((await look(2, at('09:05'))).classes).toMatchObject([{ outcome: 'ALREADY' }]);
    expect(await minutes()).toBe(120);
    expect((await look(2, at('05:50', '2026-12-27'))).classes).toEqual([]); // Sunday
    expect((await look(2, at('05:50', '2026-12-24'))).classes).toMatchObject([{ title: 'Asana 2 (day 2)', outcome: 'MARKED' }]);
    expect(await minutes()).toBe(180);
    expect((await look(2, at('05:50', '2026-12-25'))).classes).toEqual([]); // no day left
  });

  it('marks registered students absent after the class, only when the camera ran for all of it', async () => {
    const day = '2026-12-29', created = at('00:00', '2026-12-02');
    await prisma.cameraRun.deleteMany({ where: { tenantId } });
    await prisma.batchEnrollment.updateMany({ where: { tenantId }, data: { createdAt: created } });
    await prisma.studentFace.updateMany({ where: { tenantId }, data: { createdAt: created } });
    const noFace = (await prisma.student.create({ data: { tenantId, homeBranchId: branchId, fullName: 'No Face', mobilePhone: `+9194${stamp.slice(-8)}`, status: 'ACTIVE', emergencyContactName: 'P', emergencyContactRelation: 'P', emergencyContactPhone: '+919900000003' } })).id;
    await prisma.batchEnrollment.create({ data: { tenantId, branchId, batchId, studentId: noFace, createdAt: created } });
    const session = async (from: string, to: string) => (await prisma.classSessionInstance.create({ data: { tenantId, branchId, batchId, instructorId: ownerId, title: from, sessionDate: new Date(`${day}T00:00:00Z`), startTimestamp: at(from, day), endTimestamp: at(to, day) } })).id;
    const first = await session('06:00', '07:00'), second = await session('10:00', '11:00');
    const marks = (id: string) => prisma.sessionAttendance.findMany({ where: { sessionInstanceId: id }, select: { studentId: true, status: true, source: true }, orderBy: { status: 'asc' } });
    const empty = async (hhmm: string) => { engine.scan.mockResolvedValueOnce({ verdict: 'NO_FACE' }); await svc.scan(user(), body(), at(hhmm, day)); };
    for (const t of ['05:45', '05:54', '06:03', '06:12', '06:21', '06:30']) await empty(t);
    await look(0, at('06:39', day)); // Asha comes in the second half
    for (const t of ['06:48', '06:57']) await empty(t);
    await svc.markUnseen(at('06:59', day));
    expect(await marks(first)).toEqual([{ studentId: asha, status: 'LATE', source: 'FACE' }]);
    await svc.markUnseen(at('07:01', day)); await svc.markUnseen(at('07:03', day));
    expect(await marks(first)).toHaveLength(2);
    expect(await marks(first)).toContainEqual({ studentId: ravi, status: 'ABSENT', source: 'FACE' });
    // The camera was off for most of the second class.
    await empty('09:45'); await empty('10:55');
    await svc.markUnseen(at('11:01', day));
    expect(await marks(second)).toEqual([]);
  });

  it('marks a YTTC trainee absent only when the class was held, and not one who came late', async () => {
    const day = '2026-12-30', created = at('00:00', '2026-12-02');
    await prisma.cameraRun.deleteMany({ where: { tenantId } });
    const { courseId } = await prisma.instituteEnrollment.findUniqueOrThrow({ where: { id: enrollmentId } });
    for (const startTime of ['06:00', '08:00']) await prisma.courseLesson.create({ data: { tenantId, courseId, dayNumber: 3, startTime, title: `D3 ${startTime}`, kind: 'THEORY', minutes: 60 } });
    const enroll = async (studentId: string) => (await prisma.instituteEnrollment.create({ data: { tenantId, courseId, studentId, status: 'ACTIVE', trainingMinutes: 0, attendancePercent: 0, createdAt: created } })).id;
    const a = await enroll(asha), r = await enroll(ravi);
    await prisma.studentFace.updateMany({ where: { tenantId }, data: { createdAt: created } });
    const ran = () => prisma.cameraRun.create({ data: { tenantId, branchId, startedAt: at('05:30', day), lastSeenAt: at('09:00', day) } });
    await ran();
    await svc.markUnseen(at('07:01', day));
    const marks = async (id: string) => (await prisma.courseLessonProgress.findMany({ where: { enrollmentId: id, lesson: { dayNumber: 3 } }, select: { attendance: true }, orderBy: { lesson: { startTime: 'asc' } } })).map((x) => x.attendance);
    expect(await marks(a)).toEqual([]); // nobody came: perhaps a holiday
    await look(2, at('05:55', day)); // Tara
    expect((await look(1, at('06:45', day))).classes).toMatchObject([{ outcome: 'TOO_LATE' }]); // Ravi
    await ran();
    await svc.markUnseen(at('07:01', day));
    expect([await marks(enrollmentId), await marks(a), await marks(r)]).toEqual([['PRESENT'], ['ABSENT'], [null]]);
    expect(await prisma.instituteEnrollment.findUniqueOrThrow({ where: { id: a } })).toMatchObject({ trainingMinutes: 0, attendancePercent: 0 });
  });

  it('forgets a face on request', async () => {
    await svc.remove(user(), asha);
    expect(await prisma.studentFace.count({ where: { studentId: asha } })).toBe(0);
    expect(await prisma.studentConsent.count({ where: { studentId: asha, isAgreed: true } })).toBe(0);
    expect(await look(0, at('05:50'))).toEqual({ result: 'UNKNOWN' });
  });
});
