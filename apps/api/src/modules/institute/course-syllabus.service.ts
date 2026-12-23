import fs from 'node:fs';
import path from 'node:path';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { prisma, type Prisma } from '@yogaos/database';
import { studioInstant } from '@yogaos/contracts';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
import { assertStudentSessionOrigin } from '../../common/security/student-session-policy.js';
import { CryptoService } from '../../common/services/crypto.service.js';
import { assertAllBranchesAccess, extractUserBranchScope } from '../../common/utils/branch-scope.util.js';
import { serializableTransaction } from '../../common/utils/serializable-transaction.js';
import { ARRIVAL_LEAD_MINUTES, classForArrival, type CameraCoverage, type CameraMark } from '../classes/arrival-window.js';
import { LIVE_BATCH_STATUSES } from './course-batch.js';
import { courseDayToday, isSunday, lessonDates, shiftDay as shift } from './course-schedule.js';
import { yttcProgress } from './yttc-progress.js';
import { YTTC_200_TEMPLATE } from './yttc-syllabus-template.js';

const bad = (m: string): never => { throw new BadRequestException(m); };
type LessonMark = 'PRESENT' | 'ABSENT' | 'CLEAR';
const KINDS = ['THEORY', 'PRACTICAL', 'TEACHING'];
const LESSON_ORDER: Prisma.CourseLessonOrderByWithRelationInput[] = [{ dayNumber: 'asc' }, { startTime: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }];
const dayKey = (d: Date, timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const minuteOfDay = (d: Date, timeZone: string) => {
  const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d).split(':').map(Number);
  return h! * 60 + m!;
};

/** Days in a row with an attended class. A Sunday without lessons (weekly rest) does not break the streak. */
export function studyStreak(days: string[], today: string): { current: number; best: number } {
  const set = new Set(days);
  const runFrom = (start: string) => {
    let n = 0, d = start;
    while (set.has(d) || (isSunday(d) && set.has(shift(d, -1)))) { if (set.has(d)) n++; d = shift(d, -1); }
    return n;
  };
  const current = runFrom(set.has(today) || isSunday(today) ? today : shift(today, -1));
  return { current, best: Math.max(0, current, ...[...set].map(runFrom)) };
}

/**
 * YTTC course syllabus. Staff plan theory, practical and teaching classes by course day; a teacher takes the
 * attendance of every class. The minutes of attended classes are the training hours, a missed class adds nothing,
 * and the certificate unlocks when every requirement in yttcProgress is met. Trainees cannot record anything.
 */
@Injectable()
export class CourseSyllabusService {
  constructor(private readonly crypto: CryptoService) {}

  // ---------------------------------------------------------------- staff
  private staff(u: AuthenticatedUser) {
    if (!u.activeTenantId || !u.effectivePermissions?.includes('institute:academics_manage')) throw new ForbiddenException('Academics permission required');
    assertAllBranchesAccess(extractUserBranchScope(u), 'Institute-wide management');
    return u.activeTenantId;
  }

  private async course(tenantId: string, id: string) {
    const course = await prisma.instituteCourse.findFirst({ where: { id, tenantId, kind: 'YTTC' } });
    if (!course) throw new NotFoundException('YTTC course not found');
    return course;
  }

  async workspace(u: AuthenticatedUser, courseId: string) {
    const tenantId = this.staff(u);
    const course = await this.course(tenantId, courseId);
    const [lessons, sequences, enrollments, progress] = await Promise.all([
      prisma.courseLesson.findMany({ where: { tenantId, courseId }, orderBy: LESSON_ORDER, include: { sequence: { select: { title: true } }, mediaAsset: { select: { title: true, mediaType: true } } } }),
      prisma.sequence.findMany({ where: { tenantId, status: 'PUBLISHED', deletedAt: null }, select: { id: true, title: true, folder: { select: { name: true } } }, orderBy: { title: 'asc' } }),
      prisma.instituteEnrollment.findMany({ where: { tenantId, courseId, status: { in: ['ACTIVE', 'COMPLETED'] } }, include: { rel_studentId: { select: { fullName: true } }, lessonProgress: true, InstituteCertificate_enrollmentId_back: { select: { number: true } } }, orderBy: { createdAt: 'desc' } }),
      yttcProgress(tenantId, undefined, courseId),
    ]);
    return {
      course: { id: course.id, name: course.name, hours: course.hours, durationDays: course.durationDays, status: course.status },
      lessons: lessons.map(({ sequence, mediaAsset, ...l }) => ({ id: l.id, dayNumber: l.dayNumber, startTime: l.startTime, kind: l.kind, title: l.title, notes: l.notes, minutes: l.minutes, linkUrl: l.linkUrl, sequenceId: l.sequenceId, sequenceTitle: sequence?.title ?? null, mediaAssetId: l.mediaAssetId, mediaTitle: mediaAsset?.title ?? null })),
      sequences: sequences.map((s) => ({ id: s.id, title: s.folder ? `${s.folder.name} / ${s.title}` : s.title })),
      trainees: enrollments.map((e) => {
        const p = progress.find((x) => x.enrollmentId === e.id);
        return {
          enrollmentId: e.id, studentName: e.rel_studentId.fullName, status: e.status,
          verifiedMinutes: e.trainingMinutes, checks: p?.checks ?? [], certificateNumber: e.InstituteCertificate_enrollmentId_back?.number ?? null,
          attendancePercent: e.attendancePercent,
          records: e.lessonProgress.flatMap((r) => (r.attendance ? [{ lessonId: r.lessonId, attendance: r.attendance, attendedOn: r.attendedOn }] : [])),
        };
      }),
    };
  }

