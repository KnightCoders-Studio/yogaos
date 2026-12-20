import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { prisma, Prisma, BatchScheduleType, BatchStatus, DeliveryMode, SessionStatus } from '@yogaos/database';
import {
  CreateBatchRequest,
  UpdateBatchRequest,
  BatchDetails,
  BatchListQuery,
} from '@yogaos/contracts';
import { ConflictValidationService } from './conflict-validation.service.js';
import { AuditService } from '../../common/services/audit.service.js';
import { serializableTransaction } from '../../common/utils/serializable-transaction.js';
import { parseLocalTimeToUtc, getUtcSessionDate, studioCalendarDate } from './timezone.util.js';
import { autoEnrollNewBatchSessionsForMemberships } from '../student-plans/course-enrollment.helper.js';
import {
  BranchScopeContext,
  applyBranchFilter,
  assertBranchAllowed,
} from '../../common/utils/branch-scope.util.js';

@Injectable()
export class BatchesService {
  constructor(
    private readonly conflicts: ConflictValidationService,
    private readonly audit: AuditService
  ) {}

  async getMyAssignedSequences(tenantId: string, instructorId: string, branchScope?: BranchScopeContext) {
    const batches = await prisma.classBatch.findMany({
      where: {
        tenantId,
        instructorId,
        deletedAt: null,
        status: { in: ['ACTIVE', 'PAUSED'] },
        ...applyBranchFilter('branchId', undefined, branchScope),
      },
      select: {
        id: true,
        name: true,
        status: true,
        daysOfWeek: true,
        startTime: true,
        endTime: true,
        deliveryMode: true,
        classType: { select: { name: true } },
        branch: { select: { name: true } },
        defaultSequenceVersion: {
          select: {
            id: true,
            status: true,
            versionNumber: true,
            totalEstimatedDurationSecs: true,
            timelineSnapshot: true,
            sequence: { select: { title: true, deletedAt: true } },
          },
        },
      },
      orderBy: [{ startTime: 'asc' }, { name: 'asc' }],
    });

    return batches.map(batch => {
      const version = batch.defaultSequenceVersion;
      return {
        batchId: batch.id,
        batchName: batch.name,
        status: batch.status,
        classTypeName: batch.classType.name,
        branchName: batch.branch.name,
        daysOfWeek: batch.daysOfWeek,
        startTime: batch.startTime,
        endTime: batch.endTime,
        deliveryMode: batch.deliveryMode,
        sequence: version && version.status === 'PUBLISHED' && !version.sequence.deletedAt && version.timelineSnapshot ? {
          versionId: version.id,
          title: version.sequence.title,
          versionNumber: version.versionNumber,
          durationSeconds: version.totalEstimatedDurationSecs,
          timeline: version.timelineSnapshot,
        } : null,
      };
    });
  }

