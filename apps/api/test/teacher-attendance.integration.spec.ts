import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MemberStatus, UserRole, prisma } from '@yogaos/database';
import { AuditService } from '../src/common/services/audit.service.js';
import { ConflictValidationService } from '../src/modules/classes/conflict-validation.service.js';
import { SessionsService } from '../src/modules/classes/sessions.service.js';
import { SessionAttendanceService } from '../src/modules/classes/session-attendance.service.js';

/** Teachers take attendance for every class of their assigned batches, and only those. Real database. */
describe('Teacher attendance for assigned batches', () => {
  const stamp = Date.now();
  const audit = new AuditService();
  const svc = new SessionAttendanceService(new SessionsService(new ConflictValidationService(), audit), audit);
  let tenantId = '';
  const users: string[] = [];
  let teacher = '';
  let substitute = '';
  let otherTeacher = '';
  let batchId = '';
  let subSessionId = '';
  let studentId = '';
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const scopeFor = (id: string) => ({ allBranches: true, allowedBranchIds: [], instructorId: id });

  beforeAll(async () => {
    tenantId = (await prisma.organization.create({ data: { name: `Att ${stamp}`, slug: `att-${stamp}`, timezone: 'Asia/Kolkata' } })).id;
    const mkUser = async (n: string) => {
      const u = await prisma.user.create({ data: { fullName: n, email: `${n.toLowerCase().replace(/\s/g, '')}.${stamp}@example.test` } });
      users.push(u.id);
      await prisma.organizationMember.create({ data: { tenantId, userId: u.id, role: UserRole.INSTRUCTOR, status: MemberStatus.ACTIVE } });
      return u.id;
    };
    teacher = await mkUser('Batch Teacher');
    substitute = await mkUser('Sub Teacher');
    otherTeacher = await mkUser('Other Teacher');
    const branchId = (await prisma.branch.create({ data: { tenantId, name: 'B', slug: `att-b-${stamp}`, streetAddress: '1', city: 'Pune', state: 'MH', stateCode: '27', postalCode: '411001', phone: '9800000002', email: `att.${stamp}@example.test` } })).id;
    batchId = (await prisma.classBatch.create({ data: { tenantId, branchId, name: 'Morning', status: 'ACTIVE', startDate: new Date(`${today}T00:00:00Z`), instructorId: teacher, batchModelVersion: 2 } })).id;
    studentId = (await prisma.student.create({ data: { tenantId, homeBranchId: branchId, fullName: 'Asha', mobilePhone: `+9196${String(stamp).slice(-8)}`, emergencyContactName: 'M', emergencyContactPhone: '9811100003', emergencyContactRelation: 'mother', status: 'ACTIVE' } })).id;
    await prisma.batchEnrollment.create({ data: { tenantId, branchId, batchId, studentId, status: 'ACTIVE', startDate: new Date(`${today}T00:00:00Z`) } });
    const start = new Date(Date.now() - 2 * 3600_000);
    // A class the substitute taught: the session's own teacher is not the batch teacher.
    subSessionId = (await prisma.classSessionInstance.create({ data: { tenantId, batchId, branchId, instructorId: substitute, sessionDate: new Date(`${today}T00:00:00Z`), startTimestamp: start, endTimestamp: new Date(start.getTime() + 3600_000), status: 'IN_PROGRESS', deliveryMode: 'OFFLINE' } })).id;
  });

  afterAll(async () => {
    await prisma.auditLog.deleteMany({ where: { tenantId } });
    await prisma.sessionAttendance.deleteMany({ where: { tenantId } });
    await prisma.classSessionInstance.deleteMany({ where: { tenantId } });
    await prisma.batchEnrollment.deleteMany({ where: { tenantId } });
    await prisma.classBatch.deleteMany({ where: { tenantId } });
    await prisma.student.deleteMany({ where: { tenantId } });
    await prisma.branch.deleteMany({ where: { tenantId } });
    await prisma.organizationMember.deleteMany({ where: { tenantId } });
    await prisma.organization.deleteMany({ where: { id: tenantId } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  });

  it('lists the batch teacher\'s classes with students to mark', async () => {
    const rows = await svc.myAttendanceClasses(tenantId, scopeFor(teacher));
    expect(rows.map((r) => r.sessionId)).toEqual([subSessionId]);
    expect(rows[0]).toMatchObject({ isToday: true, totalStudents: 1, unmarked: 1, present: 0 });
    expect(await svc.myAttendanceClasses(tenantId, scopeFor(otherTeacher))).toEqual([]);
  });

  it('lets the batch teacher mark a class a substitute taught', async () => {
    const roster = await svc.getSessionRoster(tenantId, subSessionId, scopeFor(teacher));
    expect(roster.eligibleStudents.map((s) => s.studentId)).toEqual([studentId]);
    await svc.bulkMarkAttendance(tenantId, subSessionId, { records: [{ studentId, status: 'PRESENT' }] }, teacher, scopeFor(teacher));
    const rows = await svc.myAttendanceClasses(tenantId, scopeFor(teacher));
    expect(rows[0]).toMatchObject({ present: 1, unmarked: 0 });
  });

  it('still lets the session teacher mark, and blocks teachers of other batches', async () => {
    await svc.bulkMarkAttendance(tenantId, subSessionId, { records: [{ studentId, status: 'ABSENT' }] }, substitute, scopeFor(substitute));
    await expect(svc.getSessionRoster(tenantId, subSessionId, scopeFor(otherTeacher))).rejects.toThrow(/another instructor/i);
    await expect(svc.bulkMarkAttendance(tenantId, subSessionId, { records: [{ studentId, status: 'PRESENT' }] }, otherTeacher, scopeFor(otherTeacher))).rejects.toThrow(/another instructor/i);
  });
});
