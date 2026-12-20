import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  prisma,
  BatchEnrollmentStatus,
  ClassRecordingStatus,
  ClassRecordingVisibility,
  LocationCheckInOutcome,
  SessionAttendanceStatus,
} from '@yogaos/database';
import {
  EngagementSettingsSchema,
  type ClassRecordingView,
  type CreateClassRecordingRequest,
  type CreatePracticeLogRequest,
  type EngagementSettings,
  type LocationCheckInRequest,
  type LocationCheckInResult,
  type LocationExceptionView,
  type ResolveLocationExceptionRequest,
  type StudentEngagementBundle,
  type StudentPracticeSummary,
  type StudentRewardBadgeView,
  type UpdateBranchLocationSettingsRequest,
  type UpdateClassRecordingRequest,
} from '@yogaos/contracts';
import { AuditService } from '../../common/services/audit.service.js';
import {
  computePracticeStreaks,
  evaluateEligibleRewards,
  haversineDistanceMeters,
  isLiveKitEgressConfigured,
} from './engagement.utils.js';

function toStudioDateKey(date: Date, timezone = 'Asia/Kolkata'): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const get = (t: string) => parts.find((p) => p.type === t)?.value || '00';
    return `${get('year')}-${get('month')}-${get('day')}`;
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

@Injectable()
export class EngagementService {
  constructor(private readonly audit: AuditService) {}

  async getSettings(tenantId: string): Promise<EngagementSettings> {
    const org = await prisma.organization.findUnique({
      where: { id: tenantId },
      select: { settings: true },
    });
    const raw = (org?.settings as Record<string, any> | null)?.studentEngagement ?? {};
    const parsed = EngagementSettingsSchema.safeParse(raw);
    return parsed.success ? parsed.data : EngagementSettingsSchema.parse({});
  }

  async updateSettings(
    tenantId: string,
    actorUserId: string,
    rawInput: unknown
  ): Promise<EngagementSettings> {
    const settings = EngagementSettingsSchema.parse(rawInput);
    const org = await prisma.organization.findUnique({
      where: { id: tenantId },
      select: { settings: true },
    });
    if (!org) throw new NotFoundException('Organization not found.');
    const existing = (org.settings as Record<string, any> | null) ?? {};

    await prisma.organization.update({
      where: { id: tenantId },
      data: {
        settings: {
          ...existing,
          studentEngagement: settings,
        },
      },
    });

    await this.audit.log({
      tenantId,
      userId: actorUserId,
      action: 'ENGAGEMENT_SETTINGS_UPDATED',
      resourceType: 'Organization',
      resourceId: tenantId,
      details: settings,
    });

    return settings;
  }

