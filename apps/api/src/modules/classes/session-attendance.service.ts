import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  BatchEnrollmentStatus,
  SessionAttendanceSource,
  SessionAttendanceStatus,
  prisma,
} from '@yogaos/database';
import { effectiveStudentAccessConfig } from "@yogaos/contracts";
import { ONLINE_LATE_AFTER_MS, onlineClassIsOpen } from "../../common/security/class-pass-policy.js";
import { studioLocalDate } from "@yogaos/contracts";
import { classLengthMs, joinStatus, plannedMs, presenceView, STAFF_PREFIX, staffIdentity, studentIdentity, tooShort } from "./online-presence.js";
import type {
  BatchAttendanceSummary,
  BulkMarkSessionAttendanceRequest,
  MarkSessionAttendanceRequest,
  SessionAttendanceRecordDetails,
  SessionAttendanceRosterItem,
  SessionAttendanceRosterResponse,
} from '@yogaos/contracts';
import { AuditService } from '../../common/services/audit.service.js';
import {
  BranchScopeContext,
  assertBranchAllowed,
  assertSessionAccess,
} from '../../common/utils/branch-scope.util.js';
import { serializableTransaction } from '../../common/utils/serializable-transaction.js';
import { SessionsService } from './sessions.service.js';
import { ARRIVAL_LEAD_MINUTES, classForArrival, type CameraCoverage, type CameraMark } from './arrival-window.js';

const ATTENDANCE_INCLUDE = {
  student: { select: { fullName: true, mobilePhone: true } },
  recordedByUser: { select: { fullName: true } },
  session: {
    select: {
      sessionDate: true,
      title: true,
      batchId: true,
      batch: { select: { name: true } },
    },
  },
} as const;

function utcDateKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Notes of the marks an online class sets by itself. Only these are changed later; a mark by a person or the camera stays. */
const JOINED_NOTE = 'Verified online classroom join', NOT_JOINED_NOTE = 'Did not join the online class', LEFT_NOTE = 'In the online class for less than a quarter of it';
const AUTOMATIC_NOTES = [JOINED_NOTE, NOT_JOINED_NOTE, LEFT_NOTE];

@Injectable()
export class SessionAttendanceService {
  constructor(
    private readonly sessionsService: SessionsService,
    private readonly audit: AuditService
  ) {}

