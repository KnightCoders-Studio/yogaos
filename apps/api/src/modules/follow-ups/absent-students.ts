import { prisma, type Prisma } from '@yogaos/database';
import { ABSENCE_REASONS, ABSENT_DAYS_TO_CALL, studioLocalDate, type AbsenceCall, type AbsenceFollowUps, type AbsenceReason, type AbsentStudent } from '@yogaos/contracts';
import type { BranchScopeContext } from '../../common/utils/branch-scope.util.js';

/** Calls are kept in the student's own history. */
export const ABSENCE_CALL = 'ABSENCE_CALL';
const DAY = 86_400_000, LOOK_BACK_DAYS = 45;

type Mark = { day: string; came: boolean; batch: string; trainee: boolean; branchId: string | null; teacherId: string | null };
export type AbsentRow = AbsentStudent & { teacherIds: string[]; branchIds: string[] };

const callSelect = { id: true, studentId: true, metadata: true, createdAt: true, performedByUser: { select: { fullName: true } } } satisfies Prisma.StudentActivitySelect;
export function callView(a: Prisma.StudentActivityGetPayload<{ select: typeof callSelect }>): AbsenceCall {
  const m = (a.metadata ?? {}) as { reason?: string; note?: string | null; callAgainOn?: string | null };
  return { id: a.id, reason: m.reason && m.reason in ABSENCE_REASONS ? (m.reason as AbsenceReason) : 'OTHER', note: m.note ?? null, by: a.performedByUser?.fullName ?? null, at: a.createdAt.toISOString(), callAgainOn: m.callAgainOn ?? null };
}

/** Whether somebody should call now. `missedDays` are the class days missed in a row. */
export function callState(missedDays: string[], last: { reason: AbsenceReason; day: string; callAgainOn: string | null } | undefined, today: string): 'CALL' | 'WAITING' {
  if (!last) return 'CALL';
  if (last.callAgainOn) return last.callAgainOn <= today ? 'CALL' : 'WAITING';
  if (last.reason === 'LEAVING') return 'WAITING';
  if (last.reason === 'NO_ANSWER') return last.day < today ? 'CALL' : 'WAITING';
  return missedDays.filter((d) => d > last.day).length >= ABSENT_DAYS_TO_CALL ? 'CALL' : 'WAITING';
}

/**
 * Students of one studio who missed their last classes in a row, regular students and YTTC trainees alike.
 * Excused and unmarked classes say nothing. One attended class, in any batch, ends the row.
 */
