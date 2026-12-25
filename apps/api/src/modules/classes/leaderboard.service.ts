import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { prisma } from '@yogaos/database';
import {
  LeaderboardPrizesSchema,
  type AttendanceStats,
  type BatchLeaderboard,
  type ClassmateProfile,
  type LeaderboardEntry,
  type StudentAttendanceView,
  type StudentLeaderboards,
} from '@yogaos/contracts';
import { AuditService } from '../../common/services/audit.service.js';
import { type BranchScopeContext, assertBranchAllowed } from '../../common/utils/branch-scope.util.js';
import { computePracticeStreaks } from '../engagement/engagement.utils.js';
import { studyStreak } from '../institute/course-syllabus.service.js';
import { addDays, localDay } from './batch-fees.service.js';
import { plannedMs, studentIdentity } from './online-presence.js';

/** One class a student was marked for. `minutes` is the time attended; `planned` is the whole class. */
type Mark = { id: string; studentId: string; batchId: string | null; title: string; date: string | null; status: string; minutes: number; planned: number };
/** The signed-in student: a YTTC trainee's classes come from the course, a regular student's from the timetable. */
type Me = { tenantId: string; studentId: string; academyJourney: string; organization: { timezone: string } };
type BatchInfo = { id: string; name: string; leaderboardPercents: number[]; leaderboardClosedMonth: string | null };

const BATCH = { id: true, name: true, leaderboardPercents: true, leaderboardClosedMonth: true } as const;
export const previousMonth = (month: string) => addDays(`${month}-01`, -1).slice(0, 7);
const nextMonth = (month: string) => addDays(`${month}-01`, 31).slice(0, 7);

/** Most hours first; with equal hours, fewer late arrivals. Whoever is still equal shares the place (1, 1, 3). */
export function rankByHours<T extends { minutes: number; late: number; name: string }>(rows: T[]): (T & { rank: number | null })[] {
  const sorted = [...rows].sort((a, b) => b.minutes - a.minutes || a.late - b.late || a.name.localeCompare(b.name));
  const ranked: (T & { rank: number | null })[] = [];
  sorted.forEach((row, i) => {
    const before = ranked[i - 1], same = before && before.minutes === row.minutes && before.late === row.late;
    ranked.push({ ...row, rank: row.minutes <= 0 ? null : same ? before.rank : i + 1 });
  });
  return ranked;
}

function statsOf(marks: Mark[], training: boolean): AttendanceStats {
  const count = (status: string) => marks.filter((m) => m.status === status).length;
  const present = count('PRESENT'), late = count('LATE'), absent = count('ABSENT'), minutes = marks.reduce((n, m) => n + m.minutes, 0);
  // Trainees are measured in hours everywhere else, so a missed long class weighs more.
  const missed = marks.reduce((n, m) => n + (m.status === 'ABSENT' ? m.planned : 0), 0);
  const percent = training
    ? (minutes + missed ? Math.floor((minutes * 100) / (minutes + missed)) : null)
    : (present + late + absent ? Math.round(((present + late) * 100) / (present + late + absent)) : null);
  return { present, late, absent, excused: count('EXCUSED'), percent, minutes };
}

/**
 * Monthly leaderboard of every batch, by hours of class attended, and the fee discount its first three places win.
 * Only students of the same batch see each other here: name, photo, streak and attendance, never contact details.
 */
@Injectable()
export class LeaderboardService {
  constructor(private readonly audit: AuditService) {}

