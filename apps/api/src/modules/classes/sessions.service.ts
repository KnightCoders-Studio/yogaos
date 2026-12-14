import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { prisma, SessionStatus, DeliveryMode } from '@yogaos/database';
import {
  SessionCalendarQuery,
  SessionDetails,
  UpdateSessionInstanceRequest,
  CancelSessionInstanceRequest,
  InstructorSummary,
  UpdateInstructorProfileRequest,
  InstructorHubResponse,
} from '@yogaos/contracts';
import { ConflictValidationService } from './conflict-validation.service.js';
import { AuditService } from '../../common/services/audit.service.js';
import { studioCalendarDate } from './timezone.util.js';
import {
  BranchScopeContext,
  applyBranchFilter,
  assertSessionAccess,
  resolveEffectiveBranchScope,
} from '../../common/utils/branch-scope.util.js';

@Injectable()
export class SessionsService {
  constructor(
    private readonly conflicts: ConflictValidationService,
    private readonly audit: AuditService
  ) {}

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

    if (query.roomId) where.roomId = query.roomId;
    if (query.instructorId) where.instructorId = query.instructorId;
    const assignedInstructor = resolveEffectiveBranchScope(branchScope).instructorId;
    if (assignedInstructor) where.instructorId = assignedInstructor;
    if (query.classTypeId) where.classTypeId = query.classTypeId;
    if (query.status) where.status = query.status as SessionStatus;

    const sessions = await prisma.classSessionInstance.findMany({
      where,
      include: {
        batch: { select: { name: true } },
        classType: { select: { name: true } },
        branch: { select: { name: true } },
        room: { select: { name: true } },
        instructor: { select: { fullName: true } },
      },
      orderBy: { startTimestamp: 'asc' },
    });

