import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { prisma } from '@yogaos/database';
import { studioInstant, studioLocalDate } from '@yogaos/contracts';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
import { AuditService } from '../../common/services/audit.service.js';
import { applyBranchFilter, extractUserBranchScope } from '../../common/utils/branch-scope.util.js';
import { classForArrival, type CameraCoverage, type CameraMark } from '../classes/arrival-window.js';
import { CourseSyllabusService } from '../institute/course-syllabus.service.js';
import { loadTeacherClasses, studioTimezone, teacherPay } from './teacher-classes.js';

const MINUTE = 60_000, DAY = 86_400_000;
/** A teacher may arrive this long before a class. */
const LEAD = 60 * MINUTE;
/** Up to this long after the start is still on time. */
const GRACE = 10 * MINUTE;
/** A teacher stays in the studio between classes this close together and need not show their face again. */
const NEXT_CLASS_GAP = 30 * MINUTE;
const STATUSES = ['PRESENT', 'LATE', 'ABSENT', 'LEAVE'];

type Due = { sessionInstanceId: string | null; lessonId: string | null; title: string; branchId: string; start: number; end: number; held: boolean };

@Injectable()
export class TeacherAttendanceService {
  constructor(private readonly syllabus: CourseSyllabusService, private readonly audit: AuditService) {}

  /** Classes at the studio this teacher has around `now`: dated sessions and the YTTC lessons of today's course day. */
  private async due(tenantId: string, teacherId: string, now: Date, from: Date, to: Date): Promise<Due[]> {
    const [sessions, lessons] = await Promise.all([
      prisma.classSessionInstance.findMany({ where: { tenantId, instructorId: teacherId, deliveryMode: { not: 'ONLINE' }, status: { not: 'CANCELLED' }, startTimestamp: { lte: to }, endTimestamp: { gte: from } }, include: { batch: { select: { name: true } } } }),
      this.syllabus.teachingToday(tenantId, teacherId, now),
    ]);
    return [
      ...sessions.map((s) => ({ sessionInstanceId: s.id, lessonId: null, title: s.title || s.batch?.name || 'Class', branchId: s.branchId, start: s.startTimestamp.getTime(), end: s.endTimestamp.getTime(), held: true })),
      ...lessons.map((l) => ({ sessionInstanceId: null, lessonId: l.id, title: l.title, branchId: l.branchId, start: l.startsAt.getTime(), end: l.startsAt.getTime() + l.minutes * MINUTE, held: l.held })),
    ].sort((a, b) => a.start - b.start);
  }

  private row(tenantId: string, teacherId: string, c: Due, timezone: string) {
    return { tenantId, teacherId, sessionInstanceId: c.sessionInstanceId, lessonId: c.lessonId, date: studioLocalDate(new Date(c.start), timezone), branchId: c.branchId, title: c.title, startsAt: new Date(c.start), minutes: Math.round((c.end - c.start) / MINUTE) };
  }

  /** The studio camera recognised a teacher: marks the class they came for and the ones that follow without a break. */
  async markByFace(tenantId: string, branchId: string, teacherId: string, userId: string, now: Date): Promise<CameraMark[]> {
    const timezone = await studioTimezone(tenantId);
    const classes = (await this.due(tenantId, teacherId, now, now, new Date(now.getTime() + DAY / 2))).filter((c) => c.branchId === branchId);
    const first = classForArrival(classes, now.getTime(), LEAD)?.item;
    if (!first) return [];
    const chain = [first];
    for (const c of classes) if (c.start >= chain.at(-1)!.end && c.start - chain.at(-1)!.end <= NEXT_CLASS_GAP) chain.push(c);
    const marks: CameraMark[] = [];
    for (const c of chain) {
      const status = now.getTime() <= c.start + GRACE ? 'PRESENT' : 'LATE', row = this.row(tenantId, teacherId, c, timezone);
      const { count } = await prisma.teacherAttendance.createMany({ data: [{ ...row, status, byCamera: true, seenAt: now, recordedByUserId: userId }], skipDuplicates: true });
      const saved = count ? status : (await prisma.teacherAttendance.findFirstOrThrow({ where: { tenantId, teacherId, ...(c.sessionInstanceId ? { sessionInstanceId: c.sessionInstanceId } : { lessonId: c.lessonId, date: row.date }) }, select: { status: true } })).status;
      if (count) await this.audit.log({ tenantId, branchId, userId, action: 'TEACHER_ATTENDANCE_MARKED', resourceType: 'User', resourceId: teacherId, details: { status, title: c.title, startsAt: row.startsAt.toISOString(), camera: true } });
      marks.push({ title: c.title, startsAt: row.startsAt.toISOString(), outcome: count ? 'MARKED' : 'ALREADY', status: saved });
    }
    return marks;
  }

