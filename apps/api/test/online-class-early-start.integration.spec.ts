import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ParticipantInfo_State, TrackSource } from 'livekit-server-sdk';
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
  const teacherMark = async (id: string) => (await prisma.teacherAttendance.findFirst({ where: { sessionInstanceId: id } }))?.status;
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
    for (const model of ['auditLog', 'sessionAttendance', 'teacherAttendance', 'classSessionInstance', 'batchEnrollment', 'classBatch', 'studentPortalSession', 'student', 'branch'] as const) await (prisma[model] as any).deleteMany({ where: { tenantId } });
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
    (classroom as any).rooms = { listRooms: async () => [cls.id, other.id].map((id) => ({ name: `yogaos-class-${id}` })), listParticipants: async () => [], deleteRoom };
    await classroom.closeEndedRooms();
    expect(deleteRoom.mock.calls).toEqual([[`yogaos-class-${other.id}`]]);
  });

  it('marks who joins present, and late after 10 minutes, also when the class is started on an earlier day', async () => {
    const later = await addClass(2 * day);
    await expect(attendance.recordVerifiedJoin(tenantId, later.id, studentId)).rejects.toThrow(/unavailable/i);
    await start(later.id);
    const inTime = await addClass(-9 * 60_000), late = await addClass(-11 * 60_000);
    for (const c of [later, inTime, late]) expect(await attendance.recordVerifiedJoin(tenantId, c.id, studentId)).toEqual({ recorded: true });
    expect([await markOf(later.id), await markOf(inTime.id), await markOf(late.id)]).toEqual(['PRESENT', 'PRESENT', 'LATE']);
  });

  /** Runs the video server's list of connected people through the service, minute by minute. */
  const run = async (id: string, startAt: number, minutes: number, inRoom: Record<string, [number, number][]>) => {
    const classroom = new OnlineClassroomService(crypto);
    let minute = 0;
    (classroom as any).rooms = {
      listRooms: async () => [{ name: `yogaos-class-${id}` }], deleteRoom: vi.fn(),
      listParticipants: async () => Object.entries(inRoom).flatMap(([identity, stays]) => stays.filter(([from, to]) => from <= minute && minute < to)
        .map(([from]) => ({ identity, state: ParticipantInfo_State.ACTIVE, joinedAt: 0n, joinedAtMs: BigInt(startAt + from * 60_000) }))),
    };
    for (; minute <= minutes; minute++) await classroom.closeEndedRooms(new Date(startAt + minute * 60_000));
  };

  it('lets the teacher mute, ask to unmute, take out and let back in', async () => {
    const cls = await addClass(-5 * 60_000), room = `yogaos-class-${cls.id}`, me = `enrolled-student-${studentId}`, teacher = `staff-${teacherId}`, mine = { allBranches: true, allowedBranchIds: [], instructorId: teacherId };
    const person = (identity: string, muted: boolean) => ({ identity, state: ParticipantInfo_State.ACTIVE, joinedAt: 0n, joinedAtMs: BigInt(Date.now() - 60_000), tracks: [{ sid: `mic-${identity}`, source: TrackSource.MICROPHONE, muted }, { sid: `cam-${identity}`, source: TrackSource.CAMERA, muted: false }] });
    let people = [person(teacher, false), person(me, false)];
    const rooms = {
      listRooms: async () => [{ name: room }], deleteRoom: vi.fn(), listParticipants: async () => people, mutePublishedTrack: vi.fn(), sendData: vi.fn().mockResolvedValue(undefined), removeParticipant: vi.fn().mockResolvedValue(undefined),
      getParticipant: async (_: string, identity: string) => { const p = people.find((x) => x.identity === identity); if (!p) throw new Error('not found'); return p; },
    };
    const classroom = new OnlineClassroomService(crypto);
    Object.assign(classroom as any, { rooms, config: { serverUrl: 'http://x', publicUrl: 'ws://x', key: 'k', secret: 's'.repeat(32) } });
    const act = (action: any, identity?: string, scope = mine) => classroom.moderate(tenantId, cls.id, teacherId, scope, { action, identity } as any);
    const told = () => rooms.sendData.mock.calls.map((c) => [new TextDecoder().decode(c[1]), c[3].destinationIdentities, c[3].topic]);
    const join = () => classroom.issueEnrolledStudentAccess(tenantId, studentId, 'Riya', cls.id);

    await expect(act('MUTE', me, { ...mine, instructorId: 'somebody-else' })).rejects.toThrow('another instructor');
    await act('MUTE_ALL'); await act('MUTE', me);
    expect(rooms.mutePublishedTrack.mock.calls).toEqual([[room, me, `mic-${me}`, true], [room, me, `mic-${me}`, true]]);
    people = [person(teacher, false), person(me, true)];
    await act('MUTE', me); await act('ASK_UNMUTE', me);
    // The server never opens a mic by itself.
    expect(rooms.mutePublishedTrack).toHaveBeenCalledTimes(2);
    expect(told()).toEqual([['MUTED', [me], 'yogaos-class'], ['MUTED', [me], 'yogaos-class'], ['ASK_UNMUTE', [me], 'yogaos-class']]);

    expect((await join()).token).toBeTruthy();
    expect(await act('REMOVE', me)).toEqual([{ identity: me, name: 'Riya' }]);
    expect(rooms.removeParticipant.mock.calls).toEqual([[room, me]]);
    await expect(join()).rejects.toThrow('let you back in');
    // Back on an old pass: out again, and no time is counted.
    const time = () => prisma.onlinePresence.findFirstOrThrow({ where: { sessionInstanceId: cls.id, identity: me } }), before = await time();
    await classroom.closeEndedRooms(new Date(Date.now() + 60_000));
    expect(rooms.removeParticipant).toHaveBeenCalledTimes(2);
    expect((await time()).activeMs).toBe(before.activeMs);
    people = [person(teacher, false)];
    await expect(act('MUTE', me)).rejects.toThrow('not in the class');
    expect(await act('ALLOW', me)).toEqual([]);
    expect((await join()).token).toBeTruthy();
  });

  it('adds up every stay: under a quarter of the class is absent, for students and the teacher', async () => {
    const hour = await addClass(-60 * 60_000), at = hour.startTimestamp.getTime(), after = new Date(hour.endTimestamp.getTime() + 1000);
    await start(hour.id);
    const me = `enrolled-student-${studentId}`, teacher = `staff-${teacherId}`;
    // 5 + 4 minutes over two joins are not enough for a class of 60.
    await run(hour.id, at, 40, { [teacher]: [[0, 60]], [me]: [[1, 7], [20, 25]] });
    const row = await prisma.onlinePresence.findFirstOrThrow({ where: { sessionInstanceId: hour.id, identity: me } });
    expect([row.joins, Math.round(row.activeMs / 60_000)]).toEqual([2, 9]);
    await attendance.settleOnlineClasses(new Date(at + 40 * 60_000));
    expect(await markOf(hour.id)).toBe('PRESENT'); // while the class runs
    await run(hour.id, at + 41 * 60_000, 18, { [teacher]: [[-41, 60]] });
    await attendance.settleOnlineClasses(after);
    expect(await markOf(hour.id)).toBe('ABSENT');
    const mine = (await portal.getV2Dashboard(token)).pastSessions?.find((x) => x.id === hour.id);
    expect(mine).toMatchObject({ attendanceStatus: 'MISSED', onlineTime: { seconds: 540, joins: 2, classSeconds: 3600 } });
    expect(await teacherMark(hour.id)).toBe('PRESENT');
    // A person's own correction stays.
    await prisma.sessionAttendance.updateMany({ where: { sessionInstanceId: hour.id, studentId }, data: { status: 'PRESENT', recordedByUserId: teacherId } });
    await attendance.settleOnlineClasses(after);
    expect(await markOf(hour.id)).toBe('PRESENT');
  });

  it('measures a class the teacher ends early by how long it ran, and the teacher by the planned time', async () => {
    const short = await addClass(-30 * 60_000), at = short.startTimestamp.getTime();
    await run(short.id, at, 10, { [`staff-${teacherId}`]: [[0, 60]], [`enrolled-student-${studentId}`]: [[2, 60]] });
    await prisma.classSessionInstance.update({ where: { id: short.id }, data: { status: 'COMPLETED' } });
    await attendance.settleOnlineClasses(new Date());
    expect([await markOf(short.id), await teacherMark(short.id)]).toEqual(['PRESENT', 'ABSENT']);
  });

  it('marks who never joined absent only when the class was held, and leaves hybrid classes to the studio', async () => {
    const [held, empty, hybrid] = [await addClass(-60 * 60_000), await addClass(-60 * 60_000), await addClass(-60 * 60_000)];
    await prisma.classSessionInstance.update({ where: { id: hybrid.id }, data: { deliveryMode: 'HYBRID' } });
    for (const c of [held, hybrid]) await run(c.id, c.startTimestamp.getTime(), 59, { [`staff-${teacherId}`]: [[0, 60]] });
    await run(empty.id, empty.startTimestamp.getTime(), 59, { 'enrolled-student-someone': [[0, 60]] });
    await attendance.settleOnlineClasses(new Date(held.endTimestamp.getTime() + 1000));
    expect([await markOf(held.id), await markOf(empty.id), await markOf(hybrid.id)]).toEqual(['ABSENT', undefined, undefined]);
    expect([await teacherMark(held.id), await teacherMark(empty.id)]).toEqual(['PRESENT', 'ABSENT']);
  });
});