  // ---------------------------------------------------------------- attended classes
  /** Classes the students were marked for, of all time or of one month, in one batch or in all. */
  private async marks(tenantId: string, studentIds: string[], training: boolean, timezone: string, only: { batchId?: string; month?: string } = {}): Promise<Mark[]> {
    if (!studentIds.length) return [];
    if (training) {
      const rows = await prisma.courseLessonProgress.findMany({
        where: { tenantId, attendance: { not: null }, ...(only.month ? { attendedOn: { startsWith: only.month } } : {}), enrollment: { studentId: { in: studentIds }, status: { not: 'WITHDRAWN' }, ...(only.batchId ? { batchId: only.batchId } : {}) } },
        select: { id: true, attendance: true, attendedOn: true, verifiedMinutes: true, lesson: { select: { title: true, minutes: true } }, enrollment: { select: { studentId: true, batchId: true } } },
      });
      return rows.map((r) => ({ id: r.id, studentId: r.enrollment.studentId, batchId: r.enrollment.batchId, title: r.lesson.title, date: r.attendedOn, status: r.attendance!, minutes: r.attendance === 'PRESENT' ? r.verifiedMinutes : 0, planned: r.lesson.minutes }));
    }
    const range = only.month ? { startTimestamp: { gte: new Date(`${addDays(`${only.month}-01`, -1)}T00:00:00Z`), lt: new Date(`${addDays(`${nextMonth(only.month)}-01`, 1)}T00:00:00Z`) } } : {};
    const rows = await prisma.sessionAttendance.findMany({
      where: { tenantId, studentId: { in: studentIds }, session: { status: { not: 'CANCELLED' }, ...range, ...(only.batchId ? { batchId: only.batchId } : {}) } },
      select: { id: true, studentId: true, status: true, source: true, session: { select: { id: true, title: true, batchId: true, status: true, deliveryMode: true, startTimestamp: true, endTimestamp: true, batch: { select: { name: true } } } } },
    });
    const online = [...new Set(rows.flatMap((r) => (r.session.deliveryMode === 'OFFLINE' ? [] : [r.session.id])))];
    const seen = new Map((online.length ? await prisma.onlinePresence.findMany({ where: { sessionInstanceId: { in: online }, identity: { in: studentIds.map(studentIdentity) } }, select: { sessionInstanceId: true, identity: true, activeMs: true } }) : []).map((p) => [`${p.sessionInstanceId}/${p.identity}`, p.activeMs]));
    const now = Date.now();
    return rows.flatMap((r) => {
      const s = r.session, date = localDay(s.startTimestamp, timezone), whole = plannedMs(s);
      if (only.month && !date.startsWith(only.month)) return [];
      const came = r.status === 'PRESENT' || r.status === 'LATE', over = s.status === 'COMPLETED' || s.endTimestamp.getTime() <= now;
      // Online, the time really spent in the video room counts. A face seen in the studio was there for the class.
      const inRoom = r.source === 'FACE' ? undefined : seen.get(`${s.id}/${studentIdentity(r.studentId)}`);
      return [{ id: r.id, studentId: r.studentId, batchId: s.batchId, title: s.title || s.batch?.name || 'Yoga class', date, status: r.status, minutes: came && over ? Math.round(Math.min(whole, inRoom ?? whole) / 60_000) : 0, planned: Math.round(whole / 60_000) }];
    });
  }

  // ---------------------------------------------------------------- one batch, one month
  private async board(tenantId: string, batch: BatchInfo, training: boolean, month: string, timezone: string, me?: string) {
    const student = { id: true, fullName: true } as const, alive = { status: 'ACTIVE' as const, deletedAt: null };
    const members = training
      ? (await prisma.instituteEnrollment.findMany({ where: { tenantId, batchId: batch.id, status: { in: ['ACTIVE', 'COMPLETED'] }, rel_courseId: { kind: 'YTTC' }, rel_studentId: alive }, select: { id: true, rel_studentId: { select: student } } })).map((e) => ({ enrollmentId: e.id, ...e.rel_studentId }))
      : (await prisma.batchEnrollment.findMany({ where: { tenantId, batchId: batch.id, status: { in: ['ACTIVE', 'PAUSED'] }, student: alive }, orderBy: { enrolledAt: 'desc' }, select: { id: true, student: { select: student } } })).map((e) => ({ enrollmentId: e.id, ...e.student }));
    const people = [...new Map(members.map((m) => [m.id, m])).values()];
    const marks = await this.marks(tenantId, people.map((p) => p.id), training, timezone, { batchId: batch.id, month });
    const rows = rankByHours(people.map((p) => {
      const own = marks.filter((m) => m.studentId === p.id);
      return { studentId: p.id, enrollmentId: p.enrollmentId, name: p.fullName, minutes: own.reduce((n, m) => n + m.minutes, 0), classes: own.filter((m) => m.minutes > 0).length, late: own.filter((m) => m.status === 'LATE').length };
    }));
    const top = rows.slice(0, 3).filter((r) => r.rank !== null).map((r) => r.studentId);
    const photos = new Map((await prisma.studentPhoto.findMany({ where: { studentId: { in: top } } })).map((p) => [p.studentId, `data:${p.mimeType};base64,${Buffer.from(p.data).toString('base64')}`]));
    // A closed month shows the discounts that were really given, whatever is set now.
    const given = training || !batch.leaderboardPercents.length || (batch.leaderboardClosedMonth ?? '') < month ? null : await prisma.leaderboardPrize.findMany({ where: { tenantId, month, enrollment: { batchId: batch.id } }, select: { rank: true, percent: true } });
    const percents = training ? [] : given ? (given.length ? [1, 2, 3].map((rank) => given.find((p) => p.rank === rank)?.percent ?? 0) : []) : batch.leaderboardPercents;
    const view: BatchLeaderboard = {
      batchId: batch.id, batchName: batch.name, training, month, percents,
      entries: rows.map((r): LeaderboardEntry => ({ studentId: r.studentId, name: r.name, photo: photos.get(r.studentId) ?? null, rank: r.rank, minutes: r.minutes, classes: r.classes, isMe: r.studentId === me })),
    };
    return { view, rows };
  }

