import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { prisma, SessionStatus, DeliveryMode } from '@yogaos/database';
import {
  effectiveStudentAccessConfig,
  SessionCalendarQuery,
  SessionDetails,
  UpdateSessionInstanceRequest,
  CreateMakeupSessionRequest,
  CancelSessionInstanceRequest,
  InstructorSummary,
  UpdateInstructorProfileRequest,
  InstructorHubResponse,
} from '@yogaos/contracts';
import { ConflictValidationService } from './conflict-validation.service.js';
import { AuditService } from '../../common/services/audit.service.js';
import { serializableTransaction } from '../../common/utils/serializable-transaction.js';
import { studioCalendarDate } from './timezone.util.js';
import {
  BranchScopeContext,
  applyBranchFilter,
  assertBranchAllowed,
  assertSessionAccess,
  resolveEffectiveBranchScope,
} from '../../common/utils/branch-scope.util.js';

const SEQUENCE_VERSION_SELECT = {
  id: true,
  versionNumber: true,
  totalEstimatedDurationSecs: true,
  sequence: { select: { title: true } },
} as const;

const SESSION_INCLUDE = {
  batch: { select: { name: true } },
  classType: { select: { name: true } },
  branch: { select: { name: true } },
  room: { select: { name: true } },
  instructor: { select: { fullName: true } },
  attachedSequenceVersion: { select: SEQUENCE_VERSION_SELECT },
} as const;

const SESSION_VALID_TRANSITIONS: Record<SessionStatus, SessionStatus[]> = {
  SCHEDULED: ['SCHEDULED', 'IN_PROGRESS', 'COMPLETED'],
  IN_PROGRESS: ['IN_PROGRESS', 'COMPLETED'],
  COMPLETED: ['COMPLETED'],
  CANCELLED: ['CANCELLED', 'SCHEDULED'],
};

@Injectable()
export class SessionsService {
  constructor(
    private readonly conflicts: ConflictValidationService,
    private readonly audit: AuditService
  ) {}

  private mapSession(s: any): SessionDetails {
    return {
      id: s.id,
      tenantId: s.tenantId,
      batchId: s.batchId,
      batchName: s.batch?.name || null,
      sourceWeeklySlotId: s.sourceWeeklySlotId ?? null,
      recurrenceDate: s.recurrenceDate ? s.recurrenceDate.toISOString().slice(0, 10) : null,
      classTypeId: s.classTypeId,
      classTypeName: s.title ?? s.classType?.name ?? s.batch?.name ?? 'Yoga Class',
      branchId: s.branchId,
      branchName: s.branch.name,
      roomId: s.roomId,
      roomName: s.room?.name ?? 'Studio',
      instructorId: s.instructorId,
      instructorName: s.instructor.fullName,
      title: s.title ?? null,
      description: s.description ?? null,
      attachedSequenceVersionId: s.attachedSequenceVersionId ?? null,
      attachedSequenceVersion: s.attachedSequenceVersion ?? null,
      studentAccessConfig: effectiveStudentAccessConfig(s.studentAccessConfig),
      sessionDate: s.sessionDate.toISOString().slice(0, 10),
      startTimestamp: s.startTimestamp.toISOString(),
      endTimestamp: s.endTimestamp.toISOString(),
      capacity: s.capacity,
      status: s.status,
      deliveryMode: s.deliveryMode as any,
      dropInPrice: s.dropInPrice !== null && s.dropInPrice !== undefined ? Number(s.dropInPrice) : null,
      meetingUrl: s.meetingUrl ?? null,
      cancellationReason: s.cancellationReason,
      notes: s.notes,
      isManualOverride: Boolean(s.isManualOverride),
      overriddenFields: Array.isArray(s.overriddenFields) ? s.overriddenFields : [],
      isMakeup: Boolean(s.isMakeup),
      originalSessionId: s.originalSessionId ?? null,
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
    };
  }

