import { prisma } from '@yogaos/database';
import type { ChatActorType } from '@yogaos/contracts';

/** Batches whose group follows them. The group of a finished batch stays as it was. */
const OPEN = ['DRAFT', 'ACTIVE', 'PUBLISHED', 'PAUSED'] as const;
const IN_BATCH = { in: ['ACTIVE', 'PAUSED'] as ('ACTIVE' | 'PAUSED')[] };
const IN_COURSE = { in: ['ACTIVE', 'COMPLETED'] };
const PERSON = { deletedAt: null, status: { in: ['ACTIVE', 'TRIAL'] as ('ACTIVE' | 'TRIAL')[] } };

type BatchStudent = { batchId: string; id: string; fullName: string };
type Member = { actorType: ChatActorType; actorId: string; displayName: string; roleLabel: string; isAdmin: boolean };

/** Everyone who is in these batches now: regular students, and YTTC trainees through their course. */
async function studentsOf(tenantId: string, batchIds: string[]): Promise<BatchStudent[]> {
  if (!batchIds.length) return [];
  const select = { id: true, fullName: true } as const;
  const [regular, trainees] = await Promise.all([
    prisma.batchEnrollment.findMany({ where: { tenantId, batchId: { in: batchIds }, status: IN_BATCH, student: PERSON }, select: { batchId: true, student: { select } } }),
    prisma.instituteEnrollment.findMany({ where: { tenantId, batchId: { in: batchIds }, status: IN_COURSE, rel_studentId: PERSON }, select: { batchId: true, rel_studentId: { select } } }),
  ]);
  const all = [...regular.map((e) => ({ batchId: e.batchId, ...e.student })), ...trainees.map((e) => ({ batchId: e.batchId!, ...e.rel_studentId }))];
  return [...new Map(all.map((s) => [`${s.batchId}:${s.id}`, s])).values()];
}

/** The students who share a batch with this one now, with the names of the shared batches. */
export async function batchmatesOf(tenantId: string, studentId: string): Promise<{ id: string; fullName: string; batches: string[] }[]> {
  const [regular, trainee] = await Promise.all([
    prisma.batchEnrollment.findMany({ where: { tenantId, studentId, status: IN_BATCH }, select: { batchId: true } }),
    prisma.instituteEnrollment.findMany({ where: { tenantId, studentId, status: IN_COURSE, batchId: { not: null } }, select: { batchId: true } }),
  ]);
  const mine = await prisma.classBatch.findMany({ where: { tenantId, deletedAt: null, id: { in: [...regular, ...trainee].map((e) => e.batchId!) } }, select: { id: true, name: true } });
  const names = new Map(mine.map((b) => [b.id, b.name])), mates = new Map<string, { id: string; fullName: string; batches: string[] }>();
  for (const s of await studentsOf(tenantId, mine.map((b) => b.id))) {
    if (s.id === studentId) continue;
    const mate = mates.get(s.id) ?? { id: s.id, fullName: s.fullName, batches: [] };
    mate.batches.push(names.get(s.batchId)!);
    mates.set(s.id, mate);
  }
  return [...mates.values()].sort((a, b) => a.fullName.localeCompare(b.fullName));
}

/**
 * Gives every open batch its own group with the students, the teacher and the owners, and keeps the members right:
 * who joins the batch joins the group, who leaves the batch leaves it. Only what changed is written.
 * Returns the groups that changed.
 */
export async function syncBatchGroups(tenantId: string): Promise<string[]> {
  const batches = await prisma.classBatch.findMany({ where: { tenantId, deletedAt: null, status: { in: [...OPEN] } }, select: { id: true, name: true, instructorId: true } });
  if (!batches.length) return [];
  const batchIds = batches.map((b) => b.id);
  const [students, staff, rooms] = await Promise.all([
    studentsOf(tenantId, batchIds),
    prisma.organizationMember.findMany({
      where: { tenantId, status: 'ACTIVE', user: { deletedAt: null }, OR: [{ role: 'OWNER' }, { userId: { in: batches.flatMap((b) => b.instructorId ?? []) } }] },
      select: { role: true, user: { select: { id: true, fullName: true, email: true } } },
    }),
    prisma.chatRoom.findMany({ where: { tenantId, batchId: { in: batchIds } }, select: { id: true, batchId: true, name: true, participants: { select: { id: true, actorType: true, actorId: true, displayName: true, roleLabel: true, auto: true } } } }),
  ]);
  const changed: string[] = [];
  for (const batch of batches) {
    const members: Member[] = [
      ...staff.filter((m) => m.role === 'OWNER' || m.user.id === batch.instructorId).map((m) => ({ actorType: 'STAFF' as const, actorId: m.user.id, displayName: m.user.fullName || m.user.email, roleLabel: m.role === 'OWNER' ? 'Owner' : 'Teacher', isAdmin: true })),
      ...students.filter((s) => s.batchId === batch.id).map((s) => ({ actorType: 'STUDENT' as const, actorId: s.id, displayName: s.fullName, roleLabel: 'Student', isAdmin: false })),
    ];
    const key = (p: { actorType: string; actorId: string }) => `${p.actorType}:${p.actorId}`;
    const name = `${batch.name} (Batch)`, room = rooms.find((r) => r.batchId === batch.id);
    if (!room) {
      const starter = members.find((m) => m.actorType === 'STAFF');
      // Two requests can get here together: the second one finds the group made.
      const made = await prisma.chatRoom.createMany({ data: { tenantId, kind: 'GROUP', batchId: batch.id, name, description: 'Students, teacher and studio owner of this batch', createdByActorType: 'STAFF', createdByActorId: starter?.actorId ?? tenantId }, skipDuplicates: true });
      if (!made.count) continue;
      const { id: roomId } = await prisma.chatRoom.findUniqueOrThrow({ where: { batchId: batch.id }, select: { id: true } });
      await prisma.chatParticipant.createMany({ data: members.map((m) => ({ ...m, tenantId, roomId, auto: true })), skipDuplicates: true });
      changed.push(roomId);
      continue;
    }
    const there = new Map(room.participants.map((p) => [key(p), p])), wanted = new Set(members.map(key));
    const joined = members.filter((m) => !there.has(key(m)));
    const left = room.participants.filter((p) => p.auto && !wanted.has(key(p)));
    const updated = members.filter((m) => { const p = there.get(key(m)); return p && (!p.auto || p.displayName !== m.displayName || p.roleLabel !== m.roleLabel); });
    if (joined.length) await prisma.chatParticipant.createMany({ data: joined.map((m) => ({ ...m, tenantId, roomId: room.id, auto: true })), skipDuplicates: true });
    if (left.length) await prisma.chatParticipant.deleteMany({ where: { id: { in: left.map((p) => p.id) } } });
    for (const m of updated) await prisma.chatParticipant.updateMany({ where: { id: there.get(key(m))!.id }, data: { displayName: m.displayName, roleLabel: m.roleLabel, auto: true } });
    if (room.name !== name) await prisma.chatRoom.update({ where: { id: room.id }, data: { name } });
    if (joined.length || left.length || updated.length || room.name !== name) changed.push(room.id);
  }
  return changed;
}