  /** Classes that ended in the last day: a teacher with a registered face whom the camera did not see is absent. */
  async markUnseen(now: Date, modelId: string, covered: CameraCoverage) {
    const faces = await prisma.staffFace.findMany({ where: { modelId, organization: { deletedAt: null } }, select: { tenantId: true, userId: true, createdAt: true, organization: { select: { timezone: true } } } });
    let marked = 0;
    for (const f of faces) {
      const missed = (await this.due(f.tenantId, f.userId, now, new Date(now.getTime() - DAY), now)).filter((c) =>
        c.held && c.end <= now.getTime() && c.start >= f.createdAt.getTime() && covered(c.branchId, new Date(c.start), new Date(c.end), []));
      if (!missed.length) continue;
      const { count } = await prisma.teacherAttendance.createMany({ data: missed.map((c) => ({ ...this.row(f.tenantId, f.userId, c, f.organization.timezone), status: 'ABSENT', byCamera: true })), skipDuplicates: true });
      marked += count;
      if (count) await this.audit.log({ tenantId: f.tenantId, action: 'TEACHER_ATTENDANCE_MARKED', resourceType: 'User', resourceId: f.userId, details: { status: 'ABSENT', count, camera: true } });
    }
    return marked;
  }

  /** Attendance of every teacher for a period, with what it changes in their pay. */
  async report(u: AuthenticatedUser, from?: string, to?: string) {
    const tenantId = u.activeTenantId!, start = new Date(from ?? ''), end = new Date(to ?? '');
    if (!(start < end) || end.getTime() - start.getTime() > 100 * DAY) throw new BadRequestException('Choose a period of up to three months');
    const filter = applyBranchFilter('branchId', undefined, extractUserBranchScope(u));
    const [timezone, classes] = await Promise.all([studioTimezone(tenantId), loadTeacherClasses(tenantId, start, end, filter)]);
    const ids = [...new Set(classes.map((c) => c.teacherId))];
    const [users, profiles, faces] = await Promise.all([
      prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true }, orderBy: { fullName: 'asc' } }),
      prisma.instructorProfile.findMany({ where: { tenantId, userId: { in: ids } } }),
      prisma.staffFace.findMany({ where: { tenantId, userId: { in: ids } }, select: { userId: true } }),
    ]);
    return { teachers: users.map((t) => {
      const mine = classes.filter((c) => c.teacherId === t.id), pay = teacherPay(mine, profiles.find((p) => p.userId === t.id), start, end, timezone);
      return {
        teacherId: t.id, name: t.fullName, faceRegistered: faces.some((f) => f.userId === t.id), payModel: pay.payModel,
        present: pay.present, late: pay.late, absent: pay.absent, leave: pay.leave, unmarked: pay.unmarked, paidHours: pay.totalHours, attendanceCut: pay.attendanceCut, payAmount: pay.baseAmount,
        classes: mine.filter((c) => c.ended || c.status).reverse().map((c) => ({ key: c.key, kind: c.kind, title: c.title, startsAt: c.startsAt.toISOString(), minutes: c.minutes, branchName: c.branchName, online: c.online, status: c.status, byCamera: c.byCamera, seenAt: c.seenAt?.toISOString() ?? null, paid: c.paid, onlineMinutes: c.onlineMinutes ?? null })),
      };
    }) };
  }

  /** The studio corrects a mark or fills in a class the camera did not cover. */
  async setStatus(u: AuthenticatedUser, raw: unknown) {
    const tenantId = u.activeTenantId!, b = (raw ?? {}) as { teacherId?: unknown; key?: unknown; status?: unknown };
    const status = String(b.status ?? ''), key = String(b.key ?? ''), teacherId = String(b.teacherId ?? '');
    if (!STATUSES.includes(status)) throw new BadRequestException('Choose present, late, absent or paid leave');
    if (teacherId === u.id && u.activeRole !== 'OWNER') throw new ForbiddenException('Your own attendance can be changed only by the owner');
    const [kind, id = '', date = ''] = key.split(':');
    let around: Date;
    if (kind === 'session') {
      const session = await prisma.classSessionInstance.findFirst({ where: { id, tenantId }, select: { startTimestamp: true } });
      if (!session) throw new NotFoundException('Class not found');
      around = session.startTimestamp;
    } else {
      if (kind !== 'lesson' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) throw new NotFoundException('Class not found');
      around = studioInstant(date, '12:00', await studioTimezone(tenantId));
    }
    const filter = applyBranchFilter('branchId', undefined, extractUserBranchScope(u));
    const c = (await loadTeacherClasses(tenantId, new Date(around.getTime() - DAY), new Date(around.getTime() + DAY), filter, teacherId)).find((x) => x.key === key);
    if (!c) throw new NotFoundException('Class not found');
    if (c.startsAt > new Date() && status !== 'LEAVE') throw new BadRequestException('This class has not started yet');
    const timezone = await studioTimezone(tenantId);
    const row = this.row(tenantId, teacherId, { sessionInstanceId: c.kind === 'SESSION' ? id : null, lessonId: c.kind === 'YTTC' ? id : null, title: c.title, branchId: c.branchId, start: c.startsAt.getTime(), end: c.startsAt.getTime() + c.minutes * MINUTE, held: true }, timezone);
    const change = { status, byCamera: false, recordedByUserId: u.id };
    await prisma.teacherAttendance.upsert({
      where: c.kind === 'SESSION' ? { teacherId_sessionInstanceId: { teacherId, sessionInstanceId: id } } : { teacherId_lessonId_date: { teacherId, lessonId: id, date: row.date } },
      create: { ...row, ...change }, update: change,
    });
    await this.audit.log({ tenantId, branchId: c.branchId, userId: u.id, action: 'TEACHER_ATTENDANCE_CHANGED', resourceType: 'User', resourceId: teacherId, details: { from: c.status, to: status, title: c.title, startsAt: c.startsAt.toISOString() } });
    return { saved: true };
  }
}