  private async validatePublishedV2Sequence(tenantId: string, versionId: string): Promise<void> {
    const version = await (prisma as any).sequenceVersion.findFirst({
      where: {
        id: versionId,
        tenantId,
        status: 'PUBLISHED',
        publishedAt: { not: null },
        builderVersion: 2,
        sequence: { tenantId, deletedAt: null, builderVersion: 2 },
      },
      select: { id: true },
    });
    if (!version) {
      throw new BadRequestException('Choose a published Studio V3 sequence version in this organization.');
    }
  }

  private sanitizeMeetingUrl(raw: string | null | undefined): string | null {
    const trimmed = raw?.trim() || '';
    if (!trimmed) return null;
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new BadRequestException('Meeting URL must be a valid URL starting with https:// or http://');
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new BadRequestException('Meeting URL must start with https:// or http://');
    }
    return trimmed;
  }

  async getSessions(
    tenantId: string,
    query: SessionCalendarQuery,
    branchScope?: BranchScopeContext
  ): Promise<SessionDetails[]> {
    const startWindow = new Date(query.startDate);
    const endWindow = new Date(query.endDate);

    if (isNaN(startWindow.getTime()) || isNaN(endWindow.getTime())) {
      throw new BadRequestException('Invalid startDate or endDate query parameter');
    }

    const where: any = {
      tenantId,
      startTimestamp: { lt: endWindow },
      endTimestamp: { gt: startWindow },
      ...applyBranchFilter('branchId', query.branchId, branchScope),
    };

    if (query.batchId) where.batchId = query.batchId;
    if (query.roomId) where.roomId = query.roomId;
    if (query.instructorId) where.instructorId = query.instructorId;
    const assignedInstructor = resolveEffectiveBranchScope(branchScope).instructorId;
    if (assignedInstructor) where.instructorId = assignedInstructor;
    if (query.classTypeId) where.classTypeId = query.classTypeId;
    if (query.status) where.status = query.status as SessionStatus;

    const sessions = await prisma.classSessionInstance.findMany({
      where,
      include: SESSION_INCLUDE,
      orderBy: { startTimestamp: 'asc' },
    });

    return sessions.map((s) => this.mapSession(s));
  }

  async getSession(
    tenantId: string,
    id: string,
    branchScope?: BranchScopeContext
  ): Promise<SessionDetails> {
    const session = await prisma.classSessionInstance.findFirst({
      where: { id, tenantId },
      include: SESSION_INCLUDE,
    });

    if (!session) {
      throw new NotFoundException(`Session instance with ID ${id} not found`);
    }

    assertSessionAccess(session, branchScope);

    return this.mapSession(session);
  }

  async updateSession(
    tenantId: string,
    id: string,
    data: UpdateSessionInstanceRequest,
    userId: string,
    branchScope?: BranchScopeContext
  ): Promise<SessionDetails> {
    const session = await prisma.classSessionInstance.findFirst({
      where: { id, tenantId },
      include: { branch: true, organization: { select: { timezone: true } } },
    });

    if (!session) {
      throw new NotFoundException(`Session instance with ID ${id} not found`);
    }

    assertSessionAccess(session, branchScope);

    if (session.status === SessionStatus.COMPLETED) {
      throw new BadRequestException('Completed sessions cannot be modified or reopened.');
    }

    if (session.status === SessionStatus.CANCELLED && data.status !== SessionStatus.SCHEDULED) {
      throw new BadRequestException('Cannot modify a cancelled session unless reactivating it');
    }

    if (data.status === SessionStatus.CANCELLED) {
      throw new BadRequestException('Use the cancel endpoint with a cancellation reason to cancel a session.');
    }

    if (data.status) {
      const allowedNext = SESSION_VALID_TRANSITIONS[session.status] ?? [];
      if (!allowedNext.includes(data.status as SessionStatus)) {
        throw new BadRequestException(`Cannot transition session from ${session.status} to ${data.status}.`);
      }
      if (session.status === SessionStatus.CANCELLED && data.status === SessionStatus.SCHEDULED) {
        if (session.endTimestamp <= new Date() && !data.endTimestamp) {
          throw new BadRequestException('Cannot reactivate a past cancelled session without rescheduling it.');
        }
      }
    }

    // Visibility changes are independent of timetable edits and must not rewrite the weekly schedule.
    if (data.studentAccessConfig && Object.keys(data).length === 1) {
      const updated = await prisma.classSessionInstance.update({
        where: { id: session.id },
        data: { studentAccessConfig: data.studentAccessConfig },
        include: SESSION_INCLUDE,
      });
      await this.audit.log({
        tenantId, branchId: session.branchId, userId,
        action: 'CLASS_STUDENT_ACCESS_UPDATED', resourceType: 'ClassSessionInstance',
        resourceId: session.id, details: data.studentAccessConfig,
      });
      return this.mapSession(updated);
    }

    const newRoomId = data.roomId ?? session.roomId;
    const newInstructorId = data.instructorId ?? session.instructorId;
    const newStart = data.startTimestamp ? new Date(data.startTimestamp) : session.startTimestamp;
    const newEnd = data.endTimestamp ? new Date(data.endTimestamp) : session.endTimestamp;

    if (newStart >= newEnd) {
      throw new BadRequestException('Session start timestamp must be strictly before end timestamp');
    }

    const newCapacity = data.capacity ?? session.capacity;
    if (
      newRoomId !== session.roomId &&
      (!newRoomId ||
        !(await prisma.room.findFirst({
          where: { id: newRoomId, tenantId, branchId: session.branchId, isActive: true },
        })))
    ) {
      throw new BadRequestException('Choose a room in the session branch');
    }
    if (
      newInstructorId !== session.instructorId &&
      !(await prisma.organizationMember.findFirst({
        where: {
          tenantId,
          userId: newInstructorId,
          role: { in: ['INSTRUCTOR', 'THERAPIST', 'OWNER', 'MANAGER'] },
          status: 'ACTIVE',
        },
      }))
    ) {
      throw new BadRequestException('Choose an active instructor from this institute');
    }

    if (data.attachedSequenceVersionId) {
      await this.validatePublishedV2Sequence(tenantId, data.attachedSequenceVersionId);
    }

    // Validate instructor cross-studio conflict (when scheduled/in_progress or reactivating)
    const effectiveStatus = (data.status ?? session.status) as SessionStatus;
    if (effectiveStatus === SessionStatus.SCHEDULED || effectiveStatus === SessionStatus.IN_PROGRESS) {
      await this.conflicts.validateInstructorAvailability(newInstructorId, newStart, newEnd, session.id);
    }

    let sessionDate = session.sessionDate;
    if (data.startTimestamp) {
      sessionDate = studioCalendarDate(newStart, session.organization.timezone);
    }

    const sanitizedMeetingUrl =
      data.meetingUrl !== undefined ? this.sanitizeMeetingUrl(data.meetingUrl) : undefined;

    const timeChanged =
      newStart.getTime() !== session.startTimestamp.getTime() ||
      newEnd.getTime() !== session.endTimestamp.getTime();
    const instructorChanged = newInstructorId !== session.instructorId;
    const sequenceChanged =
      data.attachedSequenceVersionId !== undefined &&
      data.attachedSequenceVersionId !== session.attachedSequenceVersionId;
    const detailsChanged =
      (data.title !== undefined && (data.title?.trim() || null) !== session.title) ||
      (data.description !== undefined && (data.description?.trim() || null) !== session.description) ||
      (data.notes !== undefined && data.notes !== session.notes);
    const deliveryChanged =
      (data.deliveryMode !== undefined && data.deliveryMode !== session.deliveryMode) ||
      sanitizedMeetingUrl !== undefined;

    const addedOverrides: string[] = [];
    if (timeChanged) addedOverrides.push('TIME');
    if (instructorChanged) addedOverrides.push('INSTRUCTOR');
    if (sequenceChanged) addedOverrides.push('SEQUENCE');
    if (detailsChanged) addedOverrides.push('DETAILS');
    if (deliveryChanged) addedOverrides.push('DELIVERY_MODE');

    const nextIsManualOverride = Boolean(session.isManualOverride || addedOverrides.length > 0);
    const nextOverriddenFields = Array.from(
      new Set([...(session.overriddenFields ?? []), ...addedOverrides])
    );

    const updated = await prisma.classSessionInstance.update({
      where: { id: session.id },
      data: {
        roomId: newRoomId,
        instructorId: newInstructorId,
        startTimestamp: newStart,
        endTimestamp: newEnd,
        sessionDate,
        recurrenceDate:
          session.batchId && data.startTimestamp && !session.isMakeup
            ? (session.recurrenceDate ?? session.sessionDate)
            : undefined,
        capacity: newCapacity,
        status: data.status ? (data.status as SessionStatus) : undefined,
        cancellationReason:
          session.status === SessionStatus.CANCELLED && data.status === SessionStatus.SCHEDULED
            ? null
            : undefined,
        deliveryMode: data.deliveryMode ? (data.deliveryMode as DeliveryMode) : undefined,
        dropInPrice: data.dropInPrice !== undefined ? data.dropInPrice : undefined,
        meetingUrl: sanitizedMeetingUrl,
        notes: data.notes !== undefined ? data.notes : undefined,
        title: data.title !== undefined ? data.title?.trim() || null : undefined,
        description: data.description !== undefined ? data.description?.trim() || null : undefined,
        attachedSequenceVersionId:
          data.attachedSequenceVersionId !== undefined ? data.attachedSequenceVersionId : undefined,
        studentAccessConfig: data.studentAccessConfig !== undefined ? data.studentAccessConfig : undefined,
        isManualOverride: nextIsManualOverride,
        overriddenFields: nextOverriddenFields,
      },
      include: SESSION_INCLUDE,
    });

    if (timeChanged) {
      await this.audit.log({
        tenantId,
        branchId: session.branchId,
        userId,
        action: 'CLASS_SESSION_RESCHEDULED',
        resourceType: 'ClassSessionInstance',
        resourceId: session.id,
        details: {
          previousStart: session.startTimestamp.toISOString(),
          previousEnd: session.endTimestamp.toISOString(),
          newStart: newStart.toISOString(),
          newEnd: newEnd.toISOString(),
        },
      });
    }
    if (instructorChanged) {
      await this.audit.log({
        tenantId,
        branchId: session.branchId,
        userId,
        action: 'CLASS_SESSION_TEACHER_SUBSTITUTED',
        resourceType: 'ClassSessionInstance',
        resourceId: session.id,
        details: {
          previousInstructorId: session.instructorId,
          newInstructorId,
        },
      });
    }
    if (sequenceChanged) {
      await this.audit.log({
        tenantId,
        branchId: session.branchId,
        userId,
        action: 'CLASS_SESSION_SEQUENCE_UPDATED',
        resourceType: 'ClassSessionInstance',
        resourceId: session.id,
        details: {
          previousSequenceVersionId: session.attachedSequenceVersionId,
          newSequenceVersionId: data.attachedSequenceVersionId ?? null,
        },
      });
    }
    if (data.status && data.status !== session.status) {
      await this.audit.log({
        tenantId,
        branchId: session.branchId,
        userId,
        action: 'CLASS_SESSION_STATUS_UPDATED',
        resourceType: 'ClassSessionInstance',
        resourceId: session.id,
        details: { previousStatus: session.status, newStatus: data.status },
      });
    }
    if (!timeChanged && !instructorChanged && !sequenceChanged && !(data.status && data.status !== session.status)) {
      await this.audit.log({
        tenantId,
        branchId: session.branchId,
        userId,
        action: 'CLASS_SESSION_UPDATED',
        resourceType: 'ClassSessionInstance',
        resourceId: session.id,
        details: { overriddenFields: addedOverrides },
      });
    }

    return this.mapSession(updated);
  }

  async createMakeupSession(
    tenantId: string,
    data: CreateMakeupSessionRequest,
    userId: string,
    branchScope?: BranchScopeContext
  ): Promise<SessionDetails> {
    const batch = await prisma.classBatch.findUnique({
      where: { id: data.batchId },
      include: { organization: { select: { timezone: true } } },
    });
    if (!batch || batch.tenantId !== tenantId || (batch.deletedAt && batch.status !== 'ARCHIVED')) {
      throw new NotFoundException('Batch not found');
    }
    if (batch.status === 'ARCHIVED') {
      throw new BadRequestException('Cannot create a makeup session for an archived batch.');
    }
    assertBranchAllowed(batch.branchId, branchScope);

    if (data.originalSessionId) {
      const original = await prisma.classSessionInstance.findFirst({
        where: { id: data.originalSessionId, tenantId, batchId: batch.id },
        select: { id: true },
      });
      if (!original) {
        throw new BadRequestException('Original session must belong to the same batch.');
      }
    }

    const startTimestamp = new Date(data.startTimestamp);
    const endTimestamp = new Date(data.endTimestamp);
    if (startTimestamp >= endTimestamp) {
      throw new BadRequestException('Start timestamp must be strictly before end timestamp.');
    }

    const effectiveInstructorId = data.instructorId ?? batch.instructorId;
    if (!effectiveInstructorId) {
      throw new BadRequestException('Choose an instructor for the makeup session.');
    }
    const instructorMember = await prisma.organizationMember.findFirst({
      where: {
        tenantId,
        userId: effectiveInstructorId,
        role: { in: ['INSTRUCTOR', 'THERAPIST', 'OWNER', 'MANAGER'] },
        status: 'ACTIVE',
      },
      select: { id: true },
    });
    if (!instructorMember) {
      throw new BadRequestException('Assigned instructor is not an active teaching member.');
    }

    const effectiveSequenceVersionId =
      data.attachedSequenceVersionId !== undefined
        ? data.attachedSequenceVersionId
        : batch.defaultSequenceVersionId;
    if (effectiveSequenceVersionId) {
      await this.validatePublishedV2Sequence(tenantId, effectiveSequenceVersionId);
    }

    const sanitizedMeetingUrl =
      data.meetingUrl !== undefined ? this.sanitizeMeetingUrl(data.meetingUrl) : batch.meetingUrl;
    const timezone = batch.organization.timezone || 'Asia/Kolkata';
    const sessionDate = studioCalendarDate(startTimestamp, timezone);

    const created = await serializableTransaction(async (tx) => {
      await this.conflicts.validateInstructorAvailability(
        effectiveInstructorId,
        startTimestamp,
        endTimestamp,
        undefined,
        tx
      );
      return tx.classSessionInstance.create({
        data: {
          tenantId,
          batchId: batch.id,
          sourceWeeklySlotId: null,
          classTypeId: batch.classTypeId ?? null,
          branchId: batch.branchId,
          roomId: batch.roomId ?? null,
          instructorId: effectiveInstructorId,
          title: data.title?.trim() || `${batch.name} (Makeup)`,
          description: data.description?.trim() || null,
          sessionDate,
          recurrenceDate: null,
          startTimestamp,
          endTimestamp,
          capacity: batch.capacity ?? 20,
          status: SessionStatus.SCHEDULED,
          deliveryMode: (data.deliveryMode as DeliveryMode) ?? batch.deliveryMode,
          dropInPrice: batch.dropInPrice,
          attachedSequenceVersionId: effectiveSequenceVersionId ?? null,
          meetingUrl: sanitizedMeetingUrl ?? null,
          notes: data.notes ?? null,
          isManualOverride: true,
          overriddenFields: ['MAKEUP'],
          isMakeup: true,
          originalSessionId: data.originalSessionId ?? null,
        },
        include: SESSION_INCLUDE,
      });
    });

    await this.audit.log({
      tenantId,
      branchId: batch.branchId,
      userId,
      action: 'CLASS_SESSION_MAKEUP_CREATED',
      resourceType: 'ClassSessionInstance',
      resourceId: created.id,
      details: {
        batchId: batch.id,
        originalSessionId: data.originalSessionId ?? null,
        startTimestamp: startTimestamp.toISOString(),
        instructorId: effectiveInstructorId,
      },
    });

    return this.mapSession(created);
  }

  async cancelSession(
    tenantId: string,
    id: string,
    data: CancelSessionInstanceRequest,
    userId: string,
    branchScope?: BranchScopeContext
  ): Promise<SessionDetails> {
    const session = await prisma.classSessionInstance.findFirst({
      where: { id, tenantId },
      include: SESSION_INCLUDE,
    });

    if (!session) {
      throw new NotFoundException(`Session instance with ID ${id} not found`);
    }

    assertSessionAccess(session, branchScope);

    if (session.status === SessionStatus.COMPLETED) {
      throw new BadRequestException('Completed sessions cannot be cancelled.');
    }

    if (session.status === SessionStatus.CANCELLED) {
      return this.mapSession(session);
    }

    const updated = await prisma.classSessionInstance.update({
      where: { id: session.id },
      data: {
        status: SessionStatus.CANCELLED,
        cancellationReason: data.cancellationReason,
      },
      include: SESSION_INCLUDE,
    });

    await this.audit.log({
      tenantId,
      branchId: session.branchId,
      userId,
      action: 'CLASS_SESSION_CANCELLED',
      resourceType: 'ClassSessionInstance',
      resourceId: session.id,
      details: {
        batchId: session.batchId,
        sessionDate: session.sessionDate.toISOString(),
        startTimestamp: session.startTimestamp.toISOString(),
        reason: data.cancellationReason,
      },
    });

    return this.mapSession(updated);
  }

  async getInstructors(tenantId: string): Promise<InstructorSummary[]> {
    const now = new Date();
    const [allMembers, profiles, batchCounts, upcomingCounts] = await Promise.all([
      prisma.organizationMember.findMany({
        where: {
          tenantId,
          status: 'ACTIVE',
        },
        include: {
          user: { select: { id: true, fullName: true, email: true, phone: true } },
        },
        orderBy: { user: { fullName: 'asc' } },
      }),
      prisma.instructorProfile.findMany({
        where: { tenantId },
      }),
      prisma.classBatch.groupBy({
        by: ['instructorId'],
        where: { tenantId, deletedAt: null },
        _count: { _all: true },
      }),
      prisma.classSessionInstance.groupBy({
        by: ['instructorId'],
        where: {
          tenantId,
          status: { in: ['SCHEDULED', 'IN_PROGRESS'] },
          endTimestamp: { gte: now },
        },
        _count: { _all: true },
      }),
    ]);

    const profileMap = new Map(profiles.map((p) => [p.userId, p]));
    const batchMap = new Map(batchCounts.map((b) => [b.instructorId, b._count._all]));
    const sessionMap = new Map(upcomingCounts.map((s) => [s.instructorId, s._count._all]));

    const TEACHING_TAG_RE = /(teacher|therapist|trainer|instructor|acharya|faculty|coach|mentor|yoga)/i;
    const members = allMembers.filter((m) => {
      if (['INSTRUCTOR', 'THERAPIST', 'MANAGER', 'OWNER'].includes(m.role)) return true;
      if (profileMap.has(m.user.id)) return true;
      if ((batchMap.get(m.user.id) ?? 0) > 0 || (sessionMap.get(m.user.id) ?? 0) > 0) return true;
      if (Array.isArray(m.professionTags) && m.professionTags.some((tag) => TEACHING_TAG_RE.test(tag))) {
        return true;
      }
      return false;
    });

    return members.map((m) => {
      const prof = profileMap.get(m.user.id);
      return {
        id: m.user.id,
        fullName: m.user.fullName,
        email: m.user.email,
        role: m.role,
        phone: m.user.phone ?? null,
        displayName: prof?.displayName ?? m.user.fullName,
        bio: prof?.bio ?? null,
        certifications: prof?.certifications ?? [],
        teachingStyles: prof?.teachingStyles ?? [],
        payModel: prof?.payModel ?? null,
        hourlyRate: prof?.hourlyRate != null ? Number(prof.hourlyRate) : null,
        perSessionRate: prof?.perSessionRate != null ? Number(prof.perSessionRate) : null,
        monthlySalary: prof?.monthlySalary != null ? Number(prof.monthlySalary) : null,
        assignedBatchesCount: batchMap.get(m.user.id) ?? 0,
        upcomingSessionsCount: sessionMap.get(m.user.id) ?? 0,
      };
    });
  }

  async getInstructorHub(tenantId: string, userId: string): Promise<InstructorHubResponse> {
    const now = new Date();
    const org = await prisma.organization.findUnique({
      where: { id: tenantId },
      select: { timezone: true },
    });
    const timezone = org?.timezone || 'Asia/Kolkata';
    const todayCal = studioCalendarDate(now, timezone).toISOString().slice(0, 10);

    const [profile, upcoming, completed, defaultBatches] = await Promise.all([
      prisma.instructorProfile.findUnique({
        where: { tenantId_userId: { tenantId, userId } },
      }),
      prisma.classSessionInstance.findMany({
        where: {
          tenantId,
          instructorId: userId,
          status: { in: ['SCHEDULED', 'IN_PROGRESS'] },
          endTimestamp: { gte: now },
        },
        include: {
          ...SESSION_INCLUDE,
          batch: { select: { name: true, instructorId: true } },
          conductorV2Session: { select: { id: true } },
        },
        orderBy: { startTimestamp: 'asc' },
        take: 50,
      }),
      prisma.classSessionInstance.findMany({
        where: {
          tenantId,
          instructorId: userId,
          status: 'COMPLETED',
        },
        include: {
          ...SESSION_INCLUDE,
          batch: { select: { name: true, instructorId: true } },
          conductorV2Session: { select: { id: true } },
        },
        orderBy: { startTimestamp: 'desc' },
        take: 50,
      }),
      prisma.classBatch.findMany({
        where: {
          tenantId,
          instructorId: userId,
          deletedAt: null,
          status: { in: ['DRAFT', 'PUBLISHED', 'ACTIVE', 'PAUSED'] },
        },
        include: {
          branch: { select: { name: true } },
          defaultSequenceVersion: { select: SEQUENCE_VERSION_SELECT },
        },
        orderBy: { updatedAt: 'desc' },
      }),
    ]);

    const upcomingBatchIds = Array.from(
      new Set(upcoming.map((s) => s.batchId).filter(Boolean) as string[])
    );
    const defaultBatchIdSet = new Set(defaultBatches.map((b) => b.id));
    const missingBatchIds = upcomingBatchIds.filter((id) => !defaultBatchIdSet.has(id));
    const extraBatches = missingBatchIds.length
      ? await prisma.classBatch.findMany({
          where: { id: { in: missingBatchIds }, tenantId, deletedAt: null },
          include: {
            branch: { select: { name: true } },
            defaultSequenceVersion: { select: SEQUENCE_VERSION_SELECT },
          },
        })
      : [];

    const mapHubSession = (s: any) => {
      const base = this.mapSession(s);
      const isSubstitute = Boolean(s.batchId && s.batch?.instructorId !== userId);
      const isActiveStatus = s.status === 'SCHEDULED' || s.status === 'IN_PROGRESS';
      return {
        ...base,
        isSubstitute,
        conductorV2SessionId: s.conductorV2Session?.id ?? null,
        actions: {
          canStart: s.status === 'SCHEDULED',
          canComplete: s.status === 'IN_PROGRESS',
          canLaunchSequence: isActiveStatus && Boolean(s.attachedSequenceVersionId),
          canJoinLive: isActiveStatus && s.deliveryMode !== 'OFFLINE',
          canTakeAttendance: s.status !== 'CANCELLED',
        },
      };
    };

    const mappedUpcoming = upcoming.map(mapHubSession);
    const todaySessions = mappedUpcoming.filter(
      (s) => studioCalendarDate(new Date(s.startTimestamp), timezone).toISOString().slice(0, 10) === todayCal
    );

    const allBatches = [...defaultBatches, ...extraBatches];
    const myBatches = allBatches.map((b) => {
      const batchUpcoming = mappedUpcoming.filter((s) => s.batchId === b.id);
      return {
        id: b.id,
        name: b.name,
        category: b.category,
        customCategoryLabel: b.customCategoryLabel ?? null,
        deliveryMode: b.deliveryMode,
        status: b.status,
        branchId: b.branchId,
        branchName: b.branch?.name ?? '',
        isDefaultTeacher: b.instructorId === userId,
        hasSubstituteSessions: batchUpcoming.some((s) => s.isSubstitute),
        upcomingSessionCount: batchUpcoming.length,
        defaultSequenceVersion: b.defaultSequenceVersion ?? null,
      };
    });

    const totalMinutes = completed.reduce((acc, s) => {
      const mins = Math.max(
        0,
        (s.endTimestamp.getTime() - s.startTimestamp.getTime()) / (1000 * 60)
      );
      return acc + mins;
    }, 0);

    return {
      profile: profile
        ? {
            id: profile.id,
            tenantId: profile.tenantId,
            userId: profile.userId,
            displayName: profile.displayName,
            bio: profile.bio,
            certifications: profile.certifications,
            teachingStyles: profile.teachingStyles,
            isActive: profile.isActive,
          }
        : null,
      myBatches,
      todaySessions,
      upcomingSessions: mappedUpcoming,
      recentCompletedSessions: completed.slice(0, 10).map(mapHubSession),
      stats: {
        upcomingCount: upcoming.length,
        completedCount: completed.length,
        totalTeachingHours: Math.round((totalMinutes / 60) * 10) / 10,
        todayCount: todaySessions.length,
        batchCount: myBatches.length,
      },
    };
  }

  async upsertInstructorProfile(
    tenantId: string,
    userId: string,
    data: UpdateInstructorProfileRequest
  ) {
    const member = await prisma.organizationMember.findUnique({
      where: { tenantId_userId: { tenantId, userId } },
    });
    if (!member || member.status !== 'ACTIVE') {
      throw new NotFoundException('Active teacher/staff member not found in this studio');
    }

    const profile = await prisma.instructorProfile.upsert({
      where: { tenantId_userId: { tenantId, userId } },
      create: {
        tenantId,
        userId,
        displayName: data.displayName,
        bio: data.bio ?? null,
        certifications: data.certifications ?? [],
        teachingStyles: data.teachingStyles ?? [],
        isActive: data.isActive ?? true,
      },
      update: {
        displayName: data.displayName,
        bio: data.bio ?? null,
        certifications: data.certifications ?? [],
        teachingStyles: data.teachingStyles ?? [],
        isActive: data.isActive ?? true,
      },
    });

    await this.audit.log({
      tenantId,
      userId,
      action: 'INSTRUCTOR_PROFILE_UPDATED',
      resourceType: 'InstructorProfile',
      resourceId: profile.id,
    });

    return {
      id: profile.id,
      tenantId: profile.tenantId,
      userId: profile.userId,
      displayName: profile.displayName,
      bio: profile.bio,
      certifications: profile.certifications,
      teachingStyles: profile.teachingStyles,
      isActive: profile.isActive,
    };
  }
}