export async function absentStudents(tenantId: string, timezone: string, now = new Date()) {
  const from = new Date(now.getTime() - LOOK_BACK_DAYS * DAY), today = studioLocalDate(now, timezone), fromDay = studioLocalDate(from, timezone);
  const student = { status: 'ACTIVE', deletedAt: null } satisfies Prisma.StudentWhereInput;
  const session = { startTimestamp: { gte: from, lte: now }, status: { not: 'CANCELLED' } } satisfies Prisma.ClassSessionInstanceWhereInput;
  const [missedClasses, missedLessons, called] = await Promise.all([
    prisma.sessionAttendance.findMany({ where: { tenantId, status: 'ABSENT', student, session }, distinct: ['studentId'], select: { studentId: true } }),
    prisma.courseLessonProgress.findMany({ where: { tenantId, attendance: 'ABSENT', attendedOn: { gte: fromDay, lte: today }, enrollment: { status: 'ACTIVE', rel_studentId: student } }, select: { enrollment: { select: { studentId: true } } } }),
    prisma.studentActivity.findMany({ where: { tenantId, activityType: ABSENCE_CALL, createdAt: { gte: from }, student }, orderBy: { createdAt: 'desc' }, select: callSelect }),
  ]);
  const ids = [...new Set([...missedClasses.map((m) => m.studentId), ...missedLessons.map((m) => m.enrollment.studentId), ...called.map((c) => c.studentId)])];
  if (!ids.length) return { today, students: [] as AbsentRow[], cameBack: [] as (AbsenceFollowUps['cameBack'][number] & { teacherIds: string[]; branchIds: string[] })[] };

  const [people, places, classes, lessons] = await Promise.all([
    prisma.student.findMany({ where: { tenantId, id: { in: ids } }, select: { id: true, fullName: true, mobilePhone: true, homeBranchId: true, homeBranch: { select: { name: true } } } }),
    prisma.batchEnrollment.findMany({ where: { tenantId, studentId: { in: ids }, status: 'ACTIVE', OR: [{ endDate: null }, { endDate: { gte: new Date(`${today}T00:00:00Z`) } }] }, select: { studentId: true, batchId: true } }),
    prisma.sessionAttendance.findMany({
      where: { tenantId, studentId: { in: ids }, status: { in: ['PRESENT', 'LATE', 'ABSENT'] }, session },
      select: { studentId: true, status: true, session: { select: { startTimestamp: true, batchId: true, branchId: true, instructorId: true, title: true, batch: { select: { name: true } } } } },
    }),
    prisma.courseLessonProgress.findMany({
      where: { tenantId, attendance: { in: ['PRESENT', 'ABSENT'] }, attendedOn: { gte: fromDay, lte: today }, enrollment: { studentId: { in: ids } } },
      select: { attendance: true, attendedOn: true, enrollment: { select: { studentId: true, status: true, rel_courseId: { select: { name: true, rel_instructorId: { select: { userId: true } } } }, rel_batchId: { select: { name: true, branchId: true, instructorId: true } } } } },
    }),
  ]);
  const inBatch = new Set(places.map((p) => `${p.studentId}/${p.batchId}`)), marks = new Map<string, Mark[]>();
  const add = (id: string, m: Mark) => { const list = marks.get(id); if (list) list.push(m); else marks.set(id, [m]); };
  for (const { studentId, status, session: s } of classes) {
    // A missed class counts only while the student still has the place in that batch.
    if (status === 'ABSENT' && !inBatch.has(`${studentId}/${s.batchId}`)) continue;
    add(studentId, { day: studioLocalDate(s.startTimestamp, timezone), came: status !== 'ABSENT', batch: s.batch?.name ?? s.title ?? 'Class', trainee: false, branchId: s.branchId, teacherId: s.instructorId });
  }
  for (const { attendance, attendedOn, enrollment: e } of lessons) {
    if (attendance === 'ABSENT' && e.status !== 'ACTIVE') continue;
    add(e.studentId, { day: attendedOn!, came: attendance === 'PRESENT', batch: e.rel_batchId?.name ?? e.rel_courseId.name, trainee: true, branchId: e.rel_batchId?.branchId ?? null, teacherId: e.rel_batchId?.instructorId ?? e.rel_courseId.rel_instructorId?.userId ?? null });
  }

  const students: AbsentRow[] = [], cameBack: (AbsenceFollowUps['cameBack'][number] & { teacherIds: string[]; branchIds: string[] })[] = [];
  const unique = <T>(list: (T | null)[]) => [...new Set(list.filter((x): x is T => x !== null))];
  for (const p of people) {
    const all = marks.get(p.id) ?? [], lastCame = all.reduce<string | null>((last, m) => (m.came && (!last || m.day > last) ? m.day : last), null);
    const missed = all.filter((m) => !m.came && (!lastCame || m.day > lastCame)), days = [...new Set(missed.map((m) => m.day))].sort();
    const history = called.filter((c) => c.studentId === p.id).map((c) => ({ view: callView(c), day: studioLocalDate(c.createdAt, timezone) }));
    const access = (list: Mark[]) => ({ teacherIds: unique(list.map((m) => m.teacherId)), branchIds: unique([p.homeBranchId, ...list.map((m) => m.branchId)]) });
    if (days.length >= ABSENT_DAYS_TO_CALL) {
      // A call on the day the student last came was about an earlier absence.
      const calls = history.filter((c) => !lastCame || c.day > lastCame), last = calls[0];
      students.push({
        studentId: p.id, name: p.fullName, phone: p.mobilePhone, branchName: p.homeBranch.name, trainee: missed.some((m) => m.trainee), batches: unique(missed.map((m) => m.batch)),
        missed: days.length, firstMissed: days[0]!, lastMissed: days.at(-1)!, lastCame, state: callState(days, last && { reason: last.view.reason, day: last.day, callAgainOn: last.view.callAgainOn }, today), calls: calls.map((c) => c.view), ...access(missed),
      });
    } else if (history[0] && lastCame && lastCame >= history[0].day) {
      const cameOn = all.filter((m) => m.came && m.day >= history[0]!.day).map((m) => m.day).sort()[0]!;
      cameBack.push({ studentId: p.id, name: p.fullName, cameOn, call: history[0].view, ...access(all) });
    }
  }
  students.sort((a, b) => b.missed - a.missed || a.name.localeCompare(b.name));
  cameBack.sort((a, b) => b.cameOn.localeCompare(a.cameOn) || a.name.localeCompare(b.name));
  return { today, students, cameBack };
}

/** A teacher sees the students of their own classes; other staff see their branches. */
export const maySee = (row: { teacherIds: string[]; branchIds: string[] }, scope: BranchScopeContext) =>
  scope.instructorId ? row.teacherIds.includes(scope.instructorId) : scope.allBranches || row.branchIds.some((b) => scope.allowedBranchIds.includes(b));

/** The list for one member of staff. */
export async function absenceFollowUps(tenantId: string, scope: BranchScopeContext, now = new Date()): Promise<AbsenceFollowUps> {
  const { timezone } = await prisma.organization.findUniqueOrThrow({ where: { id: tenantId }, select: { timezone: true } });
  const { today, students, cameBack } = await absentStudents(tenantId, timezone, now);
  const own = <T extends { teacherIds: string[]; branchIds: string[] }>(rows: T[]) => rows.filter((r) => maySee(r, scope)).map(({ teacherIds: _t, branchIds: _b, ...row }) => row);
  return { today, students: own(students), cameBack: own(cameBack) };
}
