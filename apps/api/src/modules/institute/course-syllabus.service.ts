import fs from 'node:fs';
import path from 'node:path';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { prisma, type Prisma } from '@yogaos/database';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
import { assertStudentSessionOrigin } from '../../common/security/student-session-policy.js';
import { CryptoService } from '../../common/services/crypto.service.js';
import { assertAllBranchesAccess, extractUserBranchScope } from '../../common/utils/branch-scope.util.js';
import { serializableTransaction } from '../../common/utils/serializable-transaction.js';
import { yttcProgress } from './yttc-progress.js';
import { YTTC_200_TEMPLATE } from './yttc-syllabus-template.js';

const bad = (m: string): never => { throw new BadRequestException(m); };
const KINDS = ['THEORY', 'PRACTICAL', 'TEACHING'];
const LESSON_ORDER: Prisma.CourseLessonOrderByWithRelationInput[] = [{ dayNumber: 'asc' }, { startTime: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }];
const dayKey = (d: Date, timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const shift = (key: string, days: number) => { const d = new Date(`${key}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
const isSunday = (key: string) => new Date(`${key}T00:00:00Z`).getUTCDay() === 0;

/** Days in a row with a completed lesson. A Sunday without lessons (weekly rest) does not break the streak. */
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
 * YTTC course syllabus. Staff plan theory, practical and teaching sessions by course day; an enrolled trainee works
 * through them day by day and marks them done; the studio verifies them. Only verified minutes are training hours,
 * and the certificate unlocks when every requirement in yttcProgress is met.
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
    const [lessons, sequences, media, enrollments, progress] = await Promise.all([
      prisma.courseLesson.findMany({ where: { tenantId, courseId }, orderBy: LESSON_ORDER, include: { sequence: { select: { title: true } }, mediaAsset: { select: { title: true, mediaType: true } } } }),
      prisma.sequence.findMany({ where: { tenantId, status: 'PUBLISHED', deletedAt: null }, select: { id: true, title: true, folder: { select: { name: true } } }, orderBy: { title: 'asc' } }),
      prisma.mediaAsset.findMany({ where: { tenantId, deletedAt: null, isArchived: false, mediaStatus: 'READY' }, select: { id: true, title: true, mediaType: true }, orderBy: { title: 'asc' }, take: 1000 }),
      prisma.instituteEnrollment.findMany({ where: { tenantId, courseId, status: { in: ['ACTIVE', 'COMPLETED'] } }, include: { rel_studentId: { select: { fullName: true } }, lessonProgress: true, InstituteCertificate_enrollmentId_back: { select: { number: true } } }, orderBy: { createdAt: 'desc' } }),
      yttcProgress(tenantId, undefined, courseId),
    ]);
    return {
      course: { id: course.id, name: course.name, hours: course.hours, durationDays: course.durationDays, status: course.status },
      lessons: lessons.map(({ sequence, mediaAsset, ...l }) => ({ id: l.id, dayNumber: l.dayNumber, startTime: l.startTime, kind: l.kind, title: l.title, notes: l.notes, minutes: l.minutes, linkUrl: l.linkUrl, sequenceId: l.sequenceId, sequenceTitle: sequence?.title ?? null, mediaAssetId: l.mediaAssetId, mediaTitle: mediaAsset?.title ?? null })),
      sequences: sequences.map((s) => ({ id: s.id, title: s.folder ? `${s.folder.name} / ${s.title}` : s.title })),
      media,
      trainees: enrollments.map((e) => {
        const p = progress.find((x) => x.enrollmentId === e.id);
        return {
          enrollmentId: e.id, studentName: e.rel_studentId.fullName, status: e.status,
          verifiedMinutes: e.trainingMinutes, checks: p?.checks ?? [], certificateNumber: e.InstituteCertificate_enrollmentId_back?.number ?? null,
          records: e.lessonProgress.map((r) => ({ lessonId: r.lessonId, done: !!r.doneAt, doneAt: r.doneAt?.toISOString() ?? null, verified: !!r.verifiedAt })),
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
      if (await tx.courseLessonProgress.count({ where: { tenantId, lessonId: id, OR: [{ doneAt: { not: null } }, { verifiedAt: { not: null } }] } })) bad('A trainee has already completed this lesson, so it cannot be deleted. You can edit it.');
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

  /** Verify lessons for a trainee (they count as training hours), or send them back as not done. */
  async verify(u: AuthenticatedUser, enrollmentId: string, raw: unknown) {
    const tenantId = this.staff(u);
    const b = (raw ?? {}) as { lessonIds?: unknown; verified?: unknown };
    const ids = Array.isArray(b.lessonIds) ? [...new Set(b.lessonIds.map(String))] : [];
    if (!ids.length || ids.length > 1000) bad('Choose the lessons');
    if (typeof b.verified !== 'boolean') bad('Choose verify or not done');
    const result = await serializableTransaction(async (tx) => {
      const e = await tx.instituteEnrollment.findFirst({ where: { id: enrollmentId, tenantId, status: 'ACTIVE' }, include: { InstituteCertificate_enrollmentId_back: { select: { id: true } } } });
      if (!e) throw new NotFoundException('Active enrollment not found');
      if (e.InstituteCertificate_enrollmentId_back) bad('The certificate is already issued');
      const lessons = await tx.courseLesson.findMany({ where: { tenantId, courseId: e.courseId } });
      const chosen = lessons.filter((l) => ids.includes(l.id));
      if (chosen.length !== ids.length) bad('A lesson is not part of this course');
      const now = new Date();
      for (const l of chosen) {
        const key = { lessonId_enrollmentId: { lessonId: l.id, enrollmentId } };
        const old = await tx.courseLessonProgress.findUnique({ where: key });
        if (b.verified && old?.verifiedAt) continue;
        const data = b.verified
          ? { doneAt: old?.doneAt ?? now, verifiedAt: now, verifiedByUserId: u.id, verifiedMinutes: l.minutes }
          : { doneAt: null, verifiedAt: null, verifiedByUserId: null, verifiedMinutes: 0 };
        await tx.courseLessonProgress.upsert({ where: key, create: { ...data, tenantId, lessonId: l.id, enrollmentId }, update: data });
      }
      const sum = await tx.courseLessonProgress.aggregate({ where: { tenantId, enrollmentId, verifiedAt: { not: null } }, _sum: { verifiedMinutes: true } });
      const minutes = sum._sum.verifiedMinutes ?? 0, planned = lessons.reduce((n, l) => n + l.minutes, 0);
      await tx.instituteEnrollment.update({ where: { id: enrollmentId, tenantId }, data: { trainingMinutes: minutes, attendancePercent: planned ? Math.min(100, Math.round((minutes * 100) / planned)) : 0 } });
      return { trainingMinutes: minutes };
    });
    await prisma.auditLog.create({ data: { tenantId, userId: u.id, action: b.verified ? 'YTTC_LESSONS_VERIFIED' : 'YTTC_LESSONS_SENT_BACK', resourceType: 'InstituteEnrollment', resourceId: enrollmentId } });
    return result;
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
    // A day opens once every lesson of the days before it is done.
    const currentDay = lessons.find((l) => !byLesson.get(l.id)?.doneAt)?.dayNumber ?? null;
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
      include: { rel_courseId: { select: { name: true, hours: true, durationDays: true } }, InstituteCertificate_enrollmentId_back: { select: { number: true } } }, orderBy: { createdAt: 'desc' },
    });
    return Promise.all(enrollments.map(async (e) => {
      const [{ lessons, records, byLesson, currentDay, isOpen }, [progress]] = await Promise.all([this.plan(tenantId, e.courseId, e.id), yttcProgress(tenantId, e.id)]);
      const today = dayKey(new Date(), timeZone);
      const doneDays = records.flatMap((r) => (r.doneAt ? [dayKey(r.doneAt, timeZone)] : []));
      const steps = await this.sequenceSteps(tenantId, lessons.flatMap((l) => (l.sequence && !l.sequence.deletedAt && isOpen(l.dayNumber) ? [l.sequence.id] : [])));
      const minutesOf = (f: (id: string) => boolean) => lessons.reduce((n, l) => n + (f(l.id) ? l.minutes : 0), 0);
      return {
        enrollmentId: e.id, courseName: e.rel_courseId.name, status: e.status, certificateNumber: e.InstituteCertificate_enrollmentId_back?.number ?? null,
        requiredMinutes: e.rel_courseId.hours * 60, verifiedMinutes: e.trainingMinutes,
        plannedMinutes: minutesOf(() => true), doneMinutes: minutesOf((id) => !!byLesson.get(id)?.doneAt),
        currentDay, streak: studyStreak(doneDays, today), doneToday: doneDays.filter((d) => d === today).length,
        checks: progress?.checks ?? [], canClaimCertificate: progress?.canClaim ?? false,
        lessons: lessons.map((l) => {
          const r = byLesson.get(l.id), open = isOpen(l.dayNumber);
          const media = open && l.mediaAsset && !l.mediaAsset.deletedAt ? l.mediaAsset : null, seq = open && l.sequence && !l.sequence.deletedAt ? l.sequence : null;
          return {
            id: l.id, dayNumber: l.dayNumber, startTime: l.startTime, kind: l.kind, title: l.title, minutes: l.minutes, open, done: !!r?.doneAt, verified: !!r?.verifiedAt,
            notes: open ? l.notes : null, linkUrl: open ? l.linkUrl : null,
            media: media ? { title: media.title, type: media.mediaType, url: media.mediaType === 'DOCUMENT' ? null : media.url } : null,
            sequence: seq ? { title: seq.title, steps: steps.get(seq.id) ?? [] } : null,
          };
        }),
      };
    }));
  }

  /** The trainee's own open lesson, with its enrollment. */
  private async ownLesson(s: { tenantId: string; studentId: string }, lessonId: string, active: boolean) {
    const lesson = await prisma.courseLesson.findFirst({ where: { id: lessonId, tenantId: s.tenantId }, include: { mediaAsset: true } });
    const e = lesson && (await prisma.instituteEnrollment.findFirst({ where: { tenantId: s.tenantId, studentId: s.studentId, courseId: lesson.courseId, status: active ? 'ACTIVE' : { in: ['ACTIVE', 'COMPLETED'] } } }));
    if (!lesson || !e) throw new NotFoundException('Lesson not found');
    const { isOpen, byLesson } = await this.plan(s.tenantId, lesson.courseId, e.id);
    if (!isOpen(lesson.dayNumber)) throw new ForbiddenException('Finish the earlier days first');
    return { lesson, enrollment: e, record: byLesson.get(lesson.id) };
  }

  async setDone(auth: string | undefined, lessonId: string, body: unknown) {
    const s = await this.trainee(auth);
    const done = (body as { done?: unknown } | null)?.done;
    if (typeof done !== 'boolean') bad('Choose done or not done');
    const { lesson, enrollment, record } = await this.ownLesson(s, lessonId, true);
    if (record?.verifiedAt) bad('The studio has already verified this lesson');
    const data = { doneAt: done ? (record?.doneAt ?? new Date()) : null };
    await prisma.courseLessonProgress.upsert({ where: { lessonId_enrollmentId: { lessonId: lesson.id, enrollmentId: enrollment.id } }, create: { ...data, tenantId: s.tenantId, lessonId: lesson.id, enrollmentId: enrollment.id }, update: data });
    return { done };
  }

  /** PDFs are never public: stream them to the signed-in trainee only. */
  async lessonFile(auth: string | undefined, lessonId: string) {
    const { lesson } = await this.ownLesson(await this.trainee(auth), lessonId, false);
    const m = lesson.mediaAsset;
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