  private mapAttendance(row: any): SessionAttendanceRecordDetails {
    return {
      id: row.id,
      tenantId: row.tenantId,
      sessionInstanceId: row.sessionInstanceId,
      batchEnrollmentId: row.batchEnrollmentId ?? null,
      studentId: row.studentId,
      studentName: row.student?.fullName ?? '',
      studentPhone: row.student?.mobilePhone ?? '',
      status: row.status,
      source: row.source,
      recordedAt: row.recordedAt.toISOString(),
      recordedByUserId: row.recordedByUserId ?? null,
      recordedByName: row.recordedByUser?.fullName ?? null,
      notes: row.notes ?? null,
      sessionDate: row.session?.sessionDate ? utcDateKey(row.session.sessionDate) : undefined,
      sessionTitle: row.session?.title ?? null,
      batchId: row.session?.batchId ?? null,
      batchName: row.session?.batch?.name ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private enrollmentCoversDate(
    enrollment: { status: BatchEnrollmentStatus; startDate: Date | null; endDate: Date | null },
    sessionDate: Date
  ): boolean {
    if (enrollment.status !== BatchEnrollmentStatus.ACTIVE) return false;
    const sessionDay = utcDateKey(sessionDate);
    if (enrollment.startDate && utcDateKey(enrollment.startDate) > sessionDay) return false;
    if (enrollment.endDate && utcDateKey(enrollment.endDate) < sessionDay) return false;
    return true;
  }

  /** Batches a teacher is assigned to: as the batch's teacher or on one of its weekly slots. */
  private async assignedBatchIds(tenantId: string, instructorId: string): Promise<string[]> {
    const rows = await prisma.classBatch.findMany({
      where: {
        tenantId,
        deletedAt: null,
        OR: [{ instructorId }, { weeklySlots: { some: { instructorId, isActive: true } } }],
      },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  /**
   * Teachers may take attendance for every class of a batch assigned to them, even one a
   * substitute taught. Returns the scope to use for the session after that check.
   */
  private async attendanceScope(
    tenantId: string,
    session: { branchId: string; instructorId: string; batchId: string | null },
    branchScope?: BranchScopeContext
  ): Promise<BranchScopeContext | undefined> {
    const teacherId = branchScope?.instructorId;
    if (teacherId && teacherId !== session.instructorId && session.batchId) {
      const assigned = await this.assignedBatchIds(tenantId, teacherId);
      if (assigned.includes(session.batchId)) {
        assertBranchAllowed(session.branchId, branchScope);
        const { instructorId: _ignored, ...rest } = branchScope!;
        return rest;
      }
    }
    assertSessionAccess(session, branchScope);
    return branchScope;
  }

  /**
   * Classes to take attendance for: today's and the last few days', newest first, with counts.
   * Teachers see their assigned batches; owners and managers see every batch.
   */
  async myAttendanceClasses(tenantId: string, branchScope: BranchScopeContext | undefined, days = 7) {
    const org = await prisma.organization.findUnique({ where: { id: tenantId }, select: { timezone: true } });
    const tz = org?.timezone || 'Asia/Kolkata';
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const from = new Date(`${today}T00:00:00.000Z`);
    from.setUTCDate(from.getUTCDate() - Math.min(Math.max(days, 1), 31));
    const to = new Date(`${today}T00:00:00.000Z`);
    const teacherId = branchScope?.instructorId;
    const batchIds = teacherId ? await this.assignedBatchIds(tenantId, teacherId) : null;

    const sessions = await prisma.classSessionInstance.findMany({
      where: {
        tenantId,
        batchId: batchIds ? { in: batchIds } : { not: null },
        status: { not: 'CANCELLED' },
        sessionDate: { gte: from, lte: to },
        ...(branchScope && !branchScope.allBranches ? { branchId: { in: branchScope.allowedBranchIds } } : {}),
      },
      select: {
        id: true, batchId: true, sessionDate: true, startTimestamp: true, endTimestamp: true, status: true, deliveryMode: true, title: true,
        batch: { select: { name: true } }, branch: { select: { name: true } }, instructor: { select: { fullName: true } },
      },
      orderBy: { startTimestamp: 'desc' },
      take: 200,
    });
    const ids = sessions.map((x) => x.id);
    const uniqBatchIds = [...new Set(sessions.map((x) => x.batchId!).filter(Boolean))];
    const [marks, enrollments] = await Promise.all([
      ids.length ? prisma.sessionAttendance.findMany({ where: { tenantId, sessionInstanceId: { in: ids } }, select: { sessionInstanceId: true, studentId: true, status: true } }) : Promise.resolve([]),
      uniqBatchIds.length ? prisma.batchEnrollment.findMany({ where: { tenantId, batchId: { in: uniqBatchIds }, status: BatchEnrollmentStatus.ACTIVE, student: { deletedAt: null } }, select: { batchId: true, studentId: true, status: true, startDate: true, endDate: true } }) : Promise.resolve([]),
    ]);
    return sessions.map((x) => {
      const mine = marks.filter((m) => m.sessionInstanceId === x.id);
      const markedIds = new Set(mine.map((m) => m.studentId));
      const eligible = new Set(enrollments.filter((e) => e.batchId === x.batchId && this.enrollmentCoversDate(e, x.sessionDate)).map((e) => e.studentId));
      for (const id of markedIds) eligible.add(id);
      const present = mine.filter((m) => m.status === 'PRESENT' || m.status === 'LATE').length;
      return {
        sessionId: x.id,
        batchId: x.batchId,
        batchName: x.batch?.name ?? 'Class',
        title: x.title || x.batch?.name || 'Class',
        branchName: x.branch.name,
        instructorName: x.instructor.fullName,
        sessionDate: utcDateKey(x.sessionDate),
        isToday: utcDateKey(x.sessionDate) === today,
        startTimestamp: x.startTimestamp.toISOString(),
        endTimestamp: x.endTimestamp.toISOString(),
        status: x.status,
        deliveryMode: x.deliveryMode,
        totalStudents: eligible.size,
        present,
        absent: mine.filter((m) => m.status === 'ABSENT').length,
        excused: mine.filter((m) => m.status === 'EXCUSED').length,
        unmarked: [...eligible].filter((id) => !markedIds.has(id)).length,
      };
    });
  }

  async getSessionRoster(
    tenantId: string,
    sessionId: string,
    branchScope?: BranchScopeContext
  ): Promise<SessionAttendanceRosterResponse> {
    const accessRow = await prisma.classSessionInstance.findFirst({
      where: { id: sessionId, tenantId },
      select: { branchId: true, instructorId: true, batchId: true },
    });
    if (!accessRow) throw new NotFoundException(`Session instance with ID ${sessionId} not found`);
    branchScope = await this.attendanceScope(tenantId, accessRow, branchScope);
    const sessionDetails = await this.sessionsService.getSession(tenantId, sessionId, branchScope);
    const sessionRow = await prisma.classSessionInstance.findFirst({
      where: { id: sessionId, tenantId },
      select: { id: true, batchId: true, sessionDate: true, status: true },
    });
    if (!sessionRow) {
      throw new NotFoundException(`Session instance with ID ${sessionId} not found`);
    }

    const existingAttendance = await prisma.sessionAttendance.findMany({
      where: { tenantId, sessionInstanceId: sessionId },
      include: ATTENDANCE_INCLUDE,
    });
    const attendanceByStudent = new Map(existingAttendance.map((a) => [a.studentId, a]));

    const enrollments = sessionRow.batchId
      ? await prisma.batchEnrollment.findMany({
          where: {
            tenantId,
            batchId: sessionRow.batchId,
            OR: [
              { status: BatchEnrollmentStatus.ACTIVE },
              {
                id: {
                  in: existingAttendance
                    .map((a) => a.batchEnrollmentId)
                    .filter(Boolean) as string[],
                },
              },
            ],
          },
          include: {
            student: {
              select: {
                id: true,
                fullName: true,
                mobilePhone: true,
                email: true,
                hasHealthAlert: true,
                deletedAt: true,
              },
            },
          },
          orderBy: { student: { fullName: 'asc' } },
        })
      : [];

    const itemByStudent = new Map<string, SessionAttendanceRosterItem>();

    for (const enr of enrollments) {
      if (enr.student.deletedAt) continue;
      const marked = attendanceByStudent.get(enr.studentId);
      const isEligible = this.enrollmentCoversDate(enr, sessionRow.sessionDate);
      if (!isEligible && !marked) continue;

      itemByStudent.set(enr.studentId, {
        enrollmentId: enr.id,
        enrollmentStatus: enr.status,
        studentId: enr.studentId,
        studentName: enr.student.fullName,
        studentPhone: enr.student.mobilePhone,
        studentEmail: enr.student.email ?? null,
        hasHealthAlert: Boolean(enr.student.hasHealthAlert),
        attendance: marked ? this.mapAttendance(marked) : null,
      });
    }

    // Preserve any historical/migrated SessionAttendance rows whose student has no batchEnrollment row
    for (const marked of existingAttendance) {
      if (itemByStudent.has(marked.studentId)) continue;
      const student = await prisma.student.findUnique({
        where: { id: marked.studentId },
        select: { fullName: true, mobilePhone: true, email: true, hasHealthAlert: true },
      });
      itemByStudent.set(marked.studentId, {
        enrollmentId: marked.batchEnrollmentId ?? null,
        enrollmentStatus: null,
        studentId: marked.studentId,
        studentName: student?.fullName ?? marked.student?.fullName ?? 'Student',
        studentPhone: student?.mobilePhone ?? marked.student?.mobilePhone ?? '',
        studentEmail: student?.email ?? null,
        hasHealthAlert: Boolean(student?.hasHealthAlert),
        attendance: this.mapAttendance(marked),
      });
    }

    const eligibleStudents = Array.from(itemByStudent.values()).sort((a, b) =>
      a.studentName.localeCompare(b.studentName)
    );

    const summary = {
      totalEligible: eligibleStudents.length,
      present: 0,
      absent: 0,
      late: 0,
      excused: 0,
      unmarked: 0,
    };
    for (const item of eligibleStudents) {
      if (!item.attendance) summary.unmarked++;
      else if (item.attendance.status === 'PRESENT') summary.present++;
      else if (item.attendance.status === 'ABSENT') summary.absent++;
      else if (item.attendance.status === 'LATE') summary.late++;
      else if (item.attendance.status === 'EXCUSED') summary.excused++;
    }

    if (sessionDetails.deliveryMode === 'OFFLINE') return { session: sessionDetails, eligibleStudents, summary };
    const presence = await prisma.onlinePresence.findMany({ where: { sessionInstanceId: sessionId }, orderBy: { joinedAt: 'asc' } });
    const times = { status: sessionDetails.status, startTimestamp: new Date(sessionDetails.startTimestamp), endTimestamp: new Date(sessionDetails.endTimestamp) };
    const classMs = classLengthMs(times, presence), seen = new Map(presence.map((p) => [p.identity, p]));
    const staff = presence.filter((p) => p.identity.startsWith(STAFF_PREFIX));
    const names = new Map((await prisma.user.findMany({ where: { id: { in: staff.map((p) => p.identity.slice(STAFF_PREFIX.length)) } }, select: { id: true, fullName: true } })).map((x) => [staffIdentity(x.id), x.fullName]));
    return {
      session: sessionDetails,
      eligibleStudents: eligibleStudents.map((x) => ({ ...x, online: presenceView(seen.get(studentIdentity(x.studentId)), classMs) })),
      summary,
      staffOnline: staff.map((p) => ({ name: names.get(p.identity) ?? 'Teacher', ...presenceView(p, plannedMs(times))! })),
    };
  }

  async getSessionAttendance(
    tenantId: string,
    sessionId: string,
    branchScope?: BranchScopeContext
  ): Promise<SessionAttendanceRecordDetails[]> {
    const session = await prisma.classSessionInstance.findFirst({
      where: { id: sessionId, tenantId },
      select: { id: true, branchId: true, instructorId: true, batchId: true },
    });
    if (!session) {
      throw new NotFoundException(`Session instance with ID ${sessionId} not found`);
    }
    await this.attendanceScope(tenantId, session, branchScope);

    const rows = await prisma.sessionAttendance.findMany({
      where: { tenantId, sessionInstanceId: sessionId },
      include: ATTENDANCE_INCLUDE,
      orderBy: { student: { fullName: 'asc' } },
    });
    return rows.map((r) => this.mapAttendance(r));
  }

  async recordVerifiedJoin(tenantId: string, sessionId: string, studentId: string) {
    const result = await serializableTransaction(async tx => {
      const now = new Date();
      const session = await tx.classSessionInstance.findFirst({ where: { id: sessionId, tenantId } });
      if (!session?.batchId || session.deliveryMode === 'OFFLINE' ||
          !onlineClassIsOpen(session, now) ||
          !effectiveStudentAccessConfig(session.studentAccessConfig).classTimeAccess) {
        throw new BadRequestException('Class is unavailable');
      }
      const enrollments = await tx.batchEnrollment.findMany({
        where: { tenantId, studentId, batchId: session.batchId, branchId: session.branchId, status: 'ACTIVE' },
      });
      const enrollment = enrollments.find(e => this.enrollmentCoversDate(e, session.sessionDate));
      if (!enrollment) throw new BadRequestException('Active enrollment required');
      const presence = await tx.onlinePresence.findMany({ where: { sessionInstanceId: sessionId } });
      const status = joinStatus(session, presence, presence.find((p) => p.identity === studentIdentity(studentId))?.joinedAt ?? now);
      const created = await tx.sessionAttendance.createMany({
        data: [{
          tenantId, sessionInstanceId: sessionId, studentId, batchEnrollmentId: enrollment.id,
          status, notes: JOINED_NOTE,
        }],
        skipDuplicates: true,
      });
      return { recorded: created.count > 0, branchId: session.branchId, status };
    });
    if (result.recorded) await this.audit.log({
      tenantId, branchId: result.branchId, action: 'SESSION_ATTENDANCE_MARKED',
      resourceType: 'ClassSessionInstance', resourceId: sessionId,
      details: { studentId, status: result.status, verifiedJoin: true },
    });
    return { recorded: result.recorded };
  }

  /**
   * A studio camera recognised this student at a branch: marks them present in the class they came for,
   * or late when more than half of it is over.
   * A mark that is already there (for example from the teacher) is never changed.
   */
  async markByFace(tenantId: string, branchId: string, studentId: string, userId: string, now: Date, branchScope?: BranchScopeContext): Promise<CameraMark | null> {
    assertBranchAllowed(branchId, branchScope);
    const teacherId = branchScope?.instructorId;
    const mark = await serializableTransaction(async (tx) => {
      const [enrollments, sessions] = await Promise.all([
        tx.batchEnrollment.findMany({ where: { tenantId, studentId, status: BatchEnrollmentStatus.ACTIVE } }),
        tx.classSessionInstance.findMany({
          where: {
            tenantId, branchId, deliveryMode: { not: 'ONLINE' }, status: { not: 'CANCELLED' },
            batch: { deletedAt: null, enrollments: { some: { studentId, status: BatchEnrollmentStatus.ACTIVE } } },
            startTimestamp: { lte: new Date(now.getTime() + ARRIVAL_LEAD_MINUTES * 60_000) }, endTimestamp: { gt: now },
            ...(teacherId ? { OR: [{ instructorId: teacherId }, { batch: { OR: [{ instructorId: teacherId }, { weeklySlots: { some: { instructorId: teacherId, isActive: true } } }] } }] } : {}),
          },
          include: { batch: { select: { name: true } } },
        }),
      ]);
      const mine = sessions.flatMap((x) => {
        const enrollment = enrollments.find((e) => e.batchId === x.batchId && this.enrollmentCoversDate(e, x.sessionDate));
        return enrollment ? [{ ...x, enrollmentId: enrollment.id, start: x.startTimestamp.getTime(), end: x.endTimestamp.getTime() }] : [];
      });
      const found = classForArrival(mine, now.getTime(), ARRIVAL_LEAD_MINUTES * 60_000);
      if (!found) return null;
      const { item, tooLate } = found;
      const existing = await tx.sessionAttendance.findUnique({ where: { sessionInstanceId_studentId: { sessionInstanceId: item.id, studentId } }, select: { status: true } });
      const status = tooLate ? 'LATE' : 'PRESENT';
      if (!existing) {
        await tx.sessionAttendance.create({ data: { tenantId, sessionInstanceId: item.id, studentId, batchEnrollmentId: item.enrollmentId, status, source: 'FACE', recordedByUserId: userId, recordedAt: now, notes: 'Recognised by the studio camera' } });
      }
      return { sessionId: item.id, title: item.title || item.batch?.name || 'Class', startsAt: item.startTimestamp.toISOString(), outcome: existing ? 'ALREADY' : 'MARKED', status: existing?.status ?? status } as const;
    });
    if (mark?.outcome === 'MARKED') await this.audit.log({
      tenantId, branchId, userId, action: 'SESSION_ATTENDANCE_MARKED', resourceType: 'ClassSessionInstance', resourceId: mark.sessionId,
      details: { studentId, status: mark.status, camera: true },
    });
    return mark && { title: mark.title, startsAt: mark.startsAt, outcome: mark.outcome, status: mark.status };
  }

  /**
   * Classes that ended in the last day: students with a registered face whom the camera did not see and nobody
   * marked become absent. Classes the camera did not cover, and students without a face, stay with the teacher.
   */
  async markUnseen(now: Date, modelId: string, covered: CameraCoverage) {
    const sessions = await prisma.classSessionInstance.findMany({
      where: {
        batchId: { not: null }, deliveryMode: { not: 'ONLINE' }, status: { not: 'CANCELLED' }, organization: { deletedAt: null },
        endTimestamp: { lte: now, gt: new Date(now.getTime() - 86_400_000) },
        batch: { deletedAt: null, enrollments: { some: { status: BatchEnrollmentStatus.ACTIVE, student: { face: { modelId } } } } },
      },
      include: { batch: { select: { instructorId: true } }, sessionAttendances: { select: { studentId: true } } },
    });
    let marked = 0;
    for (const x of sessions) {
      if (!covered(x.branchId, x.startTimestamp, x.endTimestamp, [x.instructorId, x.batch?.instructorId])) continue;
      const known = { lte: x.startTimestamp };
      const enrollments = await prisma.batchEnrollment.findMany({
        where: {
          tenantId: x.tenantId, batchId: x.batchId!, status: BatchEnrollmentStatus.ACTIVE, createdAt: known,
          studentId: { notIn: x.sessionAttendances.map((a) => a.studentId) },
          student: { deletedAt: null, status: { notIn: ['INACTIVE', 'SUSPENDED', 'LEAD'] }, face: { modelId, createdAt: known } },
        },
      });
      const data = enrollments.filter((e) => this.enrollmentCoversDate(e, x.sessionDate)).map((e) => ({
        tenantId: x.tenantId, sessionInstanceId: x.id, studentId: e.studentId, batchEnrollmentId: e.id, status: 'ABSENT' as const, source: 'FACE' as const, recordedAt: now, notes: 'Not seen by the studio camera',
      }));
      if (!data.length) continue;
      const { count } = await prisma.sessionAttendance.createMany({ data, skipDuplicates: true });
      marked += count;
      if (count) await this.audit.log({ tenantId: x.tenantId, branchId: x.branchId, action: 'SESSION_ATTENDANCE_MARKED', resourceType: 'ClassSessionInstance', resourceId: x.id, details: { status: 'ABSENT', count, camera: true } });
    }
    return marked;
  }

  /**
   * Attendance of online classes from the time people were connected, for classes someone was in during the last day.
   * Joining marks students and the teacher present or late. After the class, less than a quarter of it is an absence,
   * and so is not joining at all. When no staff member was in the room (held elsewhere, video down) nobody becomes
   * absent for not joining. In a hybrid class only those who came online are touched: the others may be at the studio.
   */
  async settleOnlineClasses(now: Date) {
    const recent = await prisma.onlinePresence.findMany({ where: { lastSeenAt: { gte: new Date(now.getTime() - 86_400_000) } }, select: { sessionInstanceId: true }, distinct: ['sessionInstanceId'] });
    let changed = 0;
    for (const { sessionInstanceId } of recent) changed += await this.settleOnlineClass(sessionInstanceId, now);
    return changed;
  }

  private async settleOnlineClass(sessionId: string, now: Date) {
    const x = await prisma.classSessionInstance.findUnique({
      where: { id: sessionId },
      include: { onlinePresence: true, sessionAttendances: true, batch: { select: { name: true } }, organization: { select: { timezone: true, deletedAt: true } } },
    });
    if (!x || x.organization.deletedAt || x.status === 'CANCELLED' || x.deliveryMode === 'OFFLINE') return 0;
    const presence = x.onlinePresence, over = x.status === 'COMPLETED' || x.endTimestamp <= now;
    const held = presence.some((p) => p.identity.startsWith(STAFF_PREFIX)), classMs = classLengthMs(x, presence);
    const seen = new Map(presence.map((p) => [p.identity, p])), marks = new Map(x.sessionAttendances.map((a) => [a.studentId, a]));
    let changed = 0;
    const note = async (action: string, resourceType: string, resourceId: string, details: Record<string, unknown>) => {
      changed++;
      await this.audit.log({ tenantId: x.tenantId, branchId: x.branchId, action, resourceType, resourceId, details: { ...details, online: true } });
    };

    const enrollments = x.batchId ? await prisma.batchEnrollment.findMany({
      where: { tenantId: x.tenantId, batchId: x.batchId, branchId: x.branchId, status: BatchEnrollmentStatus.ACTIVE, student: { deletedAt: null, status: { notIn: ['INACTIVE', 'SUSPENDED', 'LEAD'] } } },
    }) : [];
    const canJoin = effectiveStudentAccessConfig(x.studentAccessConfig).classTimeAccess, done = new Set<string>();
    for (const e of enrollments) {
      if (done.has(e.studentId) || !this.enrollmentCoversDate(e, x.sessionDate)) continue;
      done.add(e.studentId);
      const was = seen.get(studentIdentity(e.studentId)), mark = marks.get(e.studentId);
      if (mark && (mark.recordedByUserId || mark.source !== 'ROSTER' || !AUTOMATIC_NOTES.includes(mark.notes ?? ''))) continue;
      const missed = !was && over && held && canJoin && x.deliveryMode === 'ONLINE' && e.createdAt <= x.startTimestamp;
      if (!was && !missed) continue;
      const status = !was || (over && held && tooShort(was, classMs)) ? 'ABSENT' as const : joinStatus(x, presence, was.joinedAt);
      if (mark?.status === status) continue;
      const data = { status, notes: !was ? NOT_JOINED_NOTE : status === 'ABSENT' ? LEFT_NOTE : JOINED_NOTE };
      const { count } = mark
        ? await prisma.sessionAttendance.updateMany({ where: { id: mark.id, status: mark.status, recordedByUserId: null }, data })
        : await prisma.sessionAttendance.createMany({ data: [{ ...data, tenantId: x.tenantId, sessionInstanceId: x.id, studentId: e.studentId, batchEnrollmentId: e.id, recordedAt: was?.joinedAt ?? now }], skipDuplicates: true });
      if (count) await note('SESSION_ATTENDANCE_MARKED', 'ClassSessionInstance', x.id, { studentId: e.studentId, status });
    }

    // The teacher of the class. When someone else of the studio hosted it, the owner decides.
    const teacher = seen.get(staffIdentity(x.instructorId));
    if (teacher || (over && !held && x.deliveryMode === 'ONLINE')) {
      const status = !teacher || (over && tooShort(teacher, plannedMs(x))) ? 'ABSENT' : teacher.joinedAt.getTime() - x.startTimestamp.getTime() > ONLINE_LATE_AFTER_MS ? 'LATE' : 'PRESENT';
      const where = { teacherId: x.instructorId, sessionInstanceId: x.id };
      const mark = await prisma.teacherAttendance.findUnique({ where: { teacherId_sessionInstanceId: where } });
      const details = { status, title: x.title || x.batch?.name || 'Class', startsAt: x.startTimestamp.toISOString() };
      if (!mark) {
        const { count } = await prisma.teacherAttendance.createMany({
          data: [{ ...where, tenantId: x.tenantId, branchId: x.branchId, title: details.title, startsAt: x.startTimestamp, date: studioLocalDate(x.startTimestamp, x.organization.timezone), minutes: Math.round(plannedMs(x) / 60_000), status, seenAt: teacher?.joinedAt ?? null }],
          skipDuplicates: true,
        });
        if (count) await note('TEACHER_ATTENDANCE_MARKED', 'User', x.instructorId, details);
      } else if (!mark.recordedByUserId && !mark.byCamera && mark.status !== status) {
        const { count } = await prisma.teacherAttendance.updateMany({ where: { id: mark.id, recordedByUserId: null, byCamera: false }, data: { status } });
        if (count) await note('TEACHER_ATTENDANCE_MARKED', 'User', x.instructorId, details);
      }
    }
    return changed;
  }

  async markAttendance(
    tenantId: string,
    sessionId: string,
    studentId: string,
    data: MarkSessionAttendanceRequest,
    userId: string,
    branchScope?: BranchScopeContext
  ): Promise<SessionAttendanceRecordDetails> {
    const results = await this.bulkMarkAttendance(
      tenantId,
      sessionId,
      { records: [{ studentId, status: data.status, notes: data.notes }] },
      userId,
      branchScope
    );
    return results[0];
  }

  async bulkMarkAttendance(
    tenantId: string,
    sessionId: string,
    data: BulkMarkSessionAttendanceRequest,
    userId: string,
    branchScope?: BranchScopeContext
  ): Promise<SessionAttendanceRecordDetails[]> {
    const session = await prisma.classSessionInstance.findFirst({
      where: { id: sessionId, tenantId },
      select: {
        id: true,
        tenantId: true,
        branchId: true,
        batchId: true,
        instructorId: true,
        sessionDate: true,
        status: true,
      },
    });
    if (!session) {
      throw new NotFoundException(`Session instance with ID ${sessionId} not found`);
    }
    branchScope = await this.attendanceScope(tenantId, session, branchScope);

    if (session.status === 'CANCELLED') {
      throw new BadRequestException('Cannot record attendance for a cancelled session.');
    }

    const isCompletedCorrection = session.status === 'COMPLETED';
    const studentIds = Array.from(new Set(data.records.map((r) => r.studentId)));

    const students = await prisma.student.findMany({
      where: { id: { in: studentIds }, tenantId, deletedAt: null },
      select: { id: true },
    });
    const validStudentIds = new Set(students.map((s) => s.id));
    for (const sid of studentIds) {
      if (!validStudentIds.has(sid)) {
        throw new NotFoundException(`Student ${sid} not found in this organization.`);
      }
    }

    const enrollments = session.batchId
      ? await prisma.batchEnrollment.findMany({
          where: {
            tenantId,
            batchId: session.batchId,
            studentId: { in: studentIds },
          },
          orderBy: { enrolledAt: 'desc' },
        })
      : [];

    const existingRows = await prisma.sessionAttendance.findMany({
      where: { tenantId, sessionInstanceId: sessionId, studentId: { in: studentIds } },
      include: ATTENDANCE_INCLUDE,
    });
    const existingByStudent = new Map(existingRows.map((r) => [r.studentId, r]));

    const resolvedEnrollments = new Map<string, string | null>();
    for (const item of data.records) {
      const studentEnrollments = enrollments.filter((e) => e.studentId === item.studentId);
      const activeCovering = studentEnrollments.find((e) =>
        this.enrollmentCoversDate(e, session.sessionDate)
      );
      const existingAttendance = existingByStudent.get(item.studentId);

      if (activeCovering) {
        resolvedEnrollments.set(item.studentId, activeCovering.id);
        continue;
      }

      if (isCompletedCorrection && (existingAttendance || studentEnrollments.length > 0)) {
        resolvedEnrollments.set(
          item.studentId,
          existingAttendance?.batchEnrollmentId ?? studentEnrollments[0]?.id ?? null
        );
        continue;
      }

      throw new BadRequestException(
        'Student does not have an active batch enrollment covering this session date.'
      );
    }

    const now = new Date();
    const changedRecords: typeof data.records = [];
    const savedRows = await serializableTransaction(async (tx) => {
      const out: any[] = [];
      for (const item of data.records) {
        const existing = existingByStudent.get(item.studentId);
        const normalizedNotes = item.notes === undefined ? existing?.notes ?? null : item.notes?.trim() || null;
        // True idempotency: if status and notes are unchanged, return existing row without rewriting or double-auditing.
        if (existing && existing.status === item.status && (existing.notes ?? null) === normalizedNotes) {
          out.push(existing);
          continue;
        }
        changedRecords.push(item);
        const enrollmentId = resolvedEnrollments.get(item.studentId) ?? null;
        const source = isCompletedCorrection
          ? SessionAttendanceSource.ADMIN_CORRECTION
          : SessionAttendanceSource.ROSTER;

        const row = await tx.sessionAttendance.upsert({
          where: {
            sessionInstanceId_studentId: {
              sessionInstanceId: sessionId,
              studentId: item.studentId,
            },
          },
          create: {
            tenantId,
            sessionInstanceId: sessionId,
            batchEnrollmentId: enrollmentId,
            studentId: item.studentId,
            status: item.status as SessionAttendanceStatus,
            source,
            recordedAt: now,
            recordedByUserId: userId,
            notes: item.notes?.trim() || null,
          },
          update: {
            batchEnrollmentId: enrollmentId ?? undefined,
            status: item.status as SessionAttendanceStatus,
            source,
            recordedAt: now,
            recordedByUserId: userId,
            notes: item.notes === undefined ? undefined : item.notes?.trim() || null,
          },
          include: ATTENDANCE_INCLUDE,
        });
        out.push(row);
      }
      return out;
    });

    if (changedRecords.length > 0) {
      await this.audit.log({
        tenantId,
        branchId: session.branchId,
        userId,
        action: isCompletedCorrection
          ? 'SESSION_ATTENDANCE_CORRECTED'
          : 'SESSION_ATTENDANCE_MARKED',
        resourceType: 'ClassSessionInstance',
        resourceId: sessionId,
        details: {
          count: changedRecords.length,
          records: changedRecords.map((r) => ({ studentId: r.studentId, status: r.status })),
        },
      });
    }

    return savedRows.map((r) => this.mapAttendance(r));
  }

  async getEnrollmentAttendanceHistory(
    tenantId: string,
    enrollmentId: string,
    branchScope?: BranchScopeContext
  ): Promise<SessionAttendanceRecordDetails[]> {
    const enrollment = await prisma.batchEnrollment.findFirst({
      where: { id: enrollmentId, tenantId },
      select: { id: true, branchId: true },
    });
    if (!enrollment) {
      throw new NotFoundException('Batch enrollment not found');
    }
    assertBranchAllowed(enrollment.branchId, branchScope);

    const rows = await prisma.sessionAttendance.findMany({
      where: { tenantId, batchEnrollmentId: enrollmentId },
      include: ATTENDANCE_INCLUDE,
      orderBy: { session: { sessionDate: 'desc' } },
    });
    return rows.map((r) => this.mapAttendance(r));
  }

  async getStudentAttendanceHistory(
    tenantId: string,
    studentId: string,
    branchScope?: BranchScopeContext
  ): Promise<SessionAttendanceRecordDetails[]> {
    const student = await prisma.student.findFirst({
      where: { id: studentId, tenantId, deletedAt: null },
      select: { id: true },
    });
    if (!student) {
      throw new NotFoundException('Student not found');
    }

    const rows = await prisma.sessionAttendance.findMany({
      where: {
        tenantId,
        studentId,
        ...(branchScope && !branchScope.allBranches
          ? { session: { branchId: { in: branchScope.allowedBranchIds } } }
          : {}),
      },
      include: ATTENDANCE_INCLUDE,
      orderBy: { session: { sessionDate: 'desc' } },
    });
    return rows.map((r) => this.mapAttendance(r));
  }

  async getBatchAttendanceSummary(
    tenantId: string,
    batchId: string,
    branchScope?: BranchScopeContext
  ): Promise<BatchAttendanceSummary> {
    const batch = await prisma.classBatch.findFirst({
      where: { id: batchId, tenantId },
      select: { id: true, branchId: true },
    });
    if (!batch) {
      throw new NotFoundException('Batch not found');
    }
    assertBranchAllowed(batch.branchId, branchScope);

    const [activeEnrollments, totalEnrollments, totalSessions, completedSessions, grouped] =
      await Promise.all([
        prisma.batchEnrollment.count({
          where: { tenantId, batchId, status: BatchEnrollmentStatus.ACTIVE },
        }),
        prisma.batchEnrollment.count({ where: { tenantId, batchId } }),
        prisma.classSessionInstance.count({
          where: { tenantId, batchId, status: { not: 'CANCELLED' } },
        }),
        prisma.classSessionInstance.count({
          where: { tenantId, batchId, status: 'COMPLETED' },
        }),
        prisma.sessionAttendance.groupBy({
          by: ['status'],
          where: { tenantId, session: { batchId } },
          _count: { _all: true },
        }),
      ]);

    const counts = {
      present: 0,
      absent: 0,
      late: 0,
      excused: 0,
      totalMarked: 0,
    };
    for (const g of grouped) {
      const n = g._count._all;
      counts.totalMarked += n;
      if (g.status === 'PRESENT') counts.present = n;
      else if (g.status === 'ABSENT') counts.absent = n;
      else if (g.status === 'LATE') counts.late = n;
      else if (g.status === 'EXCUSED') counts.excused = n;
    }

    return {
      batchId,
      activeEnrollments,
      totalEnrollments,
      totalSessions,
      completedSessions,
      attendanceCounts: counts,
    };
  }
}
