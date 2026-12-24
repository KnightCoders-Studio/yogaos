import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  prisma,
  BatchEnrollmentStatus,
  LocationCheckInOutcome,
  SessionAttendanceStatus,
} from '@yogaos/database';
import {
  EngagementSettingsSchema,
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
} from '@yogaos/contracts';
import { applyBranchFilter, assertBranchAllowed, assertSessionAccess, type BranchScopeContext } from '../../common/utils/branch-scope.util.js';
import { AuditService } from '../../common/services/audit.service.js';
import {
  computePracticeStreaks,
  evaluateEligibleRewards,
  haversineDistanceMeters,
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

  async assertStaffMaySee(tenantId: string, studentId: string, scope: BranchScopeContext) {
    const student = await prisma.student.findFirst({ where: { id: studentId, tenantId, deletedAt: null }, select: { homeBranchId: true } });
    if (!student) throw new NotFoundException('Student not found.');
    assertBranchAllowed(student.homeBranchId, scope);
  }

  async listLocationExceptions(tenantId: string, scope?: BranchScopeContext): Promise<LocationExceptionView[]> {
    const logs = await prisma.locationCheckInLog.findMany({
      where: { tenantId, isException: true, ...applyBranchFilter('branchId', undefined, scope) },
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
    dto: ResolveLocationExceptionRequest,
    scope?: BranchScopeContext
  ) {
    const log = await prisma.locationCheckInLog.findFirst({
      where: { id: logId, tenantId },
    });
    if (!log) throw new NotFoundException('Location check-in record not found.');
    const session = await prisma.classSessionInstance.findFirst({ where: { id: log.sessionInstanceId, tenantId }, select: { branchId: true, instructorId: true } });
    if (!session) throw new NotFoundException('Class session not found.');
    assertSessionAccess(session, scope);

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
    const [settings, practice, rewards] = await Promise.all([
      this.getSettings(tenantId),
      this.getStudentPracticeSummary(tenantId, studentId),
      this.syncStudentRewards(tenantId, studentId),
    ]);
    return {
      settings,
      practice,
      rewards,
    };
  }
}