  async getBatches(
    tenantId: string,
    query: BatchListQuery = { page: 1, limit: 50 },
    branchScope?: BranchScopeContext
  ): Promise<{ batches: BatchDetails[]; total: number; page: number; limit: number }> {
    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 50));
    const skip = (page - 1) * limit;

    const where: any = {
      tenantId,
      deletedAt: null,
      ...applyBranchFilter('branchId', query.branchId, branchScope),
    };
    if (query.classTypeId) where.classTypeId = query.classTypeId;
    if (query.instructorId) where.instructorId = query.instructorId;
    if (query.status) where.status = query.status as BatchStatus;

    if (query.search) {
      const search = query.search.trim();
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { classType: { name: { contains: search, mode: 'insensitive' } } },
      ];
    }

    const [total, batches] = await Promise.all([
      prisma.classBatch.count({ where }),
      prisma.classBatch.findMany({
        where,
        include: {
          classType: { select: { name: true } },
          branch: { select: { name: true } },
          room: { select: { name: true, maxMatCapacity: true } },
          instructor: { select: { fullName: true } },
          _count: { select: { sessions: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
    ]);

    const mapped: BatchDetails[] = batches.map((b) => ({
      id: b.id,
      tenantId: b.tenantId,
      classTypeId: b.classTypeId,
      classTypeName: b.classType.name,
      branchId: b.branchId,
      branchName: b.branch.name,
      roomId: b.roomId,
      roomName: b.room.name,
      roomMaxCapacity: b.room.maxMatCapacity,
      instructorId: b.instructorId,
      instructorName: b.instructor.fullName,
      name: b.name,
      description: b.description,
      scheduleType: b.scheduleType as any,
      status: b.status as any,
      deliveryMode: b.deliveryMode as any,
      dropInPrice: b.dropInPrice !== null && b.dropInPrice !== undefined ? Number(b.dropInPrice) : null,
      meetingUrl: b.meetingUrl ?? null,
      startDate: b.startDate.toISOString(),
      endDate: b.endDate ? b.endDate.toISOString() : null,
      capacity: b.capacity,
      sessionDurationMins: b.sessionDurationMins,
      daysOfWeek: b.daysOfWeek,
      startTime: b.startTime,
      endTime: b.endTime,
      sessionCount: b._count.sessions,
      createdAt: b.createdAt.toISOString(),
      updatedAt: b.updatedAt.toISOString(),
    }));

    return {
      batches: mapped,
      total,
      page,
      limit,
    };
  }

  /**
   * Everyone who belongs to this batch: course trainees (YTTC etc., added on admission Confirm)
   * and members whose fixed-batch plan is tied to it. Access checks reuse getBatch.
   */
  async getBatchStudents(
    tenantId: string,
    id: string,
    branchScope?: BranchScopeContext,
    allowedInstructorId?: string,
  ) {
    const batch = await this.getBatch(tenantId, id, branchScope, allowedInstructorId);
    const now = new Date();
    const studentSelect = { id: true, fullName: true, mobilePhone: true, email: true, status: true, deletedAt: true } as const;
    const [enrollments, memberships] = await Promise.all([
      prisma.instituteEnrollment.findMany({
        where: { tenantId, batchId: id, status: { not: 'WITHDRAWN' } },
        select: {
          id: true, status: true, createdAt: true, attendancePercent: true,
          rel_courseId: { select: { name: true, kind: true } },
          rel_studentId: { select: studentSelect },
        },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.studentMembership.findMany({
        where: { tenantId, batchIdSnapshot: id, deletedAt: null, status: { in: ['ACTIVE', 'FROZEN'] }, expiryDate: { gte: now } },
        select: { id: true, status: true, startDate: true, expiryDate: true, planNameSnapshot: true, student: { select: studentSelect } },
        orderBy: { startDate: 'asc' },
      }),
    ]);
    const rows = [
      ...enrollments
        .filter((e) => !e.rel_studentId.deletedAt)
        .map((e) => ({
          studentId: e.rel_studentId.id,
          fullName: e.rel_studentId.fullName,
          mobilePhone: e.rel_studentId.mobilePhone,
          email: e.rel_studentId.email,
          source: 'COURSE' as const,
          program: e.rel_courseId.name,
          programKind: e.rel_courseId.kind,
          status: e.status,
          since: e.createdAt.toISOString(),
          until: null as string | null,
          attendancePercent: e.attendancePercent,
        })),
      ...memberships
        .filter((m) => !m.student.deletedAt)
        .map((m) => ({
          studentId: m.student.id,
          fullName: m.student.fullName,
          mobilePhone: m.student.mobilePhone,
          email: m.student.email,
          source: 'MEMBERSHIP' as const,
          program: m.planNameSnapshot,
          programKind: null as string | null,
          status: m.status,
          since: m.startDate.toISOString(),
          until: m.expiryDate.toISOString(),
          attendancePercent: null as number | null,
        })),
    ];
    const active = new Set(rows.filter((r) => r.status === 'ACTIVE').map((r) => r.studentId)).size;
    return { batchId: batch.id, capacity: batch.capacity, activeCount: active, students: rows };
  }

  async getBatch(
    tenantId: string,
    id: string,
    branchScope?: BranchScopeContext,
    allowedInstructorId?: string,
  ): Promise<BatchDetails> {
    const b = await prisma.classBatch.findUnique({
      where: { id },
      include: {
        classType: { select: { name: true } },
        branch: { select: { name: true } },
        room: { select: { name: true, maxMatCapacity: true } },
        instructor: { select: { fullName: true } },
        defaultSequenceVersion: { select: { id: true, versionNumber: true, totalEstimatedDurationSecs: true, sequence: { select: { title: true } } } },
        _count: { select: { sessions: true } },
      },
    });

    if (!b || b.tenantId !== tenantId || b.deletedAt || (allowedInstructorId && b.instructorId !== allowedInstructorId)) {
      throw new NotFoundException('Batch not found');
    }

    assertBranchAllowed(b.branchId, branchScope);

    return {
      id: b.id,
      tenantId: b.tenantId,
      classTypeId: b.classTypeId,
      classTypeName: b.classType.name,
      branchId: b.branchId,
      branchName: b.branch.name,
      roomId: b.roomId,
      roomName: b.room.name,
      roomMaxCapacity: b.room.maxMatCapacity,
      instructorId: b.instructorId,
      instructorName: b.instructor.fullName,
      name: b.name,
      description: b.description,
      scheduleType: b.scheduleType as any,
      status: b.status as any,
      deliveryMode: b.deliveryMode as any,
      dropInPrice: b.dropInPrice !== null && b.dropInPrice !== undefined ? Number(b.dropInPrice) : null,
      meetingUrl: b.meetingUrl ?? null,
      defaultSequenceVersion: b.defaultSequenceVersion,
      startDate: b.startDate.toISOString(),
      endDate: b.endDate ? b.endDate.toISOString() : null,
      capacity: b.capacity,
      sessionDurationMins: b.sessionDurationMins,
      daysOfWeek: b.daysOfWeek,
      startTime: b.startTime,
      endTime: b.endTime,
      sessionCount: b._count.sessions,
      createdAt: b.createdAt.toISOString(),
      updatedAt: b.updatedAt.toISOString(),
    };
  }

  async assignDefaultSequence(tenantId: string, id: string, versionId: string | null, branchScope?: BranchScopeContext) {
    const batch = await prisma.classBatch.findFirst({ where: { id, tenantId, deletedAt: null }, select: { id: true, branchId: true } });
    if (!batch) throw new NotFoundException('Batch not found');
    assertBranchAllowed(batch.branchId, branchScope);
    if (versionId) {
      const version = await (prisma as any).sequenceVersion.findFirst({ where: { id: versionId, tenantId, status: 'PUBLISHED', publishedAt: { not: null }, builderVersion: 2, sequence: { tenantId, deletedAt: null, builderVersion: 2 } }, select: { id: true } });
      if (!version) throw new BadRequestException('Choose a published V2 sequence version in this organization');
    }
    await prisma.classBatch.update({ where: { id }, data: { defaultSequenceVersionId: versionId } });
    return this.getBatch(tenantId, id, branchScope);
  }

  async createBatch(
    tenantId: string,
    data: CreateBatchRequest,
    userId: string,
    branchScope?: BranchScopeContext
  ): Promise<BatchDetails> {
    assertBranchAllowed(data.branchId, branchScope);
    // 1. Validate start and end times
    if (data.startTime >= data.endTime) {
      throw new BadRequestException('Start time must be strictly before end time.');
    }

    const startDate = new Date(data.startDate);
    const endDate = data.endDate ? new Date(data.endDate) : null;
    if (endDate && startDate > endDate) {
      throw new BadRequestException('Start date cannot be after end date.');
    }

    // 2. Validate ClassType belongs to tenant
    const classType = await prisma.classType.findUnique({
      where: { id: data.classTypeId },
    });
    if (!classType || classType.tenantId !== tenantId || classType.deletedAt) {
      throw new BadRequestException('Selected class type does not exist in this organization.');
    }

    // 3. Validate Branch belongs to tenant
    const branch = await prisma.branch.findUnique({
      where: { id: data.branchId },
    });
    if (!branch || branch.tenantId !== tenantId || branch.deletedAt) {
      throw new BadRequestException('Selected branch does not exist in this organization.');
    }

    // 4. Validate Room belongs to Branch and Tenant
    const room = await prisma.room.findUnique({
      where: { id: data.roomId },
    });
    if (!room || room.tenantId !== tenantId || room.branchId !== data.branchId) {
      throw new ForbiddenException('Invalid room: Room does not belong to the selected branch and organization.');
    }

    // 5. Validate Room Capacity
    await this.conflicts.validateRoomCapacity(data.capacity, data.roomId);

    // 6. Validate Instructor has active membership in this tenant
    const membership = await prisma.organizationMember.findUnique({
      where: {
        tenantId_userId: {
          tenantId,
          userId: data.instructorId,
        },
      },
    });
    if (!membership || membership.status !== 'ACTIVE') {
      throw new BadRequestException('Assigned instructor is not an active member of this organization.');
    }

    if (data.defaultSequenceVersionId) {
      const version = await prisma.sequenceVersion.findFirst({
        where: {
          id: data.defaultSequenceVersionId,
          tenantId,
          status: 'PUBLISHED',
          publishedAt: { not: null },
          builderVersion: 2,
          sequence: { tenantId, deletedAt: null, builderVersion: 2 },
        },
        select: { id: true },
      });
      if (!version) {
        throw new BadRequestException('Choose a published V2 sequence version in this organization');
      }
    }

    const organization = await prisma.organization.findUnique({ where: { id: tenantId }, select: { timezone: true } });
    const teacherSlot = {
        instructorId: data.instructorId,
        name: data.name,
        daysOfWeek: data.daysOfWeek,
        startTime: data.startTime,
        endTime: data.endTime,
        startDate,
        endDate,
        timezone: organization?.timezone || 'Asia/Kolkata',
    };
    if (!data.status || data.status === 'ACTIVE') {
      await this.conflicts.validateRecurringTeacherSlot(teacherSlot);
    }

    // 7. Create Batch in Transaction
    const batch = await serializableTransaction(async (tx) => {
      if (!data.status || data.status === 'ACTIVE') {
        await this.conflicts.validateRecurringTeacherSlot(teacherSlot, new Date(), tx);
      }
      const created = await tx.classBatch.create({
        data: {
          tenantId,
          classTypeId: data.classTypeId,
          branchId: data.branchId,
          roomId: data.roomId,
          instructorId: data.instructorId,
          defaultSequenceVersionId: data.defaultSequenceVersionId ?? null,
          name: data.name,
          description: data.description ?? null,
          scheduleType: (data.scheduleType as BatchScheduleType) || 'RECURRING_WEEKLY',
          status: (data.status as BatchStatus) || 'ACTIVE',
          deliveryMode: (data.deliveryMode as DeliveryMode) || (classType.deliveryMode as DeliveryMode) || 'OFFLINE',
          dropInPrice: data.dropInPrice !== undefined ? data.dropInPrice : classType.dropInPrice,
          meetingUrl: data.meetingUrl?.trim() || null,
          startDate,
          endDate,
          capacity: data.capacity,
          sessionDurationMins: data.sessionDurationMins || 60,
          daysOfWeek: data.daysOfWeek,
          startTime: data.startTime,
          endTime: data.endTime,
        },
      });

      return created;
    });

    await this.audit.log({
      tenantId,
      branchId: batch.branchId,
      userId,
      action: 'BATCH_CREATE',
      resourceType: 'ClassBatch',
      resourceId: batch.id,
      details: { name: batch.name, capacity: batch.capacity, daysOfWeek: batch.daysOfWeek },
    });

    // 8. If ACTIVE, automatically generate the first 30 days of sessions
    if (batch.status === 'ACTIVE') {
      const horizonDate = new Date(Math.max(startDate.getTime(), Date.now()) + 30 * 24 * 60 * 60 * 1000);
      const targetUpToDate = endDate && endDate < horizonDate ? endDate : horizonDate;
      await this.generateBatchSessionsInternal(tenantId, batch.id, targetUpToDate);
    }

    return this.getBatch(tenantId, batch.id, branchScope);
  }

  async updateBatch(
    tenantId: string,
    id: string,
    data: UpdateBatchRequest,
    userId: string,
    branchScope?: BranchScopeContext
  ): Promise<BatchDetails> {
    const batch = await prisma.classBatch.findUnique({
      where: { id },
    });

    if (!batch || batch.tenantId !== tenantId || batch.deletedAt) {
      throw new NotFoundException('Batch not found');
    }

    assertBranchAllowed(batch.branchId, branchScope);
    if (data.branchId) {
      assertBranchAllowed(data.branchId, branchScope);
    }

    const targetRoomId = data.roomId || batch.roomId;
    const targetCapacity = data.capacity || batch.capacity;
    const targetBranchId = data.branchId ?? batch.branchId;

    if (data.classTypeId && !await prisma.classType.findFirst({
      where: { id: data.classTypeId, tenantId, deletedAt: null },
    })) {
      throw new BadRequestException('Selected class type does not exist in this organization');
    }
    if ((data.roomId || data.branchId) && !await prisma.room.findFirst({
      where: { id: targetRoomId, tenantId, branchId: targetBranchId, isActive: true },
    })) {
      throw new ForbiddenException('Choose an active room in the selected branch');
    }
    if ((data.startTime ?? batch.startTime) >= (data.endTime ?? batch.endTime)) {
      throw new BadRequestException('Start time must be strictly before end time');
    }
    const startDate = data.startDate ? new Date(data.startDate) : batch.startDate;
    const endDate = data.endDate === undefined ? batch.endDate : data.endDate ? new Date(data.endDate) : null;
    if (endDate && startDate > endDate) {
      throw new BadRequestException('Start date cannot be after end date');
    }

    if (data.roomId || data.capacity) {
      await this.conflicts.validateRoomCapacity(targetCapacity, targetRoomId);
    }

    if (data.branchId && data.branchId !== batch.branchId) {
      const branch = await prisma.branch.findUnique({ where: { id: data.branchId } });
      if (!branch || branch.tenantId !== tenantId || branch.deletedAt) {
        throw new ForbiddenException('Invalid branch');
      }
    }

    if (data.instructorId && data.instructorId !== batch.instructorId) {
      const membership = await prisma.organizationMember.findUnique({
        where: { tenantId_userId: { tenantId, userId: data.instructorId } },
      });
      if (!membership || membership.status !== 'ACTIVE') {
        throw new BadRequestException('Assigned instructor is not an active member of this organization.');
      }
    }

    const isChangingInstructor =
      Boolean(data.instructorId && data.instructorId !== batch.instructorId);

    const nextStatus = data.status ?? batch.status;
    const shouldValidateTeacherSlot = nextStatus === 'ACTIVE' && (
      isChangingInstructor ||
      (data.status === 'ACTIVE' && batch.status !== 'ACTIVE') ||
      data.daysOfWeek !== undefined ||
      data.startTime !== undefined ||
      data.endTime !== undefined ||
      data.startDate !== undefined ||
      data.endDate !== undefined
    );
    const organization = await prisma.organization.findUnique({ where: { id: tenantId }, select: { timezone: true } });
    const teacherSlot = {
        id,
        instructorId: data.instructorId ?? batch.instructorId,
        name: data.name ?? batch.name,
        daysOfWeek: data.daysOfWeek ?? batch.daysOfWeek,
        startTime: data.startTime ?? batch.startTime,
        endTime: data.endTime ?? batch.endTime,
        startDate,
        endDate,
        timezone: organization?.timezone || 'Asia/Kolkata',
    };
    if (shouldValidateTeacherSlot) {
      await this.conflicts.validateRecurringTeacherSlot(teacherSlot);
    }

    if (isChangingInstructor && data.instructorId) {
      const futureSessions = await prisma.classSessionInstance.findMany({
        where: { tenantId, batchId: id, status: SessionStatus.SCHEDULED, startTimestamp: { gt: new Date() } },
        select: { id: true, startTimestamp: true, endTimestamp: true },
      });
      for (const session of futureSessions) {
        await this.conflicts.validateInstructorAvailability(
          data.instructorId, session.startTimestamp, session.endTimestamp, session.id,
        );
      }
    }

    const updated = await serializableTransaction(async (tx) => {
      if (shouldValidateTeacherSlot) {
        await this.conflicts.validateRecurringTeacherSlot(teacherSlot, new Date(), tx);
      }
      const updatedBatch = await tx.classBatch.update({
        where: { id },
        data: {
          name: data.name ?? undefined,
          description: data.description !== undefined ? data.description : undefined,
          classTypeId: data.classTypeId ?? undefined,
          branchId: data.branchId ?? undefined,
          roomId: data.roomId ?? undefined,
          instructorId: data.instructorId ?? undefined,
          status: data.status ? (data.status as BatchStatus) : undefined,
          deliveryMode: data.deliveryMode ? (data.deliveryMode as DeliveryMode) : undefined,
          dropInPrice: data.dropInPrice !== undefined ? data.dropInPrice : undefined,
          meetingUrl: data.meetingUrl !== undefined ? (data.meetingUrl?.trim() || null) : undefined,
          startDate: data.startDate ? new Date(data.startDate) : undefined,
          endDate: data.endDate !== undefined ? (data.endDate ? new Date(data.endDate) : null) : undefined,
          capacity: data.capacity ?? undefined,
          sessionDurationMins: data.sessionDurationMins ?? undefined,
          daysOfWeek: data.daysOfWeek ?? undefined,
          startTime: data.startTime ?? undefined,
          endTime: data.endTime ?? undefined,
        },
      });

      if (isChangingInstructor && data.instructorId) {
        await tx.classSessionInstance.updateMany({
          where: {
            tenantId,
            batchId: id,
            status: SessionStatus.SCHEDULED,
            startTimestamp: { gt: new Date() },
          },
          data: {
            instructorId: data.instructorId,
          },
        });
      }

      return updatedBatch;
    });

    await this.audit.log({
      tenantId,
      branchId: updated.branchId,
      userId,
      action: 'BATCH_UPDATE',
      resourceType: 'ClassBatch',
      resourceId: id,
      details: data,
    });

    if (updated.status === 'ACTIVE' && (isChangingInstructor || data.status === 'ACTIVE')) {
      const horizonDate = new Date(Math.max(startDate.getTime(), Date.now()) + 30 * 24 * 60 * 60 * 1000);
      const targetUpToDate = endDate && endDate < horizonDate ? endDate : horizonDate;
      await this.generateBatchSessionsInternal(tenantId, id, targetUpToDate);
    }

    return this.getBatch(tenantId, id, branchScope);
  }

  async archiveBatch(
    tenantId: string,
    id: string,
    userId: string,
    branchScope?: BranchScopeContext
  ): Promise<void> {
    const batch = await prisma.classBatch.findUnique({
      where: { id },
    });

    if (!batch || batch.tenantId !== tenantId || batch.deletedAt) {
      throw new NotFoundException('Batch not found');
    }

    assertBranchAllowed(batch.branchId, branchScope);

    // Set batch status to ARCHIVED and cancel future SCHEDULED sessions
    await prisma.$transaction(async (tx) => {
      await tx.classBatch.update({
        where: { id },
        data: { status: 'ARCHIVED', deletedAt: new Date() },
      });

      await tx.classSessionInstance.updateMany({
        where: {
          batchId: id,
          status: 'SCHEDULED',
          startTimestamp: { gt: new Date() },
        },
        data: {
          status: 'CANCELLED',
          cancellationReason: 'Batch archived by management',
        },
      });
    });

    await this.audit.log({
      tenantId,
      userId,
      action: 'BATCH_ARCHIVED',
      resourceType: 'ClassBatch',
      resourceId: id,
    });
  }

  /**
   * Deterministic generation of session instances for a recurring batch up to target date.
   * Avoids duplicate generation and checks room & instructor conflicts.
   */
  async generateBatchSessionsInternal(
    tenantId: string,
    batchId: string,
    upToDate: Date,
    now = new Date()
  ): Promise<{ generatedCount: number }> {
    const batch = await prisma.classBatch.findUnique({
      where: { id: batchId },
      include: {
        organization: { select: { timezone: true } },
      },
    });

    if (!batch || batch.tenantId !== tenantId || batch.deletedAt) {
      throw new NotFoundException('Batch not found');
    }

    if (batch.status !== 'ACTIVE') return { generatedCount: 0 };
    const timezone = batch.organization.timezone || 'Asia/Kolkata';
    const effectiveStart = new Date(Math.max(
      getUtcSessionDate(batch.startDate.toISOString()).getTime(),
      studioCalendarDate(now, timezone).getTime(),
    ));
    const effectiveEnd = batch.endDate && batch.endDate < upToDate ? batch.endDate : upToDate;

    let generatedCount = 0;
    const sessionIds: string[] = [];
    const current = new Date(effectiveStart);

    while (current <= effectiveEnd) {
      const year = current.getUTCFullYear();
      const month = current.getUTCMonth() + 1;
      const day = current.getUTCDate();
      const dayOfWeek = current.getUTCDay(); // 0=Sun .. 6=Sat

      if (batch.daysOfWeek.includes(dayOfWeek)) {
        const sessionDate = getUtcSessionDate(year, month, day);

        const startTimestamp = parseLocalTimeToUtc(year, month, day, batch.startTime, timezone);
        const endTimestamp = parseLocalTimeToUtc(year, month, day, batch.endTime, timezone);
        if (startTimestamp >= now && endTimestamp > startTimestamp) {
          try {
            const result = await serializableTransaction(async (tx) => {
              const existing = await tx.classSessionInstance.findFirst({
                where: { tenantId, batchId, OR: [{ recurrenceDate: sessionDate }, { recurrenceDate: null, sessionDate }] },
                select: { id: true },
              });
              if (existing) return { id: existing.id, created: false };
              const currentBatch = await tx.classBatch.findFirst({
                where: { id: batchId, tenantId, status: 'ACTIVE', updatedAt: batch.updatedAt, deletedAt: null,
                  branch: { isActive: true, deletedAt: null }, organization: { deletedAt: null } },
                select: { id: true },
              });
              if (!currentBatch) return null;
              await this.conflicts.validateRoomAvailability(batch.roomId, startTimestamp, endTimestamp, undefined, tx);
              await this.conflicts.validateInstructorAvailability(batch.instructorId, startTimestamp, endTimestamp, undefined, tx);
              const created = await tx.classSessionInstance.create({
              data: {
                tenantId,
                batchId,
                classTypeId: batch.classTypeId,
                branchId: batch.branchId,
                roomId: batch.roomId,
                instructorId: batch.instructorId,
                sessionDate,
                recurrenceDate: sessionDate,
                startTimestamp,
                endTimestamp,
                capacity: batch.capacity,
                status: 'SCHEDULED',
                deliveryMode: batch.deliveryMode,
                dropInPrice: batch.dropInPrice,
                meetingUrl: batch.meetingUrl,
              },
                select: { id: true },
              });
              return { id: created.id, created: true };
            });
            if (result) {
              sessionIds.push(result.id);
              if (result.created) generatedCount++;
            }
          } catch (error) {
            const retryable = error instanceof Prisma.PrismaClientKnownRequestError &&
              ['P2002', 'P2034'].includes(error.code);
            if (!(error instanceof ConflictException) && !retryable) throw error;
          }
        }
      }

      // Increment by 1 calendar day
      current.setUTCDate(current.getUTCDate() + 1);
    }

    await autoEnrollNewBatchSessionsForMemberships(tenantId, batchId, sessionIds);

    return { generatedCount };
  }

  async generateSessions(
    tenantId: string,
    batchId: string,
    upToDateStr: string,
    userId: string,
    branchScope?: BranchScopeContext
  ): Promise<{ generatedCount: number; message: string }> {
    const batch = await prisma.classBatch.findUnique({
      where: { id: batchId },
      select: { tenantId: true, branchId: true, deletedAt: true },
    });
    if (!batch || batch.tenantId !== tenantId || batch.deletedAt) {
      throw new NotFoundException('Batch not found');
    }
    assertBranchAllowed(batch.branchId, branchScope);

    const upToDate = new Date(upToDateStr);
    const result = await this.generateBatchSessionsInternal(tenantId, batchId, upToDate);

    await this.audit.log({
      tenantId,
      branchId: batch.branchId,
      userId,
      action: 'SESSIONS_GENERATED',
      resourceType: 'ClassBatch',
      resourceId: batchId,
      details: { generatedCount: result.generatedCount, upToDate: upToDateStr },
    });

    return {
      generatedCount: result.generatedCount,
      message: `Successfully generated ${result.generatedCount} new session instances.`,
    };
  }
}