  private monthOr(raw: string | undefined, thisMonth: string) {
    if (!raw) return thisMonth;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(raw) || raw > thisMonth) throw new BadRequestException('Choose this month or an earlier one.');
    return raw;
  }

  // ---------------------------------------------------------------- student
  /** Batches the student is in now, the way their own dashboard shows them. */
  private async batchesOf(tenantId: string, studentId: string, training: boolean): Promise<BatchInfo[]> {
    const rows = training
      ? (await prisma.instituteEnrollment.findMany({ where: { tenantId, studentId, status: { in: ['ACTIVE', 'COMPLETED'] }, batchId: { not: null }, rel_courseId: { kind: 'YTTC' } }, select: { rel_batchId: { select: BATCH } }, orderBy: { createdAt: 'desc' } })).flatMap((e) => (e.rel_batchId ? [e.rel_batchId] : []))
      : (await prisma.batchEnrollment.findMany({ where: { tenantId, studentId, status: { in: ['ACTIVE', 'PAUSED'] }, batch: { deletedAt: null } }, select: { batch: { select: BATCH } }, orderBy: { enrolledAt: 'desc' } })).map((e) => e.batch);
    return [...new Map(rows.map((b) => [b.id, b])).values()];
  }

  async forStudent(me: Me, rawMonth?: string): Promise<StudentLeaderboards> {
    const training = me.academyJourney === 'training', timezone = me.organization.timezone;
    const thisMonth = localDay(new Date(), timezone).slice(0, 7), month = this.monthOr(rawMonth, thisMonth);
    const batches = await this.batchesOf(me.tenantId, me.studentId, training);
    const prizes = training ? [] : await prisma.leaderboardPrize.findMany({ where: { tenantId: me.tenantId, usedAt: null, enrollment: { studentId: me.studentId, status: { in: ['ACTIVE', 'PAUSED'] } } }, orderBy: [{ percent: 'desc' }, { month: 'asc' }], select: { id: true, month: true, rank: true, percent: true, enrollment: { select: { batchId: true } } } });
    return {
      thisMonth,
      boards: await Promise.all(batches.map(async (b) => {
        const won = prizes.find((p) => p.enrollment.batchId === b.id);
        return { ...(await this.board(me.tenantId, b, training, month, timezone, me.studentId)).view, myPrize: won ? { id: won.id, month: won.month, rank: won.rank, percent: won.percent } : null };
      })),
    };
  }

  async attendance(me: Me): Promise<StudentAttendanceView> {
    const training = me.academyJourney === 'training';
    const marks = await this.marks(me.tenantId, [me.studentId], training, me.organization.timezone);
    return { ...statsOf(marks, training), recent: marks.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '')).slice(0, 10).map(({ id, title, date, status, minutes }) => ({ id, title, date, status, minutes })) };
  }

  /** Profile of a student in one of my batches, to look at only. */
  async classmate(me: Me, studentId: string): Promise<ClassmateProfile> {
    const training = me.academyJourney === 'training', { tenantId } = me, timezone = me.organization.timezone;
    const [mine, theirs, student] = await Promise.all([
      this.batchesOf(tenantId, me.studentId, training),
      this.batchesOf(tenantId, studentId, training),
      prisma.student.findFirst({ where: { id: studentId, tenantId, deletedAt: null, status: 'ACTIVE' }, select: { fullName: true, createdAt: true, photo: { select: { mimeType: true, data: true } } } }),
    ]);
    const shared = theirs.filter((b) => mine.some((m) => m.id === b.id));
    if (!student || !shared.length) throw new NotFoundException('This student is not in your batch.');
    const today = localDay(new Date(), timezone);
    const [marks, logs, badges, boards] = await Promise.all([
      this.marks(tenantId, [studentId], training, timezone),
      training ? [] : prisma.studentPracticeLog.findMany({ where: { tenantId, studentId }, select: { practiceDate: true } }),
      prisma.studentRewardAward.findMany({ where: { tenantId, studentId }, orderBy: { awardedAt: 'desc' }, select: { badgeTitle: true } }),
      Promise.all(shared.map((b) => this.board(tenantId, b, training, today.slice(0, 7), timezone))),
    ]);
    const days = marks.flatMap((m) => ((m.status === 'PRESENT' || m.status === 'LATE') && m.date ? [m.date] : []));
    const streak = training ? studyStreak(days, today) : computePracticeStreaks([...days, ...logs.map((l) => l.practiceDate)], today);
    return {
      name: student.fullName, training, joinedAt: student.createdAt.toISOString(),
      photo: student.photo ? `data:${student.photo.mimeType};base64,${Buffer.from(student.photo.data).toString('base64')}` : null,
      streak: 'current' in streak ? streak : { current: streak.currentStreakDays, best: streak.bestStreakDays },
      attendance: statsOf(marks, training), badges: badges.map((b) => b.badgeTitle),
      places: boards.map(({ view }) => { const row = view.entries.find((e) => e.studentId === studentId); return { batchName: view.batchName, rank: row?.rank ?? null, of: view.entries.length, minutes: row?.minutes ?? 0 }; }),
    };
  }

  // ---------------------------------------------------------------- staff
  private async staffBatch(tenantId: string, batchId: string, scope?: BranchScopeContext) {
    const batch = await prisma.classBatch.findFirst({ where: { id: batchId, tenantId, deletedAt: null }, select: { ...BATCH, branchId: true, category: true, organization: { select: { timezone: true } } } });
    if (!batch) throw new NotFoundException('Batch not found');
    assertBranchAllowed(batch.branchId, scope);
    return batch;
  }

  async forStaff(tenantId: string, batchId: string, rawMonth: string | undefined, scope?: BranchScopeContext): Promise<BatchLeaderboard & { thisMonth: string }> {
    const batch = await this.staffBatch(tenantId, batchId, scope), timezone = batch.organization.timezone;
    const thisMonth = localDay(new Date(), timezone).slice(0, 7);
    return { thisMonth, ...(await this.board(tenantId, batch, batch.category === 'YTTC', this.monthOr(rawMonth, thisMonth), timezone)).view };
  }

  /** Discounts start with the running month: a month that is already over never gets a prize afterwards. */
  async setPrizes(tenantId: string, batchId: string, body: unknown, actorUserId: string, scope?: BranchScopeContext) {
    const { percents } = LeaderboardPrizesSchema.parse(body);
    const batch = await this.staffBatch(tenantId, batchId, scope), on = percents.some((p) => p > 0);
    if (on && batch.category === 'YTTC') throw new BadRequestException('YTTC courses are paid once, so there is no next fee to discount.');
    await prisma.classBatch.update({ where: { id: batchId }, data: { leaderboardPercents: on ? percents : [], leaderboardClosedMonth: on ? batch.leaderboardClosedMonth ?? previousMonth(localDay(new Date(), batch.organization.timezone).slice(0, 7)) : null } });
    await this.audit.log({ tenantId, branchId: batch.branchId, userId: actorUserId, action: 'LEADERBOARD_PRIZES_UPDATED', resourceType: 'ClassBatch', resourceId: batchId, details: { percents } });
    return { percents: on ? percents : [] };
  }

  /** Gives the prizes of months that are over. Waits until the 2nd, so late attendance of the last day is in. */
  async awardPrizes(now = new Date(), tenantId?: string): Promise<number> {
    const batches = await prisma.classBatch.findMany({ where: { ...(tenantId ? { tenantId } : {}), leaderboardClosedMonth: { not: null }, deletedAt: null, organization: { deletedAt: null } }, select: { ...BATCH, tenantId: true, organization: { select: { timezone: true } } } });
    let given = 0;
    for (const batch of batches) {
      const timezone = batch.organization.timezone, last = previousMonth(addDays(localDay(now, timezone), -1).slice(0, 7));
      for (let closed = batch.leaderboardClosedMonth!; closed < last; closed = nextMonth(closed)) {
        const month = nextMonth(closed);
        const { rows } = await this.board(batch.tenantId, batch, false, month, timezone);
        const prizes = rows.flatMap((r) => {
          const percent = r.rank ? batch.leaderboardPercents[r.rank - 1] ?? 0 : 0;
          return percent > 0 ? [{ tenantId: batch.tenantId, batchEnrollmentId: r.enrollmentId, month, rank: r.rank!, percent, minutes: r.minutes }] : [];
        });
        await prisma.$transaction(async (tx) => {
          // Only one server closes a month, and only if the owner did not switch prizes off meanwhile.
          const { count } = await tx.classBatch.updateMany({ where: { id: batch.id, leaderboardClosedMonth: closed }, data: { leaderboardClosedMonth: month } });
          if (count) given += (await tx.leaderboardPrize.createMany({ data: prizes, skipDuplicates: true })).count;
        });
      }
    }
    return given;
  }
}
