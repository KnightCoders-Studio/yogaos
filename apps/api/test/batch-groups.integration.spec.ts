import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@yogaos/database';
import { syncBatchGroups } from '../src/modules/chats/batch-groups.js';
import { ChatsService, type ChatActor } from '../src/modules/chats/chats.service.js';
import { CryptoService } from '../src/common/services/crypto.service.js';

/** The group every batch gets by itself, and chats between students of one batch, against the real database. */
describe('Batch groups and batchmates', () => {
  const stamp = `${Date.now()}`, crypto = new CryptoService(), chats = new ChatsService(crypto);
  let tenantId = '', branchId = '', morning = '', evening = '';
  const user: Record<string, string> = {}, id: Record<string, string> = {};
  const as = (name: string): ChatActor => (user[name] ? { tenantId, actorType: 'STAFF', actorId: user[name]!, displayName: name, roleLabel: name === 'Owner' ? 'Owner' : 'Teacher', staffRole: name === 'Owner' ? 'OWNER' : 'INSTRUCTOR' } : { tenantId, actorType: 'STUDENT', actorId: id[name]!, displayName: name, roleLabel: 'Student' });
  const group = async (batchId: string) => { const r = await prisma.chatRoom.findUnique({ where: { batchId }, include: { participants: true } }); return r && { id: r.id, name: r.name, people: r.participants.map((p) => p.displayName).sort(), admins: r.participants.filter((p) => p.isAdmin).map((p) => p.displayName).sort(), rows: r.participants }; };
  const batch = async (name: string, over = {}) => (await prisma.classBatch.create({ data: { tenantId, branchId, name, status: 'PUBLISHED', instructorId: user.Teacher!, startDate: new Date('2026-01-01'), batchModelVersion: 2, ...over } })).id;
  const write = (from: string, to: string) => chats.createOrGetDirectRoom(as(from), { targetActorType: 'STUDENT', targetActorId: id[to]! });

  async function student(name: string, batchId?: string) {
    id[name] = (await prisma.student.create({ data: { tenantId, homeBranchId: branchId, fullName: name, mobilePhone: `+91${Object.keys(id).length}${stamp.slice(-9)}`, email: `${name.toLowerCase()}.${stamp}@example.test`, status: 'ACTIVE', emergencyContactName: 'P', emergencyContactRelation: 'P', emergencyContactPhone: '9900000002' } })).id;
    if (batchId) await prisma.batchEnrollment.create({ data: { tenantId, branchId, batchId, studentId: id[name]!, status: 'ACTIVE' } });
  }

  beforeAll(async () => {
    tenantId = (await prisma.organization.create({ data: { name: `Groups ${stamp}`, slug: `groups-${stamp}` } })).id;
    for (const [name, role] of [['Owner', 'OWNER'], ['Teacher', 'INSTRUCTOR'], ['Second', 'INSTRUCTOR']] as const) {
      user[name] = (await prisma.user.create({ data: { fullName: name, email: `${name.toLowerCase()}.groups.${stamp}@example.test` } })).id;
      await prisma.organizationMember.create({ data: { tenantId, userId: user[name]!, role, status: 'ACTIVE' } });
    }
    branchId = (await prisma.branch.create({ data: { tenantId, name: 'B', slug: `bg-${stamp}`, streetAddress: '1', city: 'Pune', state: 'MH', stateCode: '27', postalCode: '411001', phone: '9800000003', email: `bg.${stamp}@example.test` } })).id;
    morning = await batch('Morning'); evening = await batch('Evening', { status: 'DRAFT' });
    await student('Asha', morning); await student('Bela', morning); await student('Esha', evening);
  });

  afterAll(async () => {
    const where = { where: { tenantId } };
    await prisma.chatRoom.deleteMany(where); await prisma.studentPortalSession.deleteMany(where);
    await prisma.instituteEnrollment.deleteMany(where); await prisma.instituteCourse.deleteMany(where); await prisma.instituteCourseCategory.deleteMany(where);
    await prisma.batchEnrollment.deleteMany(where); await prisma.classBatch.deleteMany(where); await prisma.student.deleteMany(where);
    await prisma.organizationMember.deleteMany(where); await prisma.branch.deleteMany(where); await prisma.organization.deleteMany({ where: { id: tenantId } });
    await prisma.user.deleteMany({ where: { id: { in: Object.values(user) } } });
  });

  it('makes a group for every batch with its students, teacher and owner, once', async () => {
    await Promise.all([syncBatchGroups(tenantId), syncBatchGroups(tenantId)]);
    expect(await group(morning)).toMatchObject({ name: 'Morning (Batch)', people: ['Asha', 'Bela', 'Owner', 'Teacher'], admins: ['Owner', 'Teacher'] });
    expect((await group(evening))!.people).toEqual(['Esha', 'Owner', 'Teacher']);
    expect(await syncBatchGroups(tenantId)).toEqual([]);
  });

  it('follows the batch: new students, a new teacher and a new name, and people added by hand stay', async () => {
    const room = (await group(morning))!.id;
    await chats.addGroupMember(as('Owner'), room, { actorType: 'STAFF', actorId: user.Second! });
    await student('Chitra', morning);
    await prisma.batchEnrollment.updateMany({ where: { studentId: id.Bela! }, data: { status: 'CANCELLED' } });
    await prisma.classBatch.update({ where: { id: morning }, data: { name: 'Sunrise', instructorId: null } });
    expect(await syncBatchGroups(tenantId)).toEqual([room]);
    expect(await group(morning)).toMatchObject({ name: 'Sunrise (Batch)', people: ['Asha', 'Chitra', 'Owner', 'Second'] });
    await expect(chats.listMessages(as('Bela'), room)).rejects.toThrow('not a participant');
    await prisma.classBatch.update({ where: { id: morning }, data: { instructorId: user.Teacher! } });
    await syncBatchGroups(tenantId);
  });

  it('includes YTTC trainees, who are in the batch through their course', async () => {
    const ytt = await batch('200 hours', { category: 'YTTC' });
    await student('Tara'); await student('Uma');
    const category = await prisma.instituteCourseCategory.create({ data: { tenantId, name: 'T' } as any });
    const course = await prisma.instituteCourse.create({ data: { tenantId, name: '200h', categoryId: category.id, kind: 'YTTC', hours: 200, durationDays: 30, feeMinor: 0, capacity: 10, syllabus: 's', requiredAttendance: 75, passPercent: 50, status: 'OPEN' } });
    for (const n of ['Tara', 'Uma']) await prisma.instituteEnrollment.create({ data: { tenantId, courseId: course.id, studentId: id[n]!, batchId: ytt, trainingMinutes: 0, attendancePercent: 0, status: 'ACTIVE' } });
    await syncBatchGroups(tenantId);
    expect((await group(ytt))!.people).toEqual(['Owner', 'Tara', 'Teacher', 'Uma']);
    expect((await write('Tara', 'Uma')).name).toBe('Uma');
  });

  it('keeps the group of a finished batch as it was', async () => {
    const old = await batch('Old'); await student('Omi', old); await syncBatchGroups(tenantId);
    await prisma.classBatch.update({ where: { id: old }, data: { status: 'COMPLETED' } });
    await prisma.batchEnrollment.updateMany({ where: { batchId: old }, data: { status: 'COMPLETED' } });
    await syncBatchGroups(tenantId);
    expect((await group(old))!.people).toEqual(['Omi', 'Owner', 'Teacher']);
  });

  it('nobody can leave, be removed from or rename a batch group by hand', async () => {
    const g = (await group(morning))!, asha = g.rows.find((p) => p.displayName === 'Asha')!, second = g.rows.find((p) => p.displayName === 'Second')!;
    await expect(chats.removeGroupMember(as('Asha'), g.id, asha.id)).rejects.toThrow('as long as they are in the batch');
    await expect(chats.removeGroupMember(as('Owner'), g.id, asha.id)).rejects.toThrow('as long as they are in the batch');
    await expect(chats.updateGroupRoom(as('Owner'), g.id, { name: 'Other' })).rejects.toThrow('name of its batch');
    await chats.updateGroupRoom(as('Owner'), g.id, { description: 'Bring a mat' });
    await chats.removeGroupMember(as('Owner'), g.id, second.id);
    expect((await group(morning))!.people).toEqual(['Asha', 'Chitra', 'Owner', 'Teacher']);
  });

  it('lets students of one batch chat, without phone or email, and nobody else', async () => {
    const mates = (await chats.listContacts(as('Asha'))).filter((c) => c.actorType === 'STUDENT');
    expect(mates).toEqual([{ actorType: 'STUDENT', actorId: id.Chitra, displayName: 'Chitra', roleLabel: 'Batchmate', subtitle: 'Sunrise' }]);
    const room = await write('Asha', 'Chitra');
    expect((await write('Chitra', 'Asha')).id).toBe(room.id);
    await chats.sendMessage(as('Asha'), room.id, { body: 'Hi' });
    expect((await chats.listMessages(as('Chitra'), room.id)).messages.map((m) => m.body)).toEqual(['Hi']);
    await expect(write('Asha', 'Esha')).rejects.toThrow('students of your own batch');
    await expect(write('Asha', 'Bela')).rejects.toThrow('students of your own batch');
    await expect(chats.listMessages(as('Esha'), room.id)).rejects.toThrow('not a participant');
    // Out of the batch: the old messages stay, new ones do not go.
    await prisma.batchEnrollment.updateMany({ where: { studentId: id.Chitra! }, data: { status: 'CANCELLED' } });
    await expect(chats.sendMessage(as('Asha'), room.id, { body: 'Hello?' })).rejects.toThrow('students of your own batch');
    expect((await chats.listMessages(as('Chitra'), room.id)).messages).toHaveLength(1);
  });

  it('a student who opens the chats finds the group of a batch made a moment ago', async () => {
    const fresh = await batch('Fresh'); await student('Nia', fresh);
    const token = `st_${crypto.generateRandomToken()}`;
    await prisma.studentPortalSession.create({ data: { studentId: id.Nia!, tenantId, tokenHash: crypto.hashToken(token), expiresAt: new Date(Date.now() + 3600_000), academyJourney: 'student' } });
    const rooms = await chats.listRooms(await chats.resolveActor(`Bearer ${token}`));
    expect(rooms.map((r) => r.name)).toEqual(['Fresh (Batch)']);
    expect((await chats.sendMessage(await chats.resolveActor(`Bearer ${token}`), rooms[0]!.id, { body: 'Namaste' })).body).toBe('Namaste');
  });
});
