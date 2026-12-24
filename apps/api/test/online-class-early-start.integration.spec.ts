import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ParticipantInfo_State } from 'livekit-server-sdk';
import { prisma } from '@yogaos/database';
import { AuditService } from '../src/common/services/audit.service.js';
import { CryptoService } from '../src/common/services/crypto.service.js';
import { OnlineClassroomService } from '../src/modules/bookings/online-classroom.service.js';
import { localDay } from '../src/modules/classes/batch-fees.service.js';
import { SessionAttendanceService } from '../src/modules/classes/session-attendance.service.js';
import { StudentPortalService } from '../src/modules/students/student-portal.service.js';

/** The teacher presses Start Class before the scheduled time: the video room opens right then. */
describe('Online class started early', () => {
  const crypto = new CryptoService();
  const audit = new AuditService();
  const portal = new StudentPortalService(crypto, null as any, null as any, null as any, audit);
  const attendance = new SessionAttendanceService({} as any, audit);
  const stamp = `${Date.now()}`, token = `st_early_${stamp}`, day = 86_400_000;
  let tenantId = '', branchId = '', batchId = '', studentId = '', teacherId = '';

  const addClass = (startsInMs: number) => {
    const start = new Date(Date.now() + startsInMs);
    return prisma.classSessionInstance.create({ data: {
      tenantId, branchId, batchId, instructorId: teacherId, title: 'Online', capacity: 20, deliveryMode: 'ONLINE', status: 'SCHEDULED',
      sessionDate: new Date(`${localDay(start, 'Asia/Kolkata')}T00:00:00Z`), startTimestamp: start, endTimestamp: new Date(start.getTime() + 3600_000),
    } });
  };
  const start = (id: string) => prisma.classSessionInstance.update({ where: { id }, data: { status: 'IN_PROGRESS' } });
  const markOf = async (id: string) => (await prisma.sessionAttendance.findFirst({ where: { sessionInstanceId: id, studentId } }))?.status;
  const canJoin = async (id: string) => (await portal.getV2Dashboard(token)).upcomingSessions.find((s) => s.id === id)?.canJoinLive;

  beforeAll(async () => {
    tenantId = (await prisma.organization.create({ data: { name: `Early ${stamp}`, slug: `early-${stamp}`, timezone: 'Asia/Kolkata' } })).id;
    branchId = (await prisma.branch.create({ data: { tenantId, name: 'B', slug: `early-b-${stamp}`, streetAddress: '1', city: 'Pune', state: 'MH', stateCode: '27', postalCode: '411001', phone: '9800000003', email: `eb.${stamp}@example.test` } })).id;
    teacherId = (await prisma.user.create({ data: { email: `early.${stamp}@example.test`, fullName: 'Teacher' } })).id;
    studentId = (await prisma.student.create({ data: { tenantId, homeBranchId: branchId, fullName: 'Riya', mobilePhone: `+9195${stamp.slice(-8)}`, status: 'ACTIVE', emergencyContactName: '', emergencyContactRelation: '', emergencyContactPhone: '' } })).id;
    const since = new Date(Date.now() - 5 * day);
    batchId = (await prisma.classBatch.create({ data: { tenantId, branchId, name: 'Online', status: 'ACTIVE', deliveryMode: 'ONLINE', startDate: since } })).id;
    await prisma.batchEnrollment.create({ data: { tenantId, branchId, batchId, studentId, status: 'ACTIVE', startDate: since, createdAt: since } });
    await prisma.studentPortalSession.create({ data: { studentId, tenantId, tokenHash: crypto.hashToken(token), expiresAt: new Date(Date.now() + 3600_000), academyJourney: 'student' } });
  });

  afterAll(async () => {
    for (const model of ['auditLog', 'sessionAttendance', 'classSessionInstance', 'batchEnrollment', 'classBatch', 'studentPortalSession', 'student', 'branch'] as const) await (prisma[model] as any).deleteMany({ where: { tenantId } });
    await prisma.organization.deleteMany({ where: { id: tenantId } });
    await prisma.user.deleteMany({ where: { id: teacherId } });
  });

  it('gives students Join Class as soon as the teacher starts, and keeps the room open', async () => {
    const cls = await addClass(2 * day);
    expect(await canJoin(cls.id)).toBe(false);
    await start(cls.id);
    expect(await canJoin(cls.id)).toBe(true);

    const other = await addClass(3 * day);
    const deleteRoom = vi.fn().mockResolvedValue(undefined);
    const classroom = new OnlineClassroomService(crypto);
    (classroom as any).rooms = { listRooms: async () => [cls.id, other.id].map((id) => ({ name: `yogaos-class-${id}` })), deleteRoom };
    await classroom.closeEndedRooms();
    expect(deleteRoom.mock.calls).toEqual([[`yogaos-class-${other.id}`]]);
  });

  it('trying the room out on an earlier day is not attendance; joining on the day is', async () => {
    const later = await addClass(2 * day);
    await expect(attendance.recordVerifiedJoin(tenantId, later.id, studentId)).rejects.toThrow(/unavailable/i);
    await start(later.id);
    expect(await attendance.recordVerifiedJoin(tenantId, later.id, studentId)).toEqual({ recorded: false });
    const now = await addClass(-60_000);
    expect(await attendance.recordVerifiedJoin(tenantId, now.id, studentId)).toEqual({ recorded: true });
    expect(await markOf(now.id)).toBe('PRESENT');
  });

  it('marks who joins after 10 minutes late', async () => {
    const inTime = await addClass(-9 * 60_000), late = await addClass(-11 * 60_000);
    for (const c of [inTime, late]) await attendance.recordVerifiedJoin(tenantId, c.id, studentId);
    expect([await markOf(inTime.id), await markOf(late.id)]).toEqual(['PRESENT', 'LATE']);
  });

  it('marks who never joined absent after the class, only when the teacher was in the room', async () => {
    const [held, empty, corrected] = [await addClass(-50 * 60_000), await addClass(-50 * 60_000), await addClass(-50 * 60_000)];
    const classroom = new OnlineClassroomService(crypto);
    const room = (id: string) => `yogaos-class-${id}`;
    (classroom as any).rooms = {
      listRooms: async () => [held, empty, corrected].map((c) => ({ name: room(c.id) })), deleteRoom: vi.fn(),
      // Someone still connecting (video blocked) does not count as a teacher in the room.
      listParticipants: async (name: string) => [{ identity: 'staff-1', state: name === room(empty.id) ? ParticipantInfo_State.JOINING : ParticipantInfo_State.ACTIVE }],
    };
    await classroom.closeEndedRooms();
    await classroom.closeEndedRooms();
    expect(await prisma.auditLog.count({ where: { tenantId, action: 'ONLINE_CLASS_HELD' } })).toBe(2);
    await prisma.sessionAttendance.create({ data: { tenantId, sessionInstanceId: corrected.id, studentId, status: 'EXCUSED' } });

    await attendance.markNotJoined(new Date());
    expect(await markOf(held.id)).toBeUndefined(); // still running
    const after = new Date(Date.now() + 15 * 60_000);
    await attendance.markNotJoined(after);
    expect([await markOf(held.id), await markOf(empty.id), await markOf(corrected.id)]).toEqual(['ABSENT', undefined, 'EXCUSED']);
  });
});
