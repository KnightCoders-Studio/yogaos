import { prisma, InstructorPayModel, type Prisma } from '@yogaos/database';
import { studioInstant, studioLocalDate } from '@yogaos/contracts';
import { STAFF_PREFIX, staffIdentity } from '../classes/online-presence.js';

export type TeacherStatus = 'PRESENT' | 'LATE' | 'ABSENT' | 'LEAVE';
/** One class a teacher was due to take. YTTC lessons have no fixed dates and appear once they were held or marked. */
export type TeacherClass = {
  /** `session:<id>` or `lesson:<id>:<date>` */
  key: string; teacherId: string; kind: 'SESSION' | 'YTTC'; title: string; startsAt: Date; minutes: number; ended: boolean;
  branchId: string; branchName: string; online: boolean; status: TeacherStatus | null; byCamera: boolean; seenAt: Date | null; paid: boolean;
  /** Minutes the teacher was connected to the video room; null when they never were. */
  onlineMinutes?: number | null;
};

export const studioTimezone = async (tenantId: string) => (await prisma.organization.findUniqueOrThrow({ where: { id: tenantId }, select: { timezone: true } })).timezone;
/** Teacher of a YTTC lesson: the batch teacher, else the course teacher. */
export const yttcTeacher = (batch: { instructorId: string | null } | null, course: { rel_instructorId: { userId: string } | null }) => batch?.instructorId ?? course.rel_instructorId?.userId ?? null;