  // ---- 7A: Class Recordings ----
  async listStaffRecordings(
    tenantId: string,
    sessionInstanceId?: string
  ): Promise<ClassRecordingView[]> {
    const rows = await prisma.classRecording.findMany({
      where: {
        tenantId,
        deletedAt: null,
        ...(sessionInstanceId ? { sessionInstanceId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return this.hydrateRecordings(tenantId, rows);
  }

  async listStudentRecordings(
    tenantId: string,
    studentId: string
  ): Promise<ClassRecordingView[]> {
    const settings = await this.getSettings(tenantId);
    if (!settings.recordingsEnabled) return [];

    const enrollments = await prisma.batchEnrollment.findMany({
      where: {
        tenantId,
        studentId,
        status: { in: [BatchEnrollmentStatus.ACTIVE, BatchEnrollmentStatus.COMPLETED] },
      },
      select: { batchId: true },
    });
    const batchIds = enrollments.map((e) => e.batchId);
    if (batchIds.length === 0) return [];

    const now = new Date();
    const rows = await prisma.classRecording.findMany({
      where: {
        tenantId,
        deletedAt: null,
        batchId: { in: batchIds },
        visibility: ClassRecordingVisibility.ENROLLED_STUDENTS,
        status: { in: [ClassRecordingStatus.READY, ClassRecordingStatus.PROCESSING] },
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return this.hydrateRecordings(tenantId, rows);
  }

  private async hydrateRecordings(
    tenantId: string,
    rows: Array<any>
  ): Promise<ClassRecordingView[]> {
    if (rows.length === 0) return [];
    const sessionIds = [...new Set(rows.map((r) => r.sessionInstanceId))];
    const sessions = await prisma.classSessionInstance.findMany({
      where: { id: { in: sessionIds }, tenantId },
      include: {
        batch: { select: { name: true } },
        classType: { select: { name: true } },
        instructor: { select: { fullName: true } },
      },
    });
    const sMap = new Map(sessions.map((s) => [s.id, s]));
    const now = Date.now();
    const providerConfigured = isLiveKitEgressConfigured();

    return rows.map((r) => {
      const s = sMap.get(r.sessionInstanceId);
      const isExpired = Boolean(r.expiresAt && new Date(r.expiresAt).getTime() <= now);
      return {
        id: r.id,
        sessionInstanceId: r.sessionInstanceId,
        sessionTitle: s?.title || s?.classType?.name || 'Class Session',
        batchId: r.batchId,
        batchName: s?.batch?.name ?? null,
        instructorName: s?.instructor?.fullName ?? null,
        title: r.title,
        description: r.description,
        durationSeconds: r.durationSeconds,
        mediaUrl: r.status === 'READY' && !isExpired ? r.mediaUrl : null,
        status: r.status,
        visibility: r.visibility,
        consentAcknowledged: r.consentAcknowledged,
        expiresAt: r.expiresAt ? new Date(r.expiresAt).toISOString() : null,
        isExpired,
        failureReason: r.failureReason,
        createdAt: new Date(r.createdAt).toISOString(),
        providerConfigured,
      };
    });
  }

  async createRecording(
    tenantId: string,
    actorUserId: string,
    actorRole: string,
    dto: CreateClassRecordingRequest
  ): Promise<ClassRecordingView> {
    if (!dto.consentAcknowledged) {
      throw new BadRequestException(
        'Recording consent acknowledgement is required before creating or starting a recording.'
      );
    }

    const session = await prisma.classSessionInstance.findFirst({
      where: { id: dto.sessionInstanceId, tenantId },
      select: { id: true, branchId: true, batchId: true, instructorId: true },
    });
    if (!session) throw new NotFoundException('Class session not found.');

    if (
      (actorRole === 'INSTRUCTOR' || actorRole === 'THERAPIST') &&
      session.instructorId !== actorUserId
    ) {
      throw new ForbiddenException('You can only manage recordings for your assigned classes.');
    }

    const hasMedia = Boolean(dto.mediaUrl);
    const providerConfigured = isLiveKitEgressConfigured();
    const initialStatus = hasMedia
      ? ClassRecordingStatus.READY
      : providerConfigured
      ? ClassRecordingStatus.PROCESSING
      : ClassRecordingStatus.FAILED;

    const rec = await prisma.classRecording.create({
      data: {
        tenantId,
        branchId: session.branchId,
        batchId: session.batchId,
        sessionInstanceId: session.id,
        instructorId: session.instructorId,
        title: dto.title.trim(),
        description: dto.description?.trim() || null,
        mediaUrl: dto.mediaUrl?.trim() || null,
        durationSeconds: dto.durationSeconds ?? null,
        visibility: dto.visibility as ClassRecordingVisibility,
        consentAcknowledged: true,
        consentAcknowledgedAt: new Date(),
        expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
        status: initialStatus,
        failureReason:
          !hasMedia && !providerConfigured
            ? 'LiveKit egress/recording storage is not configured in this environment. Attach a ready recording URL or configure LiveKit egress.'
            : null,
        createdByUserId: actorUserId,
      },
    });

    await this.audit.log({
      tenantId,
      branchId: session.branchId,
      userId: actorUserId,
      action: 'CLASS_RECORDING_CREATED',
      resourceType: 'ClassRecording',
      resourceId: rec.id,
      details: { sessionInstanceId: session.id, status: rec.status, visibility: rec.visibility },
    });

    const [view] = await this.hydrateRecordings(tenantId, [rec]);
    return view;
  }

  async updateRecording(
    tenantId: string,
    recordingId: string,
    actorUserId: string,
    actorRole: string,
    dto: UpdateClassRecordingRequest
  ): Promise<ClassRecordingView> {
    const existing = await prisma.classRecording.findFirst({
      where: { id: recordingId, tenantId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Recording not found.');
    if (
      (actorRole === 'INSTRUCTOR' || actorRole === 'THERAPIST') &&
      existing.instructorId !== actorUserId
    ) {
      throw new ForbiddenException('You can only edit recordings for your assigned classes.');
    }

    const updated = await prisma.classRecording.update({
      where: { id: existing.id },
      data: {
        ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
        ...(dto.description !== undefined ? { description: dto.description?.trim() || null } : {}),
        ...(dto.mediaUrl !== undefined ? { mediaUrl: dto.mediaUrl?.trim() || null } : {}),
        ...(dto.durationSeconds !== undefined ? { durationSeconds: dto.durationSeconds } : {}),
        ...(dto.status !== undefined ? { status: dto.status as ClassRecordingStatus } : {}),
        ...(dto.visibility !== undefined
          ? { visibility: dto.visibility as ClassRecordingVisibility }
          : {}),
        ...(dto.expiresAt !== undefined
          ? { expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null }
          : {}),
        ...(dto.failureReason !== undefined
          ? { failureReason: dto.failureReason?.trim() || null }
          : {}),
      },
    });
    const [view] = await this.hydrateRecordings(tenantId, [updated]);
    return view;
  }

  async deleteRecording(
    tenantId: string,
    recordingId: string,
    actorUserId: string,
    actorRole: string
  ) {
    const existing = await prisma.classRecording.findFirst({
      where: { id: recordingId, tenantId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Recording not found.');
    if (
      (actorRole === 'INSTRUCTOR' || actorRole === 'THERAPIST') &&
      existing.instructorId !== actorUserId
    ) {
      throw new ForbiddenException('You can only delete recordings for your assigned classes.');
    }

    await prisma.classRecording.update({
      where: { id: existing.id },
      data: { status: ClassRecordingStatus.DELETED, deletedAt: new Date(), mediaUrl: null },
    });

    await this.audit.log({
      tenantId,
      branchId: existing.branchId,
      userId: actorUserId,
      action: 'CLASS_RECORDING_DELETED',
      resourceType: 'ClassRecording',
      resourceId: existing.id,
    });

    return { deleted: true };
  }

  // ---- 7B: Student Practice Tracking ----
  async getStudentPracticeSummary(
    tenantId: string,
    studentId: string
  ): Promise<StudentPracticeSummary> {
    const org = await prisma.organization.findUnique({
      where: { id: tenantId },
      select: { timezone: true },
    });
    const tz = org?.timezone || 'Asia/Kolkata';
    const todayKey = toStudioDateKey(new Date(), tz);
    const weekAgoKey = new Date(Date.parse(`${todayKey}T00:00:00Z`) - 6 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const monthAgoKey = new Date(Date.parse(`${todayKey}T00:00:00Z`) - 29 * 86_400_000)
      .toISOString()
      .slice(0, 10);

    const [selfLogs, attendances] = await Promise.all([
      prisma.studentPracticeLog.findMany({
        where: { tenantId, studentId },
        orderBy: [{ practiceDate: 'desc' }, { createdAt: 'desc' }],
        take: 200,
      }),
      prisma.sessionAttendance.findMany({
        where: {
          tenantId,
          studentId,
          status: { in: [SessionAttendanceStatus.PRESENT, SessionAttendanceStatus.LATE] },
        },
        include: {
          session: {
            select: {
              title: true,
              startTimestamp: true,
              endTimestamp: true,
              classType: { select: { name: true } },
            },
          },
        },
        orderBy: { recordedAt: 'desc' },
        take: 200,
      }),
    ]);

    const entries: StudentPracticeSummary['entries'] = [
      ...selfLogs.map((l) => ({
        id: l.id,
        source: 'SELF_PRACTICE' as const,
        practiceDate: l.practiceDate,
        durationMinutes: l.durationMinutes,
        practiceType: l.practiceType,
        title: l.title,
        notes: l.notes,
        createdAt: l.createdAt.toISOString(),
      })),
      ...attendances.map((a) => {
        const start = a.session.startTimestamp;
        const end = a.session.endTimestamp;
        const mins = Math.max(15, Math.round((end.getTime() - start.getTime()) / 60_000));
        return {
          id: a.id,
          source: 'CLASS_ATTENDANCE' as const,
          practiceDate: toStudioDateKey(start, tz),
          durationMinutes: mins,
          practiceType: 'GUIDED_CLASS',
          title: a.session.title || a.session.classType?.name || 'Studio Class',
          notes: a.notes,
          createdAt: a.recordedAt.toISOString(),
        };
      }),
    ].sort((a, b) => b.practiceDate.localeCompare(a.practiceDate));

    let weeklyMinutes = 0;
    let monthlyMinutes = 0;
    let weeklyCount = 0;
    let monthlyCount = 0;
    for (const e of entries) {
      if (e.practiceDate >= weekAgoKey && e.practiceDate <= todayKey) {
        weeklyMinutes += e.durationMinutes;
        weeklyCount++;
      }
      if (e.practiceDate >= monthAgoKey && e.practiceDate <= todayKey) {
        monthlyMinutes += e.durationMinutes;
        monthlyCount++;
      }
    }

    const { currentStreakDays, bestStreakDays } = computePracticeStreaks(
      entries.map((e) => e.practiceDate),
      todayKey
    );

    return {
      weeklyMinutes,
      monthlyMinutes,
      weeklyCount,
      monthlyCount,
      completedClassesCount: attendances.length,
      selfPracticeCount: selfLogs.length,
      currentStreakDays,
      bestStreakDays,
      entries: entries.slice(0, 60),
    };
  }

  async addSelfPracticeLog(
    tenantId: string,
    studentId: string,
    dto: CreatePracticeLogRequest
  ) {
    const settings = await this.getSettings(tenantId);
    if (!settings.selfPracticeEnabled) {
      throw new ForbiddenException('Self-practice logging is currently disabled by your studio.');
    }

    const log = await prisma.studentPracticeLog.create({
      data: {
        tenantId,
        studentId,
        practiceDate: dto.practiceDate,
        durationMinutes: dto.durationMinutes,
        practiceType: dto.practiceType,
        title: dto.title.trim(),
        notes: dto.notes?.trim() || null,
        sequenceId: dto.sequenceId || null,
      },
    });

    // Sync rewards deterministically (idempotent, never creates SessionAttendance)
    await this.syncStudentRewards(tenantId, studentId);
    return log;
  }

  // ---- 7C: Location-Assisted Attendance ----
  async updateBranchLocationSettings(
    tenantId: string,
    branchId: string,
    actorUserId: string,
    dto: UpdateBranchLocationSettingsRequest
  ) {
    const branch = await prisma.branch.findFirst({
      where: { id: branchId, tenantId, deletedAt: null },
      select: { id: true },
    });
    if (!branch) throw new NotFoundException('Branch not found.');

    if (
      dto.locationAttendanceEnabled &&
      (dto.latitude === null || dto.latitude === undefined || dto.longitude === null || dto.longitude === undefined)
    ) {
      throw new BadRequestException(
        'Latitude and longitude are required when enabling location-assisted attendance.'
      );
    }

    const updated = await prisma.branch.update({
      where: { id: branch.id },
      data: {
        locationAttendanceEnabled: dto.locationAttendanceEnabled,
        latitude: dto.latitude ?? null,
        longitude: dto.longitude ?? null,
        ...(dto.attendanceRadiusMeters !== undefined
          ? { attendanceRadiusMeters: dto.attendanceRadiusMeters }
          : {}),
        ...(dto.maxAccuracyMeters !== undefined
          ? { maxAccuracyMeters: dto.maxAccuracyMeters }
          : {}),
      },
      select: {
        id: true,
        name: true,
        locationAttendanceEnabled: true,
        latitude: true,
        longitude: true,
        attendanceRadiusMeters: true,
        maxAccuracyMeters: true,
      },
    });

    await this.audit.log({
      tenantId,
      branchId: branch.id,
      userId: actorUserId,
      action: 'BRANCH_LOCATION_ATTENDANCE_UPDATED',
      resourceType: 'Branch',
      resourceId: branch.id,
      details: {
        enabled: updated.locationAttendanceEnabled,
        radiusMeters: updated.attendanceRadiusMeters,
        maxAccuracyMeters: updated.maxAccuracyMeters,
      },
    });

    return updated;
  }

  async performLocationCheckIn(
    tenantId: string,
    studentId: string,
    sessionInstanceId: string,
    dto: LocationCheckInRequest
  ): Promise<LocationCheckInResult> {
    const session = await prisma.classSessionInstance.findFirst({
      where: { id: sessionInstanceId, tenantId },
      include: {
        branch: {
          select: {
            id: true,
            name: true,
            locationAttendanceEnabled: true,
            latitude: true,
            longitude: true,
            attendanceRadiusMeters: true,
            maxAccuracyMeters: true,
          },
        },
      },
    });
    if (!session) throw new NotFoundException('Class session not found.');

    if (!session.batchId) {
      throw new BadRequestException('Location check-in is only supported for batch classes.');
    }

    const enrollment = await prisma.batchEnrollment.findFirst({
      where: {
        tenantId,
        batchId: session.batchId,
        studentId,
        status: BatchEnrollmentStatus.ACTIVE,
      },
      select: { id: true },
    });
    if (!enrollment) {
      throw new ForbiddenException('You must be actively enrolled in this batch to check in.');
    }

    const settings = await this.getSettings(tenantId);
    const expiresAt = new Date(Date.now() + settings.locationRetentionDays * 86_400_000);

    if (
      !session.branch.locationAttendanceEnabled ||
      session.branch.latitude === null ||
      session.branch.longitude === null
    ) {
      return {
        outcome: 'NOT_ENABLED',
        distanceMeters: null,
        accuracyMeters: dto.accuracyMeters,
        attendanceMarked: false,
        message: 'Location-assisted check-in is not enabled for this studio branch.',
      };
    }

    // Check valid session window (30 mins before start until 15 mins after end)
    const now = Date.now();
    const windowStart = session.startTimestamp.getTime() - 30 * 60_000;
    const windowEnd = session.endTimestamp.getTime() + 15 * 60_000;
    if (now < windowStart || now > windowEnd || session.status === 'CANCELLED') {
      await prisma.locationCheckInLog.create({
        data: {
          tenantId,
          branchId: session.branchId,
          sessionInstanceId: session.id,
          studentId,
          accuracyMeters: Math.round(dto.accuracyMeters),
          outcome: LocationCheckInOutcome.OUTSIDE_WINDOW,
          isException: true,
          expiresAt,
        },
      });
      return {
        outcome: 'OUTSIDE_WINDOW',
        distanceMeters: null,
        accuracyMeters: Math.round(dto.accuracyMeters),
        attendanceMarked: false,
        message: 'Check-in is only available during the class time window.',
      };
    }

    // Check accuracy threshold
    if (dto.accuracyMeters > session.branch.maxAccuracyMeters) {
      await prisma.locationCheckInLog.create({
        data: {
          tenantId,
          branchId: session.branchId,
          sessionInstanceId: session.id,
          studentId,
          accuracyMeters: Math.round(dto.accuracyMeters),
          outcome: LocationCheckInOutcome.LOW_ACCURACY,
          isException: true,
          expiresAt,
        },
      });
      return {
        outcome: 'LOW_ACCURACY',
        distanceMeters: null,
        accuracyMeters: Math.round(dto.accuracyMeters),
        attendanceMarked: false,
        message: `GPS signal accuracy (${Math.round(dto.accuracyMeters)}m) is too low. Try moving near a window or ask your instructor to mark attendance.`,
      };
    }

    const distanceMeters = haversineDistanceMeters(
      dto.latitude,
      dto.longitude,
      session.branch.latitude,
      session.branch.longitude
    );

    if (distanceMeters > session.branch.attendanceRadiusMeters) {
      await prisma.locationCheckInLog.create({
        data: {
          tenantId,
          branchId: session.branchId,
          sessionInstanceId: session.id,
          studentId,
          distanceMeters,
          accuracyMeters: Math.round(dto.accuracyMeters),
          outcome: LocationCheckInOutcome.OUTSIDE_RADIUS,
          isException: true,
          expiresAt,
        },
      });
      return {
        outcome: 'OUTSIDE_RADIUS',
        distanceMeters,
        accuracyMeters: Math.round(dto.accuracyMeters),
        attendanceMarked: false,
        message: `You appear to be ${distanceMeters}m from ${session.branch.name} (allowed radius: ${session.branch.attendanceRadiusMeters}m). Exception logged for instructor review.`,
      };
    }

    // Preserve existing manual ABSENT/EXCUSED corrections or already-marked PRESENT
    const existing = await prisma.sessionAttendance.findUnique({
      where: {
        sessionInstanceId_studentId: { sessionInstanceId: session.id, studentId },
      },
      select: { id: true, status: true },
    });

    if (existing) {
      await prisma.locationCheckInLog.create({
        data: {
          tenantId,
          branchId: session.branchId,
          sessionInstanceId: session.id,
          studentId,
          distanceMeters,
          accuracyMeters: Math.round(dto.accuracyMeters),
          outcome: LocationCheckInOutcome.DUPLICATE_IGNORED,
          isException: existing.status === SessionAttendanceStatus.ABSENT,
          expiresAt,
        },
      });
      return {
        outcome: 'DUPLICATE_IGNORED',
        distanceMeters,
        accuracyMeters: Math.round(dto.accuracyMeters),
        attendanceMarked: false,
        message: `Attendance is already recorded as ${existing.status}.`,
      };
    }

    await prisma.sessionAttendance.create({
      data: {
        tenantId,
        sessionInstanceId: session.id,
        studentId,
        batchEnrollmentId: enrollment.id,
        status: SessionAttendanceStatus.PRESENT,
        notes: `Location-assisted check-in (${distanceMeters}m, ±${Math.round(dto.accuracyMeters)}m)`,
      },
    });

    await prisma.locationCheckInLog.create({
      data: {
        tenantId,
        branchId: session.branchId,
        sessionInstanceId: session.id,
        studentId,
        distanceMeters,
        accuracyMeters: Math.round(dto.accuracyMeters),
        outcome: LocationCheckInOutcome.VERIFIED_PRESENT,
        isException: false,
        expiresAt,
      },
    });

    await this.syncStudentRewards(tenantId, studentId);

    return {
      outcome: 'VERIFIED_PRESENT',
      distanceMeters,
      accuracyMeters: Math.round(dto.accuracyMeters),
      attendanceMarked: true,
      message: `Checked in! Distance verified (${distanceMeters}m from ${session.branch.name}).`,
    };
  }

  async listLocationExceptions(tenantId: string): Promise<LocationExceptionView[]> {
    const logs = await prisma.locationCheckInLog.findMany({
      where: { tenantId, isException: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    if (logs.length === 0) return [];
    const sessionIds = [...new Set(logs.map((l) => l.sessionInstanceId))];
    const studentIds = [...new Set(logs.map((l) => l.studentId))];
    const branchIds = [...new Set(logs.map((l) => l.branchId))];
    const [sessions, students, branches] = await Promise.all([
      prisma.classSessionInstance.findMany({
        where: { id: { in: sessionIds }, tenantId },
        select: { id: true, title: true, classType: { select: { name: true } } },
      }),
      prisma.student.findMany({
        where: { id: { in: studentIds }, tenantId },
        select: { id: true, fullName: true },
      }),
      prisma.branch.findMany({
        where: { id: { in: branchIds }, tenantId },
        select: { id: true, name: true },
      }),
    ]);
    const sMap = new Map(sessions.map((s) => [s.id, s]));
    const stMap = new Map(students.map((s) => [s.id, s]));
    const bMap = new Map(branches.map((b) => [b.id, b]));

    return logs.map((l) => ({
      id: l.id,
      sessionInstanceId: l.sessionInstanceId,
      sessionTitle: sMap.get(l.sessionInstanceId)?.title || sMap.get(l.sessionInstanceId)?.classType?.name || 'Class',
      studentId: l.studentId,
      studentName: stMap.get(l.studentId)?.fullName || 'Student',
      branchName: bMap.get(l.branchId)?.name || 'Branch',
      distanceMeters: l.distanceMeters,
      accuracyMeters: l.accuracyMeters,
      outcome: l.outcome,
      isException: l.isException,
      reviewNote: l.reviewNote,
      reviewedAt: l.reviewedAt ? l.reviewedAt.toISOString() : null,
      createdAt: l.createdAt.toISOString(),
    }));
  }

  async resolveLocationException(
    tenantId: string,
    logId: string,
    actorUserId: string,
    dto: ResolveLocationExceptionRequest
  ) {
    const log = await prisma.locationCheckInLog.findFirst({
      where: { id: logId, tenantId },
    });
    if (!log) throw new NotFoundException('Location check-in record not found.');

    const targetStatus =
      dto.decision === 'MARK_PRESENT'
        ? SessionAttendanceStatus.PRESENT
        : SessionAttendanceStatus.ABSENT;

    await prisma.sessionAttendance.upsert({
      where: {
        sessionInstanceId_studentId: {
          sessionInstanceId: log.sessionInstanceId,
          studentId: log.studentId,
        },
      },
      create: {
        tenantId,
        sessionInstanceId: log.sessionInstanceId,
        studentId: log.studentId,
        status: targetStatus,
        recordedByUserId: actorUserId,
        notes: dto.reviewNote || `Manual override from GPS exception`,
      },
      update: {
        status: targetStatus,
        recordedByUserId: actorUserId,
        notes: dto.reviewNote || `Manual override from GPS exception`,
      },
    });

    await prisma.locationCheckInLog.update({
      where: { id: log.id },
      data: {
        outcome:
          dto.decision === 'MARK_PRESENT'
            ? LocationCheckInOutcome.MANUAL_OVERRIDE_PRESENT
            : LocationCheckInOutcome.MANUAL_OVERRIDE_ABSENT,
        isException: false,
        reviewNote: dto.reviewNote?.trim() || null,
        reviewedByUserId: actorUserId,
        reviewedAt: new Date(),
      },
    });

    await this.syncStudentRewards(tenantId, log.studentId);
    return { resolved: true, status: targetStatus };
  }

  // ---- 7D: Deterministic Idempotent Rewards ----
  async syncStudentRewards(tenantId: string, studentId: string): Promise<StudentRewardBadgeView[]> {
    const settings = await this.getSettings(tenantId);
    if (!settings.rewardsEnabled) {
      return [];
    }

    const practice = await this.getStudentPracticeSummary(tenantId, studentId);
    const eligible = evaluateEligibleRewards({
      attendedCount: practice.completedClassesCount,
      bestStreakDays: practice.bestStreakDays,
      attendanceMilestones: settings.attendanceMilestones,
      streakMilestones: settings.streakMilestones,
    });

    for (const badge of eligible) {
      await prisma.studentRewardAward.upsert({
        where: {
          tenantId_studentId_badgeCode: {
            tenantId,
            studentId,
            badgeCode: badge.badgeCode,
          },
        },
        create: {
          tenantId,
          studentId,
          badgeCode: badge.badgeCode,
          badgeTitle: badge.badgeTitle,
          description: badge.description,
          category: badge.category,
          metricValue: badge.metricValue,
        },
        update: {},
      });
    }

    const awards = await prisma.studentRewardAward.findMany({
      where: { tenantId, studentId },
      orderBy: { awardedAt: 'desc' },
    });
    return awards.map((a) => ({
      id: a.id,
      badgeCode: a.badgeCode,
      badgeTitle: a.badgeTitle,
      description: a.description,
      category: a.category,
      metricValue: a.metricValue,
      awardedAt: a.awardedAt.toISOString(),
    }));
  }

  async getStudentBundle(tenantId: string, studentId: string): Promise<StudentEngagementBundle> {
    const [settings, recordings, practice, rewards] = await Promise.all([
      this.getSettings(tenantId),
      this.listStudentRecordings(tenantId, studentId),
      this.getStudentPracticeSummary(tenantId, studentId),
      this.syncStudentRewards(tenantId, studentId),
    ]);
    return {
      settings,
      recordings,
      practice,
      rewards,
      egressConfigured: isLiveKitEgressConfigured(),
    };
  }
}
