import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '@yogaos/database';
import { AuditService } from '../src/common/services/audit.service.js';
import { CryptoService } from '../src/common/services/crypto.service.js';
import { SessionAttendanceService } from '../src/modules/classes/session-attendance.service.js';
import { FaceAttendanceService } from '../src/modules/face-attendance/face-attendance.service.js';
import { CourseSyllabusService } from '../src/modules/institute/course-syllabus.service.js';
import { PayrollService } from '../src/modules/payroll/payroll.service.js';
import { TeacherAttendanceService } from '../src/modules/teacher-attendance/teacher-attendance.service.js';

const face = (axis: number, mix = 0) => { const v = Array<number>(512).fill(0); v[axis] = Math.sqrt(1 - mix * mix); v[511] = mix; return v; };

describe('teacher attendance by camera and payroll', () => {
  const stamp = `${Date.now()}`, crypto = new CryptoService(), audit = new AuditService(), syllabus = new CourseSyllabusService(crypto);
  const engine = { modelId: 'test-model', installed: () => true, enroll: vi.fn(), scan: vi.fn() };
  const teachers = new TeacherAttendanceService(syllabus, audit), payroll = new PayrollService(audit, {} as any, {} as any);
  const svc = new FaceAttendanceService(engine as any, crypto, audit, new SessionAttendanceService({} as any, audit), syllabus, teachers);
  let tenantId = '', branchId = '', ownerId = '', perClass = '', salaried = '', trainee = '', studentId = '';
  const users: string[] = [];
  const user = (over = {}) => ({ id: ownerId, activeTenantId: tenantId, activeRole: 'OWNER', allBranches: true, effectivePermissions: [], ...over }) as any;
  // November 2026 has 30 days; the 4th is a Wednesday.
  const at = (hhmm: string, day = '2026-11-04') => new Date(`${day}T${hhmm}:00+05:30`);
  const period = { from: '2026-11-01T00:00:00.000Z', to: '2026-11-30T23:59:59.999Z' };
  const frames = Array<string>(4).fill('QUJD');
  const look = (axis: number, now: Date, by = user()) => { engine.scan.mockResolvedValueOnce({ verdict: 'LIVE', vector: face(axis, 0.2) }); return svc.scan(by, { branchId, frames, timestamps: [0, 1, 2, 3] }, now) as Promise<any>; };
  const register = (id: string, axis: number, by = user()) => { engine.enroll.mockResolvedValueOnce([face(axis), face(axis, 0.1)]); return svc.registerStaff(by, id, { frames: frames.slice(1), consent: true }); };
  const session = async (instructorId: string, day: string, from: string, to: string, over = {}) => (await prisma.classSessionInstance.create({ data: { tenantId, branchId, instructorId, title: `${day} ${from}`, sessionDate: new Date(`${day}T00:00:00Z`), startTimestamp: at(from, day), endTimestamp: at(to, day), ...over } })).id;
  const pay = async (id: string) => (await payroll.getOverview(tenantId, period.from, period.to)).teachers.find((t) => t.instructorId === id)!;
  const status = async (id: string) => (await prisma.teacherAttendance.findFirst({ where: { sessionInstanceId: id } }))?.status ?? null;
  const cameraOn = (day: string, from: string, to: string, teacherId: string | null = null) => prisma.cameraRun.create({ data: { tenantId, branchId, teacherId, startedAt: at(from, day), lastSeenAt: at(to, day) } });

  beforeAll(async () => {
    tenantId = (await prisma.organization.create({ data: { name: `TP ${stamp}`, slug: `tp-${stamp}`, timezone: 'Asia/Kolkata' } })).id;
    const mk = async (fullName: string, role: 'OWNER' | 'INSTRUCTOR') => {
      const u = await prisma.user.create({ data: { email: `${fullName.toLowerCase()}.${stamp}@example.test`, fullName } });
      users.push(u.id);
      await prisma.organizationMember.create({ data: { tenantId, userId: u.id, role, status: 'ACTIVE', allBranches: true } });
      return u.id;
    };
    ownerId = await mk('Owner', 'OWNER'); perClass = await mk('Perclass', 'INSTRUCTOR'); salaried = await mk('Salaried', 'INSTRUCTOR');
    await prisma.instructorProfile.create({ data: { tenantId, userId: perClass, displayName: 'P', payModel: 'PER_SESSION', perSessionRate: 500 } });
    const profile = await prisma.instructorProfile.create({ data: { tenantId, userId: salaried, displayName: 'S', payModel: 'FIXED_MONTHLY', monthlySalary: 30000 } });
    branchId = (await prisma.branch.create({ data: { tenantId, name: 'B', slug: `tp-b-${stamp}`, streetAddress: '1', city: 'Pune', state: 'MH', stateCode: '27', postalCode: '411001', phone: '9800000004', email: `tpb.${stamp}@example.test` } })).id;
    const student = (fullName: string, d: string) => prisma.student.create({ data: { tenantId, homeBranchId: branchId, fullName, mobilePhone: `+91${d}${stamp.slice(-8)}`, status: 'ACTIVE', emergencyContactName: 'P', emergencyContactRelation: 'P', emergencyContactPhone: '+919900000003' } });
    trainee = (await student('Trainee', '91')).id; studentId = (await student('Perclass', '92')).id;
    const categoryId = (await prisma.instituteCourseCategory.create({ data: { tenantId, name: 'T' } })).id;
    const courseId = (await prisma.instituteCourse.create({ data: { tenantId, categoryId, kind: 'YTTC', status: 'OPEN', name: 'YTTC', hours: 200, durationDays: 30, capacity: 10, syllabus: 'S', feeMinor: 0, requiredAttendance: 75, passPercent: 60, instructorId: profile.id } })).id;
    for (const [dayNumber, startTime] of [[1, '15:00'], [2, '15:00']] as const) await prisma.courseLesson.create({ data: { tenantId, courseId, dayNumber, startTime, title: `Day ${dayNumber}`, kind: 'THEORY', minutes: 60 } });
    await prisma.instituteEnrollment.create({ data: { tenantId, courseId, studentId: trainee, status: 'ACTIVE', trainingMinutes: 0, attendancePercent: 0 } });
  });

  afterAll(async () => {
    for (const m of ['classSessionInstance', 'instituteEnrollment', 'teacherPayout', 'auditLog', 'instituteCourse', 'instituteCourseCategory', 'instructorProfile', 'student', 'branch', 'organizationMember'] as const) await (prisma as any)[m].deleteMany({ where: { tenantId } });
    await prisma.organization.deleteMany({ where: { id: tenantId } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  });

  it('registers one face per teacher, and the same person may also be a student', async () => {
    await register(perClass, 0); await register(salaried, 1);
    await expect(register(ownerId, 0)).rejects.toThrow(/already registered for Perclass/);
    await expect(svc.registerStaff(user(), trainee, { frames: frames.slice(1), consent: true })).rejects.toThrow(/Teacher not found/);
    engine.enroll.mockResolvedValueOnce([face(0)]);
    await expect(svc.register(user(), trainee, { frames: frames.slice(1), consent: true })).rejects.toThrow(/already registered/);
    engine.enroll.mockResolvedValueOnce([face(0)]);
    await svc.register(user(), studentId, { frames: frames.slice(1), consent: true });
    expect((await svc.overview(user({ activeRole: 'RECEPTIONIST' }))).staff).toEqual([]);
    expect((await svc.overview(user())).staff.filter((s) => s.registeredAt)).toHaveLength(2);
    await prisma.staffFace.updateMany({ where: { tenantId }, data: { createdAt: at('00:00', '2026-10-01') } });
  });

  it('marks the class and the ones right after it, late after 10 minutes, and never from a teacher login', async () => {
    const a = await session(perClass, '2026-11-04', '06:00', '07:00'), b = await session(perClass, '2026-11-04', '07:15', '08:15'), evening = await session(perClass, '2026-11-04', '18:00', '19:00');
    expect(await look(0, at('05:50'), user({ id: perClass, activeRole: 'INSTRUCTOR' }))).toMatchObject({ teacher: true, teacherLogin: true, classes: [] });
    expect((await look(0, at('04:59'))).classes).toEqual([]);
    expect((await look(0, at('05:20'))).classes).toMatchObject([{ status: 'PRESENT', outcome: 'MARKED' }, { status: 'PRESENT', outcome: 'MARKED' }]);
    expect((await look(0, at('05:21'))).classes).toMatchObject([{ outcome: 'ALREADY' }, { outcome: 'ALREADY' }]);
    expect((await look(0, at('18:15'))).classes).toMatchObject([{ status: 'LATE' }]);
    expect([await status(a), await status(b), await status(evening)]).toEqual(['PRESENT', 'PRESENT', 'LATE']);
    expect(await pay(perClass)).toMatchObject({ estimatedPayAmount: 1500, absentClasses: 0, lateClasses: 1, attendanceCut: 0, unmarkedClasses: 0 });
  });

  it('cuts absent classes from pay per class, and only when the studio camera covered them', async () => {
    const day = '2026-11-05', missed = await session(perClass, day, '06:00', '07:00'), dark = await session(perClass, day, '12:00', '13:00'), other = await session(ownerId, day, '06:00', '07:00');
    await session(perClass, day, '06:00', '07:00', { deliveryMode: 'ONLINE' });
    await cameraOn(day, '11:00', '14:00', perClass); // run by the teacher: proves nothing about teachers
    await svc.markUnseen(at('07:01', day)); expect(await status(missed)).toBeNull();
    await cameraOn(day, '05:40', '08:00');
    await svc.markUnseen(at('06:59', day)); expect(await status(missed)).toBeNull();
    await svc.markUnseen(at('13:01', day));
    expect([await status(missed), await status(dark), await status(other)]).toEqual(['ABSENT', null, null]);
    expect(await pay(perClass)).toMatchObject({ periodCompletedSessions: 6, estimatedPayAmount: 2500, absentClasses: 1, attendanceCut: 500, unmarkedClasses: 1 });
  });

  it('cuts a day of the month from a salary and part of a day for part of the classes', async () => {
    const a = await session(salaried, '2026-11-10', '06:00', '07:00'), b = await session(salaried, '2026-11-10', '09:00', '10:00');
    const mark = (id: string, s: string, by = user()) => teachers.setStatus(by, { teacherId: salaried, key: `session:${id}`, status: s });
    await mark(a, 'ABSENT');
    expect(await pay(salaried)).toMatchObject({ estimatedPayAmount: 29500, attendanceCut: 500 });
    await mark(b, 'ABSENT');
    expect(await pay(salaried)).toMatchObject({ estimatedPayAmount: 29000, attendanceCut: 1000 });
    await mark(b, 'LEAVE'); await mark(a, 'LEAVE');
    expect(await pay(salaried)).toMatchObject({ estimatedPayAmount: 30000, leaveClasses: 2 });
    await mark(a, 'ABSENT'); await mark(b, 'PRESENT');
    await expect(mark(a, 'HOLIDAY')).rejects.toThrow(/Choose/);
    await expect(mark(a, 'PRESENT', user({ id: salaried, activeRole: 'MANAGER' }))).rejects.toThrow(/only by the owner/);
    await expect(mark(a, 'PRESENT', user({ activeTenantId: 'another-studio' }))).rejects.toThrow();
  });

  it('pays a YTTC class only when it was held, and marks the teacher absent when it was held without them', async () => {
    const extra = async () => (await pay(salaried)).periodCompletedSessions;
    const before = await extra(), monday = '2026-11-16', tuesday = '2026-11-17';
    expect((await look(1, at('14:50', monday))).classes).toMatchObject([{ title: 'Day 1 (YTTC day 1)', status: 'PRESENT' }]);
    const row = async (d: string) => (await teachers.report(user(), period.from, period.to)).teachers.find((t) => t.teacherId === salaried)!.classes.find((c) => c.key.endsWith(d));
    expect(await row(monday)).toMatchObject({ status: 'PRESENT', paid: false });
    engine.enroll.mockResolvedValueOnce([face(3)]);
    await svc.register(user(), trainee, { frames: frames.slice(1), consent: true });
    await look(3, at('14:55', monday));
    expect(await row(monday)).toMatchObject({ status: 'PRESENT', paid: true });
    expect(await extra()).toBe(before + 1);
    await cameraOn(tuesday, '14:30', '16:30'); await look(3, at('14:55', tuesday));
    await prisma.cameraRun.updateMany({ where: { tenantId, startedAt: at('14:30', tuesday) }, data: { lastSeenAt: at('16:30', tuesday) } });
    await svc.markUnseen(at('16:01', tuesday));
    expect(await row(tuesday)).toMatchObject({ status: 'ABSENT', paid: false });
    expect(await pay(salaried)).toMatchObject({ absentClasses: 2, attendanceCut: 1500 });
  });

  it('writes the cut into the payslip', async () => {
    const slip = await payroll.createTeacherPayout(tenantId, { instructorId: perClass, periodStart: period.from, periodEnd: period.to, notes: 'Nov' }, ownerId);
    expect(slip).toMatchObject({ sessionsCount: 5, baseAmount: 2500, netAmount: 2500, notes: 'Attendance: 1 absent, ₹500 not paid. Nov' });
  });
});