/** Every class of the period with the teacher's attendance. The attendance report and payroll both read this. */
export async function loadTeacherClasses(tenantId: string, start: Date, end: Date, branch: { branchId?: string | { in: string[] } } = {}, teacherId?: string, now = new Date()): Promise<TeacherClass[]> {
  const timezone = await studioTimezone(tenantId);
  const [sessions, held] = await Promise.all([
    prisma.classSessionInstance.findMany({
      where: { tenantId, status: { not: 'CANCELLED' }, startTimestamp: { gte: start, lte: end }, ...branch, ...(teacherId ? { instructorId: teacherId } : {}) },
      select: { id: true, instructorId: true, title: true, status: true, startTimestamp: true, endTimestamp: true, deliveryMode: true, branchId: true, branch: { select: { name: true } }, batch: { select: { name: true } } },
    }),
    // A lesson was held on a day when at least one trainee is marked present for it.
    prisma.courseLessonProgress.findMany({
      where: { tenantId, attendance: 'PRESENT', attendedOn: { gte: studioLocalDate(start, timezone), lte: studioLocalDate(end, timezone) } },
      select: {
        attendedOn: true, lesson: { select: { id: true, title: true, minutes: true, startTime: true, course: { select: { rel_instructorId: { select: { userId: true } } } } } },
        enrollment: { select: { rel_batchId: { select: { instructorId: true, deliveryMode: true, branchId: true, branch: { select: { name: true } } } }, rel_studentId: { select: { homeBranchId: true, homeBranch: { select: { name: true } } } } } },
      },
    }),
  ]);
  const records = await prisma.teacherAttendance.findMany({
    where: { tenantId, ...(teacherId ? { teacherId } : {}), OR: [{ sessionInstanceId: { in: sessions.map((s) => s.id) } }, { lessonId: { not: null }, startsAt: { gte: start, lte: end }, ...branch }] },
    include: { branch: { select: { name: true } } },
  });
  const online = new Map((await prisma.onlinePresence.findMany({
    where: { sessionInstanceId: { in: sessions.filter((s) => s.deliveryMode !== 'OFFLINE').map((s) => s.id) }, identity: { startsWith: STAFF_PREFIX } }, select: { sessionInstanceId: true, identity: true, activeMs: true },
  })).map((p) => [`${p.identity}/${p.sessionInstanceId}`, Math.round(p.activeMs / 60_000)]));
  const ofSession = new Map(records.flatMap((r) => (r.sessionInstanceId ? [[`${r.teacherId}/${r.sessionInstanceId}`, r] as const] : [])));
  const classes: TeacherClass[] = sessions.map((s) => {
    const r = ofSession.get(`${s.instructorId}/${s.id}`), status = (r?.status ?? null) as TeacherStatus | null;
    return {
      key: `session:${s.id}`, teacherId: s.instructorId, kind: 'SESSION', title: s.title || s.batch?.name || 'Class', startsAt: s.startTimestamp,
      minutes: Math.max(0, (s.endTimestamp.getTime() - s.startTimestamp.getTime()) / 60_000), ended: s.status === 'COMPLETED' || s.endTimestamp <= now,
      branchId: s.branchId, branchName: s.branch.name, online: s.deliveryMode === 'ONLINE', status, byCamera: !!r?.byCamera, seenAt: r?.seenAt ?? null, paid: status !== 'ABSENT', onlineMinutes: online.get(`${staffIdentity(s.instructorId)}/${s.id}`) ?? null,
    };
  });
  const lessons = new Map<string, TeacherClass>();
  const inBranch = (id: string) => !branch.branchId || (typeof branch.branchId === 'string' ? branch.branchId === id : branch.branchId.in.includes(id));
  for (const { attendedOn, lesson, enrollment: { rel_batchId: batch, rel_studentId: student } } of held) {
    const teacher = yttcTeacher(batch, lesson.course), branchId = batch?.branchId ?? student.homeBranchId;
    if (!teacher || (teacherId && teacher !== teacherId) || !inBranch(branchId)) continue;
    const startsAt = studioInstant(attendedOn!, lesson.startTime ?? '00:00', timezone);
    if (startsAt < start || startsAt > end) continue;
    const key = `lesson:${lesson.id}:${attendedOn}`;
    lessons.set(`${teacher}/${key}`, {
      key, teacherId: teacher, kind: 'YTTC', title: lesson.title, startsAt, minutes: lesson.minutes, ended: startsAt.getTime() + lesson.minutes * 60_000 <= now.getTime(),
      branchId, branchName: batch?.branch.name ?? student.homeBranch.name, online: batch?.deliveryMode === 'ONLINE', status: null, byCamera: false, seenAt: null, paid: false,
    });
  }
  for (const r of records) {
    if (!r.lessonId) continue;
    const key = `lesson:${r.lessonId}:${r.date}`, id = `${r.teacherId}/${key}`, was = lessons.get(id), status = r.status as TeacherStatus;
    lessons.set(id, {
      key, teacherId: r.teacherId, kind: 'YTTC', title: r.title, startsAt: r.startsAt, minutes: r.minutes, ended: r.startsAt.getTime() + r.minutes * 60_000 <= now.getTime(),
      branchId: r.branchId, branchName: r.branch.name, online: false, status, byCamera: r.byCamera, seenAt: r.seenAt,
      // The camera alone does not prove that the class took place; a trainee's attendance or the studio's own mark does.
      paid: status !== 'ABSENT' && (!!was || !r.byCamera),
    });
  }
  return [...classes, ...lessons.values()].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

const money = (n: number) => Math.round(n * 100) / 100;
type Rates = { payModel?: InstructorPayModel; hourlyRate?: Prisma.Decimal | null; perSessionRate?: Prisma.Decimal | null; monthlySalary?: Prisma.Decimal | null } | null | undefined;

/**
 * Pay for the classes of one teacher. Absent classes are not paid; late, paid leave and classes without
 * attendance are. From a monthly salary, one day of the month is cut for each day with only absent classes and the
 * matching part of a day when some of its classes were absent. A payslip passes `planned` = false: it only pays classes
 * that took place.
 */
export function teacherPay(classes: TeacherClass[], profile: Rates, start: Date, end: Date, timezone: string, planned = true) {
  const payModel = profile?.payModel ?? InstructorPayModel.PER_SESSION;
  const done = classes.filter((c) => c.ended);
  // Before the first class of the period the estimate shows the planned classes.
  const paid = done.length || !planned ? done.filter((c) => c.paid) : classes;
  const absent = done.filter((c) => c.status === 'ABSENT');
  const hours = (list: TeacherClass[]) => money(list.reduce((n, c) => n + c.minutes, 0) / 60);
  // Marks count at once, also for a class that is still to end.
  const count = (s: TeacherStatus) => classes.filter((c) => c.status === s).length;
  const totals = { sessionsCount: paid.length, totalHours: hours(paid), present: count('PRESENT'), late: count('LATE'), absent: absent.length, leave: count('LEAVE'), unmarked: done.filter((c) => !c.status && !c.online).length };
  if (payModel === InstructorPayModel.FIXED_MONTHLY) {
    const rate = Number(profile?.monthlySalary ?? 0), day = (c: TeacherClass) => studioLocalDate(c.startsAt, timezone);
    const absentDays = [...new Set(absent.map(day))].reduce((n, d) => n + absent.filter((c) => day(c) === d).length / done.filter((c) => day(c) === d).length, 0);
    const [year, month] = studioLocalDate(new Date((start.getTime() + end.getTime()) / 2), timezone).split('-').map(Number);
    const cut = money(Math.min(rate, (rate * absentDays) / new Date(Date.UTC(year!, month!, 0)).getUTCDate()));
    return { payModel, rate, ...totals, attendanceCut: cut, baseAmount: money(rate - cut) };
  }
  const hourly = payModel === InstructorPayModel.HOURLY, rate = Number((hourly ? profile?.hourlyRate : profile?.perSessionRate) ?? 0);
  const amount = (list: TeacherClass[]) => money((hourly ? hours(list) : list.length) * rate);
  return { payModel, rate, ...totals, attendanceCut: amount(absent), baseAmount: amount(paid) };
}