    return sessions.map((s) => ({
      id: s.id,
      tenantId: s.tenantId,
      batchId: s.batchId,
      batchName: s.batch?.name || null,
      classTypeId: s.classTypeId,
      classTypeName: s.classType.name,
      branchId: s.branchId,
      branchName: s.branch.name,
      roomId: s.roomId,
      roomName: s.room.name,
      instructorId: s.instructorId,
      instructorName: s.instructor.fullName,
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
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
    }));
  }

  async getSession(
    tenantId: string,
    id: string,
    branchScope?: BranchScopeContext
  ): Promise<SessionDetails> {
    const session = await prisma.classSessionInstance.findFirst({
      where: { id, tenantId },
      include: {
        batch: { select: { name: true } },
        classType: { select: { name: true } },
        branch: { select: { name: true } },
        room: { select: { name: true } },
        instructor: { select: { fullName: true } },
      },
    });

    if (!session) {
      throw new NotFoundException(`Session instance with ID ${id} not found`);
    }

    assertSessionAccess(session, branchScope);

    return {
      id: session.id,
      tenantId: session.tenantId,
      batchId: session.batchId,
      batchName: session.batch?.name || null,
      classTypeId: session.classTypeId,
      classTypeName: session.classType.name,
      branchId: session.branchId,
      branchName: session.branch.name,
      roomId: session.roomId,
      roomName: session.room.name,
      instructorId: session.instructorId,
      instructorName: session.instructor.fullName,
      sessionDate: session.sessionDate.toISOString().slice(0, 10),
      startTimestamp: session.startTimestamp.toISOString(),
      endTimestamp: session.endTimestamp.toISOString(),
      capacity: session.capacity,
      status: session.status,
      deliveryMode: session.deliveryMode as any,
      dropInPrice:
        session.dropInPrice !== null && session.dropInPrice !== undefined
          ? Number(session.dropInPrice)
          : null,
      meetingUrl: session.meetingUrl ?? null,
      cancellationReason: session.cancellationReason,
      notes: session.notes,
      createdAt: session.createdAt.toISOString(),
      updatedAt: session.updatedAt.toISOString(),
    };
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

    if (session.status === SessionStatus.CANCELLED && data.status !== SessionStatus.SCHEDULED) {
      throw new BadRequestException('Cannot modify a cancelled session unless reactivating it');
    }

    const newRoomId = data.roomId ?? session.roomId;
    const newInstructorId = data.instructorId ?? session.instructorId;
    const newStart = data.startTimestamp ? new Date(data.startTimestamp) : session.startTimestamp;
    const newEnd = data.endTimestamp ? new Date(data.endTimestamp) : session.endTimestamp;

    if (newStart >= newEnd) {
      throw new BadRequestException('Session start timestamp must be strictly before end timestamp');
    }

    const newCapacity = data.capacity ?? session.capacity;
    if (newRoomId !== session.roomId && !await prisma.room.findFirst({
      where: { id: newRoomId, tenantId, branchId: session.branchId, isActive: true },
    })) {
      throw new BadRequestException('Choose a room in the session branch');
    }
    if (newInstructorId !== session.instructorId && !await prisma.organizationMember.findFirst({
      where: { tenantId, userId: newInstructorId, role: { in: ['INSTRUCTOR', 'THERAPIST', 'OWNER', 'MANAGER'] }, status: 'ACTIVE' },
    })) {
      throw new BadRequestException('Choose an active instructor from this institute');
    }
    await this.conflicts.validateRoomCapacity(newCapacity, newRoomId);

    // Validate room conflict
    await this.conflicts.validateRoomAvailability(newRoomId, newStart, newEnd, session.id);

    // Validate instructor cross-studio conflict
    await this.conflicts.validateInstructorAvailability(newInstructorId, newStart, newEnd, session.id);

    // If start time changed, calculate sessionDate
    let sessionDate = session.sessionDate;
    if (data.startTimestamp) {
      sessionDate = studioCalendarDate(newStart, session.organization.timezone);
    }

    let sanitizedMeetingUrl: string | null | undefined = undefined;
    if (data.meetingUrl !== undefined) {
      const trimmed = data.meetingUrl?.trim() || '';
      if (!trimmed) {
        sanitizedMeetingUrl = null;
      } else {
        let parsed: URL;
        try {
          parsed = new URL(trimmed);
        } catch {
          throw new BadRequestException('Meeting URL must be a valid URL starting with https:// or http://');
        }
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          throw new BadRequestException('Meeting URL must start with https:// or http://');
        }
        sanitizedMeetingUrl = trimmed;
      }
    }

    const updated = await prisma.classSessionInstance.update({
      where: { id: session.id },
      data: {
        roomId: newRoomId,
        instructorId: newInstructorId,
        startTimestamp: newStart,
        endTimestamp: newEnd,
        sessionDate,
        recurrenceDate: session.batchId && data.startTimestamp
          ? (session.recurrenceDate ?? session.sessionDate)
          : undefined,
        capacity: newCapacity,
        status: data.status ? (data.status as SessionStatus) : undefined,
        deliveryMode: data.deliveryMode ? (data.deliveryMode as DeliveryMode) : undefined,
        dropInPrice: data.dropInPrice !== undefined ? data.dropInPrice : undefined,
        meetingUrl: sanitizedMeetingUrl,
        notes: data.notes !== undefined ? data.notes : undefined,
      },
      include: {
        batch: { select: { name: true } },
        classType: { select: { name: true } },
        branch: { select: { name: true } },
        room: { select: { name: true } },
        instructor: { select: { fullName: true } },
      },
    });

    await this.audit.log({
      tenantId,
      branchId: session.branchId,
      userId,
      action: 'CLASS_SESSION_UPDATED',
      resourceType: 'ClassSessionInstance',
      resourceId: session.id,
      details: {
        previousRoomId: session.roomId,
        newRoomId,
        previousInstructorId: session.instructorId,
        newInstructorId,
        previousStart: session.startTimestamp.toISOString(),
        newStart: newStart.toISOString(),
      },
    });

    return {
      id: updated.id,
      tenantId: updated.tenantId,
      batchId: updated.batchId,
      batchName: updated.batch?.name || null,
      classTypeId: updated.classTypeId,
      classTypeName: updated.classType.name,
      branchId: updated.branchId,
      branchName: updated.branch.name,
      roomId: updated.roomId,
      roomName: updated.room.name,
      instructorId: updated.instructorId,
      instructorName: updated.instructor.fullName,
      sessionDate: updated.sessionDate.toISOString().slice(0, 10),
      startTimestamp: updated.startTimestamp.toISOString(),
      endTimestamp: updated.endTimestamp.toISOString(),
      capacity: updated.capacity,
      status: updated.status,
      deliveryMode: updated.deliveryMode as any,
      dropInPrice:
        updated.dropInPrice !== null && updated.dropInPrice !== undefined
          ? Number(updated.dropInPrice)
          : null,
      meetingUrl: updated.meetingUrl ?? null,
      cancellationReason: updated.cancellationReason,
      notes: updated.notes,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    };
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
      include: {
        batch: { select: { name: true } },
        classType: { select: { name: true } },
        branch: { select: { name: true } },
        room: { select: { name: true } },
        instructor: { select: { fullName: true } },
      },
    });

    if (!session) {
      throw new NotFoundException(`Session instance with ID ${id} not found`);
    }

    assertSessionAccess(session, branchScope);

    if (session.status === SessionStatus.CANCELLED) {
      return {
        id: session.id,
        tenantId: session.tenantId,
        batchId: session.batchId,
        batchName: session.batch?.name || null,
        classTypeId: session.classTypeId,
        classTypeName: session.classType.name,
        branchId: session.branchId,
        branchName: session.branch.name,
        roomId: session.roomId,
        roomName: session.room.name,
        instructorId: session.instructorId,
        instructorName: session.instructor.fullName,
        sessionDate: session.sessionDate.toISOString().slice(0, 10),
        startTimestamp: session.startTimestamp.toISOString(),
        endTimestamp: session.endTimestamp.toISOString(),
        capacity: session.capacity,
        status: session.status,
        deliveryMode: session.deliveryMode as any,
        dropInPrice:
          session.dropInPrice !== null && session.dropInPrice !== undefined
            ? Number(session.dropInPrice)
            : null,
        meetingUrl: session.meetingUrl ?? null,
        cancellationReason: session.cancellationReason,
        notes: session.notes,
        createdAt: session.createdAt.toISOString(),
        updatedAt: session.updatedAt.toISOString(),
      };
    }

    const updated = await prisma.classSessionInstance.update({
      where: { id: session.id },
      data: {
        status: SessionStatus.CANCELLED,
        cancellationReason: data.cancellationReason,
      },
      include: {
        batch: { select: { name: true } },
        classType: { select: { name: true } },
        branch: { select: { name: true } },
        room: { select: { name: true } },
        instructor: { select: { fullName: true } },
      },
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

    return {
      id: updated.id,
      tenantId: updated.tenantId,
      batchId: updated.batchId,
      batchName: updated.batch?.name || null,
      classTypeId: updated.classTypeId,
      classTypeName: updated.classType.name,
      branchId: updated.branchId,
      branchName: updated.branch.name,
      roomId: updated.roomId,
      roomName: updated.room.name,
      instructorId: updated.instructorId,
      instructorName: updated.instructor.fullName,
      sessionDate: updated.sessionDate.toISOString().slice(0, 10),
      startTimestamp: updated.startTimestamp.toISOString(),
      endTimestamp: updated.endTimestamp.toISOString(),
      capacity: updated.capacity,
      status: updated.status,
      deliveryMode: updated.deliveryMode as any,
      dropInPrice:
        updated.dropInPrice !== null && updated.dropInPrice !== undefined
          ? Number(updated.dropInPrice)
          : null,
      meetingUrl: updated.meetingUrl ?? null,
      cancellationReason: updated.cancellationReason,
      notes: updated.notes,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  async getInstructors(tenantId: string): Promise<InstructorSummary[]> {
    const now = new Date();
    const [members, profiles, batchCounts, upcomingCounts] = await Promise.all([
      prisma.organizationMember.findMany({
        where: {
          tenantId,
          status: 'ACTIVE',
          role: { in: ['INSTRUCTOR', 'MANAGER', 'OWNER'] },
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
    const [profile, upcoming, completed] = await Promise.all([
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
          batch: { select: { name: true } },
          classType: { select: { name: true } },
          branch: { select: { name: true } },
          room: { select: { name: true } },
          instructor: { select: { fullName: true } },
        },
        orderBy: { startTimestamp: 'asc' },
        take: 25,
      }),
      prisma.classSessionInstance.findMany({
        where: {
          tenantId,
          instructorId: userId,
          status: 'COMPLETED',
        },
        include: {
          batch: { select: { name: true } },
          classType: { select: { name: true } },
          branch: { select: { name: true } },
          room: { select: { name: true } },
          instructor: { select: { fullName: true } },
        },
        orderBy: { startTimestamp: 'desc' },
        take: 50,
      }),
    ]);

    const mapSession = (s: any): SessionDetails => ({
      id: s.id,
      tenantId: s.tenantId,
      batchId: s.batchId,
      batchName: s.batch?.name || null,
      classTypeId: s.classTypeId,
      classTypeName: s.classType.name,
      branchId: s.branchId,
      branchName: s.branch.name,
      roomId: s.roomId,
      roomName: s.room.name,
      instructorId: s.instructorId,
      instructorName: s.instructor.fullName,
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
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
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
      upcomingSessions: upcoming.map(mapSession),
      recentCompletedSessions: completed.slice(0, 10).map(mapSession),
      stats: {
        upcomingCount: upcoming.length,
        completedCount: completed.length,
        totalTeachingHours: Math.round((totalMinutes / 60) * 10) / 10,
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