  private async lessonInput(tenantId: string, raw: unknown) {
    const b = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : bad('Expected a lesson')) as Record<string, unknown>;
    const text = (v: unknown, max: number, name: string) => {
      const s = typeof v === 'string' ? v.trim() : '';
      if (s.length > max) bad(`${name} is too long`);
      return s;
    };
    const title = text(b.title, 200, 'Title');
    if (title.length < 2) bad('Enter a lesson title');
    const dayNumber = Number(b.dayNumber), minutes = Number(b.minutes);
    if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 400) bad('Day must be between 1 and 400');
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 720) bad('Duration must be between 5 minutes and 12 hours');
    if (!KINDS.includes(String(b.kind))) bad('Choose theory, practical or teaching practice');
    const startTime = text(b.startTime, 5, 'Time') || null;
    if (startTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime)) bad('Enter a valid time');
    const linkUrl = text(b.linkUrl, 2000, 'Link') || null;
    if (linkUrl && !/^https?:\/\/[^\s]+$/i.test(linkUrl)) bad('Link must start with http:// or https://');
    const sequenceId = text(b.sequenceId, 60, 'Sequence') || null, mediaAssetId = text(b.mediaAssetId, 60, 'File') || null;
    if (sequenceId && !(await prisma.sequence.count({ where: { id: sequenceId, tenantId, status: 'PUBLISHED', deletedAt: null } }))) bad('Choose a published sequence');
    if (mediaAssetId && !(await prisma.mediaAsset.count({ where: { id: mediaAssetId, tenantId, deletedAt: null } }))) bad('File not found in your library');
    return { title, dayNumber, minutes, kind: String(b.kind), startTime, linkUrl, sequenceId, mediaAssetId, notes: text(b.notes, 4000, 'Notes') || null };
  }

  private audit(u: AuthenticatedUser, tenantId: string, action: string, resourceId: string) {
    return prisma.auditLog.create({ data: { tenantId, userId: u.id, action, resourceType: 'CourseLesson', resourceId } });
  }

  async addLesson(u: AuthenticatedUser, courseId: string, body: unknown) {
    const tenantId = this.staff(u);
    await this.course(tenantId, courseId);
    const lesson = await prisma.courseLesson.create({ data: { ...(await this.lessonInput(tenantId, body)), tenantId, courseId } });
    await this.audit(u, tenantId, 'YTTC_LESSON_CREATE', lesson.id);
    return { id: lesson.id };
  }

  async updateLesson(u: AuthenticatedUser, id: string, body: unknown) {
    const tenantId = this.staff(u);
    if (!(await prisma.courseLesson.count({ where: { id, tenantId } }))) throw new NotFoundException('Lesson not found');
    await prisma.courseLesson.update({ where: { id, tenantId }, data: await this.lessonInput(tenantId, body) });
    await this.audit(u, tenantId, 'YTTC_LESSON_UPDATE', id);
    return { id };
  }

  async removeLesson(u: AuthenticatedUser, id: string) {
    const tenantId = this.staff(u);
    await serializableTransaction(async (tx) => {
      if (!(await tx.courseLesson.count({ where: { id, tenantId } }))) throw new NotFoundException('Lesson not found');
      if (await tx.courseLessonProgress.count({ where: { tenantId, lessonId: id, attendance: { not: null } } })) bad('Attendance was already taken for this lesson, so it cannot be deleted. You can edit it.');
      await tx.courseLesson.delete({ where: { id, tenantId } });
    });
    await this.audit(u, tenantId, 'YTTC_LESSON_DELETE', id);
    return { id };
  }

  async applyTemplate(u: AuthenticatedUser, courseId: string) {
    const tenantId = this.staff(u);
    const course = await this.course(tenantId, courseId);
    if (course.hours !== 200) bad('The ready-made syllabus is for 200-hour courses');
    await serializableTransaction(async (tx) => {
      if (await tx.courseLesson.count({ where: { tenantId, courseId } })) bad('This course already has lessons');
      await tx.courseLesson.createMany({ data: YTTC_200_TEMPLATE.map((l) => ({ ...l, tenantId, courseId })) });
    });
    await this.audit(u, tenantId, 'YTTC_SYLLABUS_TEMPLATE', courseId);
    return { added: YTTC_200_TEMPLATE.length };
  }

  // ---------------------------------------------------------------- schedule
  /** Dates of all lessons for one group of trainees (a batch, or trainees of the course without one). */
  private async datesFor(tenantId: string, courseId: string, batchId: string | null, start: string | null, today: string, lessons: { id: string; dayNumber: number }[]) {
    const taken = await prisma.courseLessonProgress.findMany({
      where: { tenantId, attendance: { not: null }, attendedOn: { not: null }, enrollment: { courseId, batchId } },
      select: { lessonId: true, attendedOn: true, lesson: { select: { dayNumber: true } } },
    });
    return { dates: lessonDates(lessons, taken.map((t) => ({ lessonId: t.lessonId, attendedOn: t.attendedOn!, dayNumber: t.lesson.dayNumber })), start, today), started: taken.length > 0 };
  }

  /** The dated classes of every running YTTC batch, straight from the syllabus. Teachers get their own batches. */
  async schedule(u: AuthenticatedUser) {
    const tenantId = u.activeTenantId;
    if (!tenantId) throw new ForbiddenException('Choose a studio');
    const { timezone } = await prisma.organization.findUniqueOrThrow({ where: { id: tenantId }, select: { timezone: true } });
    const today = dayKey(new Date(), timezone);
    // Everyone with the calendar asks; those without a YTTC batch get an empty list.
    const scope = await this.attendanceScope(u).catch((e) => { if (e instanceof ForbiddenException) return null; throw e; });
    if (!scope) return { today, timezone, groups: [] };
    const all = !!(extractUserBranchScope(u).allBranches && u.effectivePermissions?.includes('institute:academics_manage'));
    const batch = { select: { id: true, name: true, status: true, deliveryMode: true, startDate: true, branch: { select: { id: true, name: true } }, instructor: { select: { id: true, fullName: true } } } } as const;
    const [offerings, enrollments] = await Promise.all([
      // An assigned batch has a schedule before its first trainee joins.
      prisma.courseOffering.findMany({ where: { tenantId, status: 'PUBLISHED', course: { kind: 'YTTC' }, batch: { deletedAt: null, status: { in: [...LIVE_BATCH_STATUSES] } }, ...(all ? {} : { OR: [{ batch: { instructorId: u.id } }, { course: { rel_instructorId: { userId: u.id } }, batch: { instructorId: null } }] }) }, select: { courseId: true, batch } }),
      prisma.instituteEnrollment.findMany({ where: scope.enrollments, select: { courseId: true, rel_batchId: batch } }),
    ]);
    const groups = new Map<string, { courseId: string; batch: (typeof offerings)[number]['batch'] | null; trainees: number }>();
    for (const o of offerings) groups.set(`${o.courseId}/${o.batch.id}`, { courseId: o.courseId, batch: o.batch, trainees: 0 });
    for (const e of enrollments) {
      const key = `${e.courseId}/${e.rel_batchId?.id ?? ''}`, g = groups.get(key) ?? { courseId: e.courseId, batch: e.rel_batchId, trainees: 0 };
      groups.set(key, { ...g, trainees: g.trainees + 1 });
    }
    const courses = await prisma.instituteCourse.findMany({
      where: { tenantId, id: { in: [...groups.values()].map((g) => g.courseId) } },
      select: { id: true, name: true, rel_instructorId: { select: { displayName: true, userId: true } }, lessons: { orderBy: LESSON_ORDER, select: { id: true, dayNumber: true, startTime: true, kind: true, title: true, minutes: true, sequence: { select: { title: true } } } } },
    });
    return { today, timezone, groups: await Promise.all([...groups.values()].map(async ({ courseId, batch: b, trainees }) => {
      const course = courses.find((c) => c.id === courseId)!, start = b ? dayKey(b.startDate, timezone) : null;
      const { dates, started } = await this.datesFor(tenantId, courseId, b?.id ?? null, start, today, course.lessons);
      const running = !b || !['COMPLETED', 'CANCELLED', 'ARCHIVED'].includes(b.status);
      return {
        courseId, courseName: course.name, batchId: b?.id ?? null, batchName: b?.name ?? null, branchId: b?.branch.id ?? null, branchName: b?.branch.name ?? null, deliveryMode: b?.deliveryMode ?? 'OFFLINE',
        teacherId: b?.instructor?.id ?? course.rel_instructorId?.userId ?? null, teacherName: b?.instructor?.fullName ?? course.rel_instructorId?.displayName ?? null,
        startDate: start, started, running, trainees,
        classes: course.lessons.map(({ sequence, ...l }) => {
          const d = dates.get(l.id)!, date = running || d.state === 'HELD' ? d.date : null;
          const startsAt = date && l.startTime ? studioInstant(date, l.startTime, timezone) : null;
          return { ...l, sequenceTitle: sequence?.title ?? null, state: d.state, date, startsAt: startsAt?.toISOString() ?? null, endsAt: startsAt ? new Date(startsAt.getTime() + l.minutes * 60_000).toISOString() : null };
        }),
      };
    })) };
  }

  /** The day a batch begins its training. Fixed once attendance was taken: from then on the dates follow the classes. */
  async setStart(u: AuthenticatedUser, batchId: string, raw: unknown) {
    const tenantId = this.staff(u), value = (raw as { startDate?: unknown } | null)?.startDate;
    const date = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && shift(value, 0) === value ? value : bad('Choose the first day of the training');
    const batch = await prisma.classBatch.findFirst({ where: { id: batchId, tenantId, category: 'YTTC', deletedAt: null }, select: { id: true, endDate: true } });
    if (!batch) throw new NotFoundException('YTTC batch not found');
    const startDate = new Date(`${date}T00:00:00.000Z`);
    if (batch.endDate && startDate > batch.endDate) bad('The start is after the end date of this batch');
    if (await prisma.courseLessonProgress.count({ where: { tenantId, attendance: { not: null }, enrollment: { batchId } } })) bad('This batch has already started, so its dates follow the attendance');
    await prisma.classBatch.update({ where: { id: batchId, tenantId }, data: { startDate } });
    await prisma.auditLog.create({ data: { tenantId, userId: u.id, action: 'YTTC_BATCH_START', resourceType: 'ClassBatch', resourceId: batchId, details: { startDate: date } } });
    return { startDate: date };
  }

  // ---------------------------------------------------------------- attendance
  /** Academic staff may take every YTTC class; a teacher only the courses and batches assigned to them. */
  private async attendanceScope(u: AuthenticatedUser): Promise<{ tenantId: string; enrollments: Prisma.InstituteEnrollmentWhereInput }> {
    const tenantId = u.activeTenantId, scope = tenantId ? extractUserBranchScope(u) : null;
    if (tenantId && scope?.allBranches && u.effectivePermissions?.includes('institute:academics_manage')) return { tenantId, enrollments: { tenantId, status: 'ACTIVE', rel_courseId: { kind: 'YTTC' } } };
    const profile = tenantId && u.effectivePermissions?.includes('institute:teach_assigned') ? await prisma.instructorProfile.findFirst({ where: { tenantId, userId: u.id, isActive: true }, select: { id: true } }) : null;
    if (!tenantId || !scope || !profile) throw new ForbiddenException('Only the studio or an assigned teacher can take attendance');
    return { tenantId, enrollments: {
      tenantId, status: 'ACTIVE', rel_courseId: { kind: 'YTTC' },
      OR: [{ rel_courseId: { instructorId: profile.id } }, { rel_batchId: { instructorId: u.id } }],
      rel_studentId: { deletedAt: null, ...(scope.allBranches ? {} : { homeBranchId: { in: scope.allowedBranchIds } }) },
    } };
  }

  /** Courses with a syllabus and active trainees this person may take attendance for. */
  async attendanceCourses(u: AuthenticatedUser) {
    // Everyone with the attendance page asks; those without a course get an empty list.
    const scope = await this.attendanceScope(u).catch((e) => { if (e instanceof ForbiddenException) return null; throw e; });
    if (!scope) return [];
    const { tenantId, enrollments } = scope;
    return prisma.instituteCourse.findMany({ where: { tenantId, kind: 'YTTC', lessons: { some: {} }, InstituteEnrollment_courseId_back: { some: enrollments } }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
  }

  async attendanceSheet(u: AuthenticatedUser, courseId: string) {
    const { tenantId, enrollments } = await this.attendanceScope(u);
    const [org, lessons, trainees] = await Promise.all([
      prisma.organization.findUniqueOrThrow({ where: { id: tenantId }, select: { timezone: true } }),
      prisma.courseLesson.findMany({ where: { tenantId, courseId }, orderBy: LESSON_ORDER, select: { id: true, dayNumber: true, startTime: true, kind: true, title: true, minutes: true } }),
      prisma.instituteEnrollment.findMany({ where: { AND: [enrollments, { courseId }] }, include: { rel_studentId: { select: { fullName: true } }, rel_batchId: { select: { name: true } }, lessonProgress: { where: { attendance: { not: null } } }, InstituteCertificate_enrollmentId_back: { select: { id: true } } } }),
    ]);
    if (!trainees.length) throw new NotFoundException('No active trainees of yours in this course');
    return {
      today: dayKey(new Date(), org.timezone), lessons,
      trainees: trainees.filter((e) => !e.InstituteCertificate_enrollmentId_back).map((e) => ({
        enrollmentId: e.id, name: e.rel_studentId.fullName, batchId: e.batchId, batchName: e.rel_batchId?.name ?? null, attendedMinutes: e.trainingMinutes,
        marks: Object.fromEntries(e.lessonProgress.map((r) => [r.lessonId, { status: r.attendance, on: r.attendedOn }])),
      })).sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  /** Saves who was in one class. PRESENT adds the class minutes to the training hours, ABSENT and CLEAR add nothing. */
  async takeAttendance(u: AuthenticatedUser, courseId: string, raw: unknown) {
    const { tenantId, enrollments } = await this.attendanceScope(u);
    const b = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as { lessonId?: unknown; date?: unknown; marks?: unknown };
    const marks = new Map((Array.isArray(b.marks) ? b.marks : []).map((m) => [String(m?.enrollmentId ?? ''), String(m?.status ?? '')]));
    if (!marks.size || marks.size > 500) bad('Choose the trainees');
    if ([...marks.values()].some((s) => !['PRESENT', 'ABSENT', 'CLEAR'].includes(s))) bad('Choose present or absent');
    const { timezone } = await prisma.organization.findUniqueOrThrow({ where: { id: tenantId }, select: { timezone: true } });
    const date = typeof b.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.date) && !Number.isNaN(Date.parse(b.date)) && shift(b.date, 0) === b.date ? b.date : bad('Choose the date of the class');
    if (date > dayKey(new Date(), timezone)) bad('Attendance cannot be taken for a future date');
    await serializableTransaction(async (tx) => {
      const lesson = await tx.courseLesson.findFirst({ where: { id: String(b.lessonId ?? ''), tenantId, courseId } });
      if (!lesson) throw new NotFoundException('Class not found in this course');
      const rows = await tx.instituteEnrollment.findMany({ where: { AND: [enrollments, { courseId, id: { in: [...marks.keys()] } }] }, include: { InstituteCertificate_enrollmentId_back: { select: { id: true } } } });
      if (rows.length !== marks.size) throw new ForbiddenException('A trainee is not in your class or has already completed the course');
      if (rows.some((e) => e.InstituteCertificate_enrollmentId_back)) bad('The certificate is already issued');
      for (const e of rows) {
        await this.saveMark(tx, tenantId, e.id, lesson, marks.get(e.id) as LessonMark, date, u.id);
      }
      await tx.auditLog.create({ data: { tenantId, userId: u.id, action: 'YTTC_ATTENDANCE', resourceType: 'CourseLesson', resourceId: lesson.id } });
    });
    return { saved: marks.size };
  }

  /** Saves one mark and recalculates the trainee's hours and attendance percent from all marks. */
  private async saveMark(tx: Prisma.TransactionClient, tenantId: string, enrollmentId: string, lesson: { id: string; minutes: number }, status: LessonMark, date: string, userId: string | null) {
    const present = status === 'PRESENT', key = { lessonId_enrollmentId: { lessonId: lesson.id, enrollmentId } };
    const old = await tx.courseLessonProgress.findUnique({ where: key });
    if (status === (old?.attendance ?? 'CLEAR') && (status === 'CLEAR' || old?.attendedOn === date)) return;
    const data = {
      attendance: status === 'CLEAR' ? null : status, attendedOn: status === 'CLEAR' ? null : date,
      verifiedAt: present ? new Date() : null, verifiedByUserId: status === 'CLEAR' ? null : userId, verifiedMinutes: present ? lesson.minutes : 0,
    };
    await tx.courseLessonProgress.upsert({ where: key, create: { ...data, tenantId, lessonId: lesson.id, enrollmentId }, update: data });
    const taken = await tx.courseLessonProgress.findMany({ where: { tenantId, enrollmentId, attendance: { not: null } }, select: { attendance: true, verifiedMinutes: true, lesson: { select: { minutes: true } } } });
    const attended = taken.reduce((n, r) => n + r.verifiedMinutes, 0), missed = taken.reduce((n, r) => n + (r.attendance === 'ABSENT' ? r.lesson.minutes : 0), 0);
    // Percent of the classes held so far, so it is meaningful from the first day.
    await tx.instituteEnrollment.update({ where: { id: enrollmentId, tenantId }, data: { trainingMinutes: attended, attendancePercent: attended + missed ? Math.floor((attended * 100) / (attended + missed)) : 0 } });
  }

  /**
   * Timed classes of the course day a group is on today, in minutes of the day. The syllabus has days, not dates,
   * so today is the day already marked today in this group, else the day after the last one marked.
   */
  private async classesToday(tx: Prisma.TransactionClient, tenantId: string, courseId: string, batchId: string | null, today: string) {
    const [lessons, taken] = await Promise.all([
      tx.courseLesson.findMany({ where: { tenantId, courseId }, orderBy: LESSON_ORDER }),
      tx.courseLessonProgress.findMany({ where: { tenantId, attendance: { not: null }, attendedOn: { not: null }, enrollment: { courseId, batchId } }, select: { attendedOn: true, lesson: { select: { dayNumber: true } } } }),
    ]);
    const { day } = courseDayToday(lessons.map((l) => l.dayNumber), taken.map((t) => ({ dayNumber: t.lesson.dayNumber, attendedOn: t.attendedOn! })), today);
    return lessons.flatMap((l) => {
      if (l.dayNumber !== day || !l.startTime) return [];
      const [h, m] = l.startTime.split(':').map(Number), start = h! * 60 + m!;
      return [{ ...l, start, end: start + l.minutes }];
    });
  }

  /** YTTC lessons this teacher takes today, with whether a trainee was already marked present in them. */
  async teachingToday(tenantId: string, teacherId: string, now: Date) {
    const { timezone } = await prisma.organization.findUniqueOrThrow({ where: { id: tenantId }, select: { timezone: true } });
    const today = dayKey(now, timezone);
    if (isSunday(today)) return [];
    const rows = await prisma.instituteEnrollment.findMany({
      where: { tenantId, status: 'ACTIVE', rel_courseId: { kind: 'YTTC', lessons: { some: {} } }, OR: [{ rel_batchId: { instructorId: teacherId } }, { rel_courseId: { rel_instructorId: { userId: teacherId } }, OR: [{ batchId: null }, { rel_batchId: { instructorId: null } }] }] },
      select: { courseId: true, batchId: true, rel_batchId: { select: { branchId: true, startDate: true, deliveryMode: true } }, rel_studentId: { select: { homeBranchId: true } } },
    });
    const groups = new Map(rows.filter((r) => r.rel_batchId?.deliveryMode !== 'ONLINE' && (!r.rel_batchId || dayKey(r.rel_batchId.startDate, timezone) <= today)).map((r) => {
      const branchId = r.rel_batchId?.branchId ?? r.rel_studentId.homeBranchId;
      return [`${r.courseId}/${r.batchId}/${branchId}`, { courseId: r.courseId, batchId: r.batchId, branchId }];
    }));
    return prisma.$transaction(async (tx) => {
      const out: { id: string; title: string; branchId: string; startsAt: Date; minutes: number; held: boolean }[] = [];
      for (const g of groups.values()) {
        for (const l of await this.classesToday(tx, tenantId, g.courseId, g.batchId, today)) {
          const held = !!(await tx.courseLessonProgress.findFirst({ where: { tenantId, lessonId: l.id, attendance: 'PRESENT', attendedOn: today, enrollment: { batchId: g.batchId } }, select: { id: true } }));
          out.push({ id: l.id, title: `${l.title} (YTTC day ${l.dayNumber})`, branchId: g.branchId, startsAt: studioInstant(today, l.startTime!, timezone), minutes: l.minutes, held });
        }
      }
      return out;
    });
  }

  /** Today's timed YTTC classes of every studio, with the trainees expected in them. Used for reminders. */
  async lessonsToday(now: Date) {
    const rows = await prisma.instituteEnrollment.findMany({
      where: { status: 'ACTIVE', InstituteCertificate_enrollmentId_back: null, organization: { deletedAt: null }, rel_courseId: { kind: 'YTTC', lessons: { some: { startTime: { not: null } } } }, rel_studentId: { status: 'ACTIVE', deletedAt: null } },
      select: {
        id: true, tenantId: true, courseId: true, batchId: true, studentId: true, organization: { select: { timezone: true } },
        rel_courseId: { select: { rel_instructorId: { select: { userId: true } } } }, rel_batchId: { select: { startDate: true, instructorId: true } },
      },
    });
    const groups = new Map<string, typeof rows>();
    for (const r of rows) {
      const today = dayKey(now, r.organization.timezone);
      if (isSunday(today) || (r.rel_batchId && dayKey(r.rel_batchId.startDate, r.organization.timezone) > today)) continue;
      const key = `${r.courseId}/${r.batchId}`;
      groups.set(key, [...(groups.get(key) ?? []), r]);
    }
    const out: { tenantId: string; timezone: string; lessonId: string; batchId: string | null; day: string; title: string; startsAt: Date; endsAt: Date; teacherId: string | null; trainees: { studentId: string; marked: boolean }[] }[] = [];
    for (const group of groups.values()) {
      const { tenantId, courseId, batchId, organization: { timezone }, rel_batchId, rel_courseId } = group[0]!, today = dayKey(now, timezone);
      const lessons = await this.classesToday(prisma, tenantId, courseId, batchId, today);
      const marks = await prisma.courseLessonProgress.findMany({ where: { tenantId, lessonId: { in: lessons.map((l) => l.id) }, attendance: { not: null } }, select: { lessonId: true, enrollmentId: true } });
      const marked = new Set(marks.map((m) => `${m.lessonId}/${m.enrollmentId}`));
      for (const l of lessons) {
        const startsAt = studioInstant(today, l.startTime!, timezone);
        out.push({
          tenantId, timezone, lessonId: l.id, batchId, day: today, title: `${l.title} (day ${l.dayNumber})`, startsAt, endsAt: new Date(startsAt.getTime() + l.minutes * 60_000),
          teacherId: rel_batchId?.instructorId ?? rel_courseId.rel_instructorId?.userId ?? null, trainees: group.map((e) => ({ studentId: e.studentId, marked: marked.has(`${l.id}/${e.id}`) })),
        });
      }
    }
    return out;
  }

  /**
   * Today's classes that are over: trainees with a registered face whom the camera did not see become absent.
   * A course has no dates, so a class counts as held only when at least one trainee of the group was present.
   */
  async markUnseen(now: Date, modelId: string, covered: CameraCoverage) {
    const recent = { gte: shift(now.toISOString().slice(0, 10), -1) };
    const held = await prisma.courseLessonProgress.findMany({
      where: { attendance: 'PRESENT', attendedOn: recent, organization: { deletedAt: null }, enrollment: { status: 'ACTIVE' } },
      select: { tenantId: true, lessonId: true, attendedOn: true, enrollment: { select: { courseId: true, batchId: true } }, organization: { select: { timezone: true } } },
    });
    const groups = new Map(held.map((r) => [`${r.enrollment.courseId}/${r.enrollment.batchId}`, r]));
    let count = 0;
    for (const { tenantId, enrollment: { courseId, batchId }, organization: { timezone } } of groups.values()) {
      const today = dayKey(now, timezone), minute = minuteOfDay(now, timezone);
      const heldToday = new Set(held.filter((r) => r.attendedOn === today && r.enrollment.courseId === courseId && r.enrollment.batchId === batchId).map((r) => r.lessonId));
      if (!heldToday.size) continue;
      count += await serializableTransaction(async (tx) => {
        let marked = 0;
        for (const lesson of await this.classesToday(tx, tenantId, courseId, batchId, today)) {
          if (!heldToday.has(lesson.id) || lesson.end > minute) continue;
          const start = new Date(now.getTime() - (minute - lesson.start) * 60_000), end = new Date(start.getTime() + lesson.minutes * 60_000);
          const unseen = await tx.instituteEnrollment.findMany({
            where: {
              tenantId, courseId, batchId, status: 'ACTIVE', createdAt: { lte: start }, InstituteCertificate_enrollmentId_back: null,
              rel_studentId: { deletedAt: null, status: 'ACTIVE', face: { modelId, createdAt: { lte: start } } },
              lessonProgress: { none: { lessonId: lesson.id, OR: [{ attendance: { not: null } }, { attendedOn: today }] } },
            },
            include: { rel_studentId: { select: { homeBranchId: true } }, rel_batchId: { select: { branchId: true, instructorId: true, deliveryMode: true } } },
          });
          for (const e of unseen) {
            if (e.rel_batchId?.deliveryMode === 'ONLINE' || !covered(e.rel_batchId?.branchId ?? e.rel_studentId.homeBranchId, start, end, [e.rel_batchId?.instructorId])) continue;
            await this.saveMark(tx, tenantId, e.id, lesson, 'ABSENT', today, null);
            marked++;
            await tx.auditLog.create({ data: { tenantId, action: 'YTTC_ATTENDANCE', resourceType: 'CourseLesson', resourceId: lesson.id, details: { studentId: e.studentId, status: 'ABSENT', camera: true } } });
          }
        }
        return marked;
      });
    }
    return count;
  }

  /**
   * A studio camera recognised this trainee: marks them present in the class of the course day they came for.
   * Sundays (weekly rest) and classes without a time are left to the teacher.
   */
  async markByFace(u: AuthenticatedUser, branchId: string, studentId: string, now: Date): Promise<CameraMark[]> {
    const tenantId = u.activeTenantId!, teaching = !!extractUserBranchScope(u).instructorId;
    const allowed: Prisma.InstituteEnrollmentWhereInput | null = teaching
      ? await this.attendanceScope(u).then((s) => s.enrollments, (e) => { if (e instanceof ForbiddenException) return null; throw e; }) // teaches no YTTC class
      : { tenantId, status: 'ACTIVE', rel_courseId: { kind: 'YTTC' } };
    if (!allowed) return [];
    const { timezone } = await prisma.organization.findUniqueOrThrow({ where: { id: tenantId }, select: { timezone: true } });
    const today = dayKey(now, timezone);
    if (isSunday(today)) return [];
    const minute = minuteOfDay(now, timezone);
    return serializableTransaction(async (tx) => {
      const enrollments = await tx.instituteEnrollment.findMany({
        where: { AND: [allowed, { studentId, InstituteCertificate_enrollmentId_back: null, OR: [{ rel_batchId: { branchId, deliveryMode: { not: 'ONLINE' } } }, { batchId: null, rel_studentId: { homeBranchId: branchId } }] }] },
        include: { rel_batchId: { select: { startDate: true } } },
      });
      const marks: CameraMark[] = [];
      for (const e of enrollments) {
        if (e.rel_batchId && dayKey(e.rel_batchId.startDate, timezone) > today) continue;
        const timed = await this.classesToday(tx, tenantId, e.courseId, e.batchId, today);
        const found = classForArrival(timed, minute, ARRIVAL_LEAD_MINUTES);
        if (!found) continue;
        const { item, tooLate } = found;
        const old = await tx.courseLessonProgress.findUnique({ where: { lessonId_enrollmentId: { lessonId: item.id, enrollmentId: e.id } }, select: { attendance: true } });
        if (!old?.attendance && !tooLate) {
          await this.saveMark(tx, tenantId, e.id, item, 'PRESENT', today, u.id);
          await tx.auditLog.create({ data: { tenantId, userId: u.id, branchId, action: 'YTTC_ATTENDANCE', resourceType: 'CourseLesson', resourceId: item.id, details: { studentId, camera: true } } });
        } else if (!old?.attendance) {
          // Seen after half of the class: the teacher decides about the hours, so it must not become absent by itself.
          await tx.courseLessonProgress.upsert({ where: { lessonId_enrollmentId: { lessonId: item.id, enrollmentId: e.id } }, create: { tenantId, lessonId: item.id, enrollmentId: e.id, attendedOn: today }, update: { attendedOn: today } });
        }
        marks.push({ title: `${item.title} (day ${item.dayNumber})`, startsAt: new Date(now.getTime() + (item.start - minute) * 60_000).toISOString(), outcome: old?.attendance ? 'ALREADY' : tooLate ? 'TOO_LATE' : 'MARKED', status: old?.attendance ?? (tooLate ? null : 'PRESENT') });
      }
      return marks;
    });
  }

  // ---------------------------------------------------------------- trainee
  private async trainee(auth?: string) {
    if (!auth?.startsWith('Bearer ')) throw new UnauthorizedException('Student sign-in required');
    const s = await prisma.studentPortalSession.findUnique({ where: { tokenHash: this.crypto.hashToken(auth.slice(7)) }, include: { student: true, organization: true } });
    if (!s || s.revokedAt || s.expiresAt < new Date() || s.student.deletedAt || s.student.status !== 'ACTIVE' || s.organization.deletedAt || s.student.tenantId !== s.tenantId) throw new UnauthorizedException('Student session expired or inactive');
    await assertStudentSessionOrigin(s);
    if (s.academyJourney !== 'training') throw new ForbiddenException('The course plan is for YTTC trainees');
    return s;
  }

  private async plan(tenantId: string, courseId: string, enrollmentId: string) {
    const [lessons, records] = await Promise.all([
      prisma.courseLesson.findMany({ where: { tenantId, courseId }, orderBy: LESSON_ORDER, include: { sequence: true, mediaAsset: true } }),
      prisma.courseLessonProgress.findMany({ where: { tenantId, enrollmentId } }),
    ]);
    const byLesson = new Map(records.map((r) => [r.lessonId, r]));
    // The class is at the last day with attendance, or at the next day once all of that day is taken.
    const taken = (l: { id: string }) => !!byLesson.get(l.id)?.attendance;
    const lastDay = [...lessons].reverse().find(taken)?.dayNumber ?? 0;
    const dayDone = lessons.every((l) => l.dayNumber !== lastDay || taken(l));
    const currentDay = lessons.find((l) => (dayDone ? l.dayNumber > lastDay : l.dayNumber === lastDay))?.dayNumber ?? null;
    return { lessons, records, byLesson, currentDay, isOpen: (day: number) => currentDay === null || day <= currentDay };
  }

  private async sequenceSteps(tenantId: string, sequenceIds: string[]) {
    const versions = await prisma.sequenceVersion.findMany({ where: { tenantId, sequenceId: { in: sequenceIds }, status: 'PUBLISHED' }, orderBy: { versionNumber: 'desc' }, distinct: ['sequenceId'], select: { sequenceId: true, timelineSnapshot: true } });
    return new Map(versions.map((v) => {
      const items = (v.timelineSnapshot as { items?: { title?: string; label?: string; type?: string; startMs?: number; durationMs?: number; config?: { title?: string; label?: string } }[] } | null)?.items;
      return [v.sequenceId, (Array.isArray(items) ? [...items] : []).sort((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0)).map((i, n) => ({ title: String(i.title || i.label || i.config?.title || i.config?.label || i.type || `Step ${n + 1}`), durationMs: Number(i.durationMs ?? 0) }))];
    }));
  }

  async traineePlans(auth?: string) {
    const s = await this.trainee(auth);
    const tenantId = s.tenantId, timeZone = s.organization.timezone;
    const enrollments = await prisma.instituteEnrollment.findMany({
      where: { tenantId, studentId: s.studentId, status: { in: ['ACTIVE', 'COMPLETED'] }, rel_courseId: { kind: 'YTTC' } },
      include: { rel_batchId: { select: { startDate: true } }, rel_courseId: { select: { name: true, hours: true, durationDays: true } }, InstituteCertificate_enrollmentId_back: { select: { number: true } } }, orderBy: { createdAt: 'desc' },
    });
    return Promise.all(enrollments.map(async (e) => {
      const [{ lessons, records, byLesson, currentDay, isOpen }, [progress]] = await Promise.all([this.plan(tenantId, e.courseId, e.id), yttcProgress(tenantId, e.id)]);
      const today = dayKey(new Date(), timeZone);
      const { dates } = await this.datesFor(tenantId, e.courseId, e.batchId, e.rel_batchId ? dayKey(e.rel_batchId.startDate, timeZone) : null, today, lessons);
      const doneDays = records.flatMap((r) => (r.attendance === 'PRESENT' && r.attendedOn ? [r.attendedOn] : []));
      const steps = await this.sequenceSteps(tenantId, lessons.flatMap((l) => (l.sequence && !l.sequence.deletedAt && isOpen(l.dayNumber) ? [l.sequence.id] : [])));
      const minutesOf = (f: (id: string) => boolean) => lessons.reduce((n, l) => n + (f(l.id) ? l.minutes : 0), 0);
      return {
        enrollmentId: e.id, courseName: e.rel_courseId.name, status: e.status, certificateNumber: e.InstituteCertificate_enrollmentId_back?.number ?? null,
        requiredMinutes: e.rel_courseId.hours * 60, verifiedMinutes: e.trainingMinutes,
        plannedMinutes: minutesOf(() => true), missedMinutes: minutesOf((id) => byLesson.get(id)?.attendance === 'ABSENT'), attendancePercent: e.attendancePercent,
        currentDay, streak: studyStreak(doneDays, today), attendedToday: doneDays.filter((d) => d === today).length,
        checks: progress?.checks ?? [], canClaimCertificate: progress?.canClaim ?? false,
        lessons: lessons.map((l) => {
          const r = byLesson.get(l.id), open = isOpen(l.dayNumber);
          const media = open && l.mediaAsset && !l.mediaAsset.deletedAt ? l.mediaAsset : null, seq = open && l.sequence && !l.sequence.deletedAt ? l.sequence : null;
          return {
            id: l.id, dayNumber: l.dayNumber, date: e.status === 'ACTIVE' ? dates.get(l.id)?.date ?? null : null, startTime: l.startTime, kind: l.kind, title: l.title, minutes: l.minutes, open, attendance: r?.attendance ?? null, attendedOn: r?.attendedOn ?? null,
            notes: open ? l.notes : null, linkUrl: open ? l.linkUrl : null,
            media: media ? { title: media.title, type: media.mediaType, url: media.mediaType === 'DOCUMENT' ? null : media.url } : null,
            sequence: seq ? { title: seq.title, steps: steps.get(seq.id) ?? [] } : null,
          };
        }),
      };
    }));
  }

  /** A lesson of the trainee's own course whose day has opened. */
  private async ownLesson(s: { tenantId: string; studentId: string }, lessonId: string) {
    const lesson = await prisma.courseLesson.findFirst({ where: { id: lessonId, tenantId: s.tenantId }, include: { mediaAsset: true } });
    const e = lesson && (await prisma.instituteEnrollment.findFirst({ where: { tenantId: s.tenantId, studentId: s.studentId, courseId: lesson.courseId, status: { in: ['ACTIVE', 'COMPLETED'] } } }));
    if (!lesson || !e) throw new NotFoundException('Lesson not found');
    const { isOpen } = await this.plan(s.tenantId, lesson.courseId, e.id);
    if (!isOpen(lesson.dayNumber)) throw new ForbiddenException('This day has not started yet');
    return lesson;
  }

  /** PDFs are never public: stream them to the signed-in trainee only. */
  async lessonFile(auth: string | undefined, lessonId: string) {
    const m = (await this.ownLesson(await this.trainee(auth), lessonId)).mediaAsset;
    const file = m && !m.deletedAt && m.mediaType === 'DOCUMENT' ? path.join(path.resolve(process.cwd(), 'uploads'), path.basename(m.storageKey)) : '';
    if (!file || !fs.existsSync(file)) throw new NotFoundException('File not found');
    return { file, size: fs.statSync(file).size };
  }

  /** Every requirement is checked and recorded by the studio, so an unlocked certificate is issued at once. */
  async claimCertificate(auth: string | undefined, enrollmentId: string) {
    const s = await this.trainee(auth);
    const tenantId = s.tenantId;
    const e = await prisma.instituteEnrollment.findFirst({ where: { id: enrollmentId, tenantId, studentId: s.studentId, status: { in: ['ACTIVE', 'COMPLETED'] }, rel_courseId: { kind: 'YTTC' } }, include: { rel_courseId: true, InstituteCertificate_enrollmentId_back: true } });
    if (!e) throw new NotFoundException('Enrollment not found');
    if (e.InstituteCertificate_enrollmentId_back) return { number: e.InstituteCertificate_enrollmentId_back.number };
    const [progress] = await yttcProgress(tenantId, e.id);
    if (!progress?.canClaim) bad('Your certificate is still locked. Finish every requirement first.');
    const owner = await prisma.organizationMember.findFirst({ where: { tenantId, role: 'OWNER', status: 'ACTIVE' }, include: { user: { select: { fullName: true } } }, orderBy: { createdAt: 'asc' } });
    return serializableTransaction(async (tx) => {
      const old = await tx.instituteCertificate.findFirst({ where: { tenantId, enrollmentId: e.id } });
      if (old) return { number: old.number };
      await tx.instituteEnrollment.update({ where: { id: e.id, tenantId }, data: { status: 'COMPLETED' } });
      const c = await tx.instituteCertificate.create({ data: { tenantId, enrollmentId: e.id, number: randomUUID(), studentName: s.student.fullName, courseName: e.rel_courseId.name, trainingHours: e.rel_courseId.hours, instituteName: s.organization.name, signatureName: owner?.user.fullName || s.organization.name, completionDate: dayKey(new Date(), s.organization.timezone) } });
      await tx.auditLog.create({ data: { tenantId, action: 'YTTC_CERTIFICATE_UNLOCKED', resourceType: 'InstituteCertificate', resourceId: c.id } });
      return { number: c.number };
    });
  }
}
