import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import {
  prisma,
  Prisma,
  BatchCategory,
  BatchDiscountType,
  BatchPricingInterval,
  BatchScheduleType,
  BatchStatus,
  DeliveryMode,
  SessionStatus,
} from '@yogaos/database';
import {
  CreateBatchRequest,
  UpdateBatchRequest,
  BatchDetails,
  BatchListQuery,
  BatchPricingPackageInput,
  CreateBatchPricingPackageRequest,
  UpdateBatchPricingPackageRequest,
  BatchPricingPackageDetails,
  BatchWeeklySlotDetails,
  CreateBatchWeeklySlotRequest,
  UpdateBatchWeeklySlotRequest,
  BulkSaveWeeklySlotsRequest,
} from '@yogaos/contracts';
import { ConflictValidationService, type WeeklySlotConflictInput } from './conflict-validation.service.js';
import { AuditService } from '../../common/services/audit.service.js';
import { serializableTransaction } from '../../common/utils/serializable-transaction.js';
import { parseLocalTimeToUtc, getUtcSessionDate, studioCalendarDate } from './timezone.util.js';
import {
  BranchScopeContext,
  applyBranchFilter,
  assertBranchAllowed,
} from '../../common/utils/branch-scope.util.js';

const DEFAULT_DURATION_DAYS_BY_INTERVAL: Record<'MONTHLY' | 'THREE_MONTH' | 'YEARLY', number> = {
  MONTHLY: 30,
  THREE_MONTH: 90,
  YEARLY: 365,
};

const DEFAULT_PACKAGE_NAME_BY_INTERVAL: Record<BatchPricingInterval, string> = {
  MONTHLY: 'Monthly Package',
  THREE_MONTH: '3-Month Package',
  YEARLY: 'Yearly Package',
  CUSTOM: 'Custom Package',
};

const V2_ALLOWED_STATUS_TRANSITIONS: Record<string, string[]> = {
  DRAFT: ['DRAFT', 'PUBLISHED', 'ARCHIVED'],
  PUBLISHED: ['PUBLISHED', 'PAUSED', 'COMPLETED', 'ARCHIVED'],
  PAUSED: ['PAUSED', 'PUBLISHED', 'COMPLETED', 'ARCHIVED'],
  COMPLETED: ['COMPLETED', 'ARCHIVED'],
  ARCHIVED: ['ARCHIVED'],
  ACTIVE: ['ACTIVE', 'PAUSED', 'COMPLETED', 'ARCHIVED'],
};

const SEQUENCE_VERSION_SELECT = {
  id: true,
  versionNumber: true,
  totalEstimatedDurationSecs: true,
  sequence: { select: { title: true } },
} as const;

const WEEKLY_SLOT_INCLUDE = {
  instructor: { select: { id: true, fullName: true } },
  defaultSequenceVersion: { select: SEQUENCE_VERSION_SELECT },
} as const;

const BATCH_INCLUDE = {
  classType: { select: { name: true } },
  branch: { select: { name: true } },
  room: { select: { name: true, maxMatCapacity: true } },
  instructor: { select: { fullName: true } },
  defaultSequenceVersion: { select: SEQUENCE_VERSION_SELECT },
  pricingPackages: {
    orderBy: [{ isActive: 'desc' as const }, { durationDays: 'asc' as const }, { createdAt: 'asc' as const }],
  },
  weeklySlots: {
    include: WEEKLY_SLOT_INCLUDE,
    orderBy: [
      { dayOfWeek: 'asc' as const },
      { startTime: 'asc' as const },
      { sortOrder: 'asc' as const },
      { createdAt: 'asc' as const },
    ],
  },
  _count: { select: { sessions: true } },
};

function addUtcDays(date: Date, days: number): Date {
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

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
        classTypeName: batch.classType?.name ?? 'General',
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

  private computeEffectivePrice(
    price: number,
    discountType: BatchDiscountType,
    discountValue: number
  ): number {
    if (discountType === 'PERCENT') {
      return Math.max(0, Number((price * (1 - discountValue / 100)).toFixed(2)));
    }
    if (discountType === 'FIXED') {
      return Math.max(0, Number((price - discountValue).toFixed(2)));
    }
    return Number(price.toFixed(2));
  }

  private mapPricingPackage(pkg: any): BatchPricingPackageDetails {
    const price = Number(pkg.price);
    const discountValue = Number(pkg.discountValue ?? 0);
    const discountType = pkg.discountType as BatchDiscountType;
    const effectivePrice =
      pkg.effectivePrice !== undefined && pkg.effectivePrice !== null
        ? Number(pkg.effectivePrice)
        : this.computeEffectivePrice(price, discountType, discountValue);
    return {
      id: pkg.id,
      tenantId: pkg.tenantId,
      batchId: pkg.batchId,
      label: pkg.name ?? null,
      intervalType: pkg.intervalType,
      durationDays: pkg.durationDays,
      price,
      discountType,
      discountValue,
      effectivePrice,
      currency: pkg.currency,
      isActive: pkg.isActive,
      createdAt: pkg.createdAt.toISOString(),
      updatedAt: pkg.updatedAt.toISOString(),
    };
  }

  private mapWeeklySlot(slot: any, batch: any): BatchWeeklySlotDetails {
    const inheritsInstructor = !slot.instructorId;
    const effectiveInstructorId = slot.instructorId ?? batch.instructorId ?? null;
    const effectiveInstructorName = inheritsInstructor
      ? batch.instructor?.fullName ?? null
      : slot.instructor?.fullName ?? null;
    const effectiveSequenceVersion = slot.inheritDefaultSequence
      ? batch.defaultSequenceVersion ?? null
      : slot.defaultSequenceVersion ?? null;

    return {
      id: slot.id,
      tenantId: slot.tenantId,
      batchId: slot.batchId,
      dayOfWeek: slot.dayOfWeek,
      startTime: slot.startTime,
      endTime: slot.endTime,
      instructorId: slot.instructorId ?? null,
      instructorName: slot.instructor?.fullName ?? null,
      inheritsInstructor,
      effectiveInstructorId,
      effectiveInstructorName,
      inheritDefaultSequence: slot.inheritDefaultSequence ?? true,
      defaultSequenceVersionId: slot.defaultSequenceVersionId ?? null,
      defaultSequenceVersion: slot.defaultSequenceVersion ?? null,
      effectiveSequenceVersion,
      title: slot.title ?? null,
      description: slot.description ?? null,
      isActive: slot.isActive,
      sortOrder: slot.sortOrder ?? 0,
      createdAt: slot.createdAt.toISOString(),
      updatedAt: slot.updatedAt.toISOString(),
    };
  }

  private mapBatch(b: any): BatchDetails {
    return {
      id: b.id,
      tenantId: b.tenantId,
      classTypeId: b.classTypeId ?? null,
      classTypeName: b.classType?.name ?? null,
      branchId: b.branchId,
      branchName: b.branch?.name,
      roomId: b.roomId ?? null,
      roomName: b.room?.name ?? null,
      roomMaxCapacity: b.room?.maxMatCapacity ?? null,
      instructorId: b.instructorId ?? null,
      instructorName: b.instructor?.fullName ?? null,
      name: b.name,
      description: b.description ?? null,
      category: (b.category ?? 'PRACTICING') as any,
      customCategoryLabel: b.customCategoryLabel ?? null,
      batchModelVersion: b.batchModelVersion ?? 1,
      scheduleType: b.scheduleType as any,
      status: b.status as any,
      deliveryMode: b.deliveryMode as any,
      dropInPrice: b.dropInPrice !== null && b.dropInPrice !== undefined ? Number(b.dropInPrice) : null,
      meetingUrl: b.meetingUrl ?? null,
      defaultSequenceVersion: b.defaultSequenceVersion ?? null,
      pricingPackages: Array.isArray(b.pricingPackages)
        ? b.pricingPackages.map((pkg: any) => this.mapPricingPackage(pkg))
        : [],
      weeklySlots: Array.isArray(b.weeklySlots)
        ? b.weeklySlots.map((slot: any) => this.mapWeeklySlot(slot, b))
        : [],
      startDate: b.startDate.toISOString(),
      endDate: b.endDate ? b.endDate.toISOString() : null,
      capacity: b.capacity ?? null,
      sessionDurationMins: b.sessionDurationMins,
      daysOfWeek: b.daysOfWeek ?? [],
      startTime: b.startTime ?? null,
      endTime: b.endTime ?? null,
      sessionCount: b._count?.sessions ?? 0,
      createdAt: b.createdAt.toISOString(),
      updatedAt: b.updatedAt.toISOString(),
    };
  }

  private normalizeCategoryFields(
    category: BatchCategory,
    customCategoryLabel: string | null | undefined,
    existingLabel?: string | null
  ): { category: BatchCategory; customCategoryLabel: string | null } {
    if (category !== 'OTHER') {
      if (typeof customCategoryLabel === 'string' && customCategoryLabel.trim().length > 0) {
        throw new BadRequestException('Custom category label can only be set when category is OTHER.');
      }
      return { category, customCategoryLabel: null };
    }
    const raw = customCategoryLabel === undefined ? existingLabel : customCategoryLabel;
    const trimmed = typeof raw === 'string' ? raw.trim() : null;
    return {
      category,
      customCategoryLabel: trimmed && trimmed.length > 0 ? trimmed : null,
    };
  }

  private normalizeAndValidatePricingPackage(
    input: BatchPricingPackageInput | UpdateBatchPricingPackageRequest,
    orgCurrency: string,
    existing?: {
      name: string;
      intervalType: BatchPricingInterval;
      durationDays: number;
      price: Prisma.Decimal | number;
      discountType: BatchDiscountType;
      discountValue: Prisma.Decimal | number;
      currency: string;
      isActive: boolean;
    }
  ) {
    const intervalType = (input.intervalType ?? existing?.intervalType) as BatchPricingInterval | undefined;
    if (!intervalType) {
      throw new BadRequestException('Pricing intervalType is required.');
    }

    const durationDays =
      input.durationDays !== undefined
        ? Number(input.durationDays)
        : input.intervalType !== undefined && input.intervalType !== 'CUSTOM'
          ? DEFAULT_DURATION_DAYS_BY_INTERVAL[input.intervalType]
          : existing?.durationDays !== undefined && existing?.intervalType === intervalType
            ? existing.durationDays
            : intervalType !== 'CUSTOM'
              ? DEFAULT_DURATION_DAYS_BY_INTERVAL[intervalType]
              : undefined;

    if (!durationDays || !Number.isInteger(durationDays) || durationDays < 1) {
      throw new BadRequestException('Pricing durationDays must be a positive integer.');
    }

    const price = input.price !== undefined ? Number(input.price) : existing ? Number(existing.price) : NaN;
    if (!Number.isFinite(price) || price < 0) {
      throw new BadRequestException('Pricing amount must be non-negative.');
    }

    const discountType = (input.discountType ?? existing?.discountType ?? 'NONE') as BatchDiscountType;
    const rawDiscountValue =
      input.discountValue !== undefined
        ? Number(input.discountValue)
        : input.discountType === 'NONE'
          ? 0
          : existing
            ? Number(existing.discountValue)
            : 0;

    if (!Number.isFinite(rawDiscountValue) || rawDiscountValue < 0) {
      throw new BadRequestException('Discount value must be non-negative.');
    }
    if (discountType === 'NONE' && rawDiscountValue > 0) {
      throw new BadRequestException('Discount value must be 0 when discountType is NONE.');
    }
    if (discountType === 'PERCENT' && rawDiscountValue > 100) {
      throw new BadRequestException('Percent discount cannot exceed 100%.');
    }
    if (discountType === 'FIXED' && rawDiscountValue > price) {
      throw new BadRequestException('Fixed discount cannot exceed package price.');
    }

    const expectedCurrency = (orgCurrency || 'INR').trim().toUpperCase();
    const resolvedCurrency = (input.currency ?? existing?.currency ?? expectedCurrency).trim().toUpperCase();
    if (resolvedCurrency !== expectedCurrency) {
      throw new BadRequestException(
        `Package currency (${resolvedCurrency}) must match organization currency (${expectedCurrency}).`
      );
    }

    const rawLabel = input.label !== undefined ? input.label : existing?.name ?? null;
    const trimmedLabel = typeof rawLabel === 'string' ? rawLabel.trim() : '';
    const name =
      trimmedLabel.length > 0
        ? trimmedLabel
        : intervalType === 'CUSTOM'
          ? `Custom (${durationDays} Days)`
          : DEFAULT_PACKAGE_NAME_BY_INTERVAL[intervalType];
    const isActive = input.isActive !== undefined ? input.isActive : (existing?.isActive ?? true);
    const effectiveDiscount = discountType === 'NONE' ? 0 : rawDiscountValue;

    return {
      name,
      intervalType,
      durationDays,
      price,
      discountType,
      discountValue: effectiveDiscount,
      effectivePrice: this.computeEffectivePrice(price, discountType, effectiveDiscount),
      currency: resolvedCurrency,
      isActive,
    };
  }

  private async validateInstructorMember(tenantId: string, instructorId: string): Promise<void> {
    const membership = await prisma.organizationMember.findUnique({
      where: { tenantId_userId: { tenantId, userId: instructorId } },
    });
    if (
      !membership ||
      membership.status !== 'ACTIVE' ||
      !['INSTRUCTOR', 'THERAPIST', 'OWNER', 'MANAGER'].includes(membership.role)
    ) {
      throw new BadRequestException('Assigned instructor is not an active teaching member of this organization.');
    }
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

  private assertValidV2StatusTransition(
    currentStatus: BatchStatus,
    nextStatus: BatchStatus,
    hasActiveWeeklySlots = false,
    category: BatchCategory = 'PRACTICING'
  ) {
    if (nextStatus === 'ACTIVE') {
      throw new BadRequestException('V2 batches use PUBLISHED status instead of legacy ACTIVE.');
    }
    if (currentStatus === 'ARCHIVED' && nextStatus !== 'ARCHIVED') {
      throw new BadRequestException('Archived batches cannot change status.');
    }
    const allowed = V2_ALLOWED_STATUS_TRANSITIONS[currentStatus] ?? [];
    if (!allowed.includes(nextStatus)) {
      throw new BadRequestException(`Cannot transition batch from ${currentStatus} to ${nextStatus}.`);
    }
    // A YTTC batch follows the course syllabus, so it needs no weekly schedule.
    if (nextStatus === 'PUBLISHED' && !hasActiveWeeklySlots && category !== 'YTTC') {
      throw new BadRequestException(
        'Cannot publish batch without at least one active weekly class slot. Add a class slot in the Weekly Schedule first.'
      );
    }
  }

  private toConflictInputs(
    slots: Array<{
      id?: string;
      dayOfWeek: number;
      startTime: string;
      endTime: string;
      instructorId: string | null;
      isActive: boolean;
    }>,
    batch: {
      id: string;
      instructorId: string | null;
      startDate: Date;
      endDate: Date | null;
      organization: { timezone: string };
    },
    options?: { allowMissingInstructor?: boolean }
  ): WeeklySlotConflictInput[] {
    const active = slots.filter((s) => s.isActive);
    const out: WeeklySlotConflictInput[] = [];
    for (const s of active) {
      const effectiveInstructorId = s.instructorId ?? batch.instructorId;
      if (!effectiveInstructorId) {
        if (options?.allowMissingInstructor) continue;
        throw new BadRequestException(
          'Every active weekly slot must have an assigned teacher (directly or via Batch default).'
        );
      }
      out.push({
        slotId: s.id,
        batchId: batch.id,
        instructorId: effectiveInstructorId,
        dayOfWeek: s.dayOfWeek,
        startTime: s.startTime,
        endTime: s.endTime,
        startDate: batch.startDate,
        endDate: batch.endDate,
        timezone: batch.organization.timezone || 'Asia/Kolkata',
      });
    }
    return out;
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
      ...applyBranchFilter('branchId', query.branchId, branchScope),
    };
    if (query.status === 'ARCHIVED') {
      where.status = 'ARCHIVED';
    } else {
      where.deletedAt = null;
      if (query.status) where.status = query.status as BatchStatus;
    }

    if (query.classTypeId) where.classTypeId = query.classTypeId;
    if (query.instructorId) where.instructorId = query.instructorId;
    if (query.category) where.category = query.category as BatchCategory;
    if (query.deliveryMode) where.deliveryMode = query.deliveryMode as DeliveryMode;

    if (query.search) {
      const search = query.search.trim();
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
        { customCategoryLabel: { contains: search, mode: 'insensitive' } },
        { classType: { is: { name: { contains: search, mode: 'insensitive' } } } },
      ];
    }

    const [total, batches] = await Promise.all([
      prisma.classBatch.count({ where }),
      prisma.classBatch.findMany({
        where,
        include: BATCH_INCLUDE,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
    ]);

    return {
      batches: batches.map((b) => this.mapBatch(b)),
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
      include: BATCH_INCLUDE,
    });

    if (!b || b.tenantId !== tenantId || (b.deletedAt && b.status !== 'ARCHIVED') || (allowedInstructorId && b.instructorId !== allowedInstructorId)) {
      throw new NotFoundException('Batch not found');
    }

    assertBranchAllowed(b.branchId, branchScope);

    return this.mapBatch(b);
  }

  async assignDefaultSequence(
    tenantId: string,
    id: string,
    versionId: string | null,
    branchScope?: BranchScopeContext
  ) {
    return this.updateBatch(
      tenantId,
      id,
      { defaultSequenceVersionId: versionId },
      'SYSTEM',
      branchScope
    );
  }

  async createBatch(
    tenantId: string,
    data: CreateBatchRequest,
    userId: string,
    branchScope?: BranchScopeContext
  ): Promise<BatchDetails> {
    assertBranchAllowed(data.branchId, branchScope);

    const isLegacyV1Payload = Boolean(
      data.classTypeId &&
        Array.isArray(data.daysOfWeek) &&
        data.daysOfWeek.length > 0 &&
        data.startTime &&
        data.endTime
    );

    if (data.startTime && data.endTime && data.startTime >= data.endTime) {
      throw new BadRequestException('Start time must be strictly before end time.');
    }

    const organization = await prisma.organization.findUnique({
      where: { id: tenantId },
      select: { timezone: true, currency: true },
    });
    if (!organization) {
      throw new NotFoundException('Organization not found.');
    }

    const isYttc = data.category === 'YTTC';
    if (!data.startDate && !isYttc) {
      throw new BadRequestException('Start date is required.');
    }
    const startDate = data.startDate
      ? new Date(data.startDate)
      : studioCalendarDate(new Date(), organization.timezone || 'Asia/Kolkata');
    const endDate = data.endDate ? new Date(data.endDate) : null;
    if (endDate && startDate > endDate) {
      throw new BadRequestException('Start date cannot be after end date.');
    }

    const branch = await prisma.branch.findUnique({
      where: { id: data.branchId },
    });
    if (!branch || branch.tenantId !== tenantId || branch.deletedAt) {
      throw new BadRequestException('Selected branch does not exist in this organization.');
    }
    if (isYttc && data.status === 'PUBLISHED' && !branch.isActive) {
      throw new BadRequestException('Cannot publish batch in an inactive or deleted branch.');
    }

    let classType: { deliveryMode: DeliveryMode; dropInPrice: Prisma.Decimal | null } | null = null;
    if (data.classTypeId) {
      const found = await prisma.classType.findUnique({ where: { id: data.classTypeId } });
      if (!found || found.tenantId !== tenantId || found.deletedAt) {
        throw new BadRequestException('Selected class type does not exist in this organization.');
      }
      classType = found;
    } else if (isLegacyV1Payload) {
      throw new BadRequestException('Selected class type does not exist in this organization.');
    }

    let resolvedRoomId: string | null = null;
    let resolvedCapacity: number | null = data.capacity ?? null;
    if (data.roomId) {
      const room = await prisma.room.findUnique({ where: { id: data.roomId } });
      if (!room || room.tenantId !== tenantId || room.branchId !== data.branchId) {
        throw new BadRequestException('Selected room does not belong to the selected branch and organization.');
      }
      resolvedRoomId = room.id;
      resolvedCapacity = data.capacity ?? room.maxMatCapacity;
    } else if (isLegacyV1Payload) {
      const fallbackRoom = await prisma.room.findFirst({
        where: { tenantId, branchId: data.branchId, isActive: true },
        orderBy: { createdAt: 'asc' },
      });
      if (fallbackRoom) {
        resolvedRoomId = fallbackRoom.id;
        resolvedCapacity = data.capacity ?? fallbackRoom.maxMatCapacity;
      }
    }

    if (data.instructorId) {
      await this.validateInstructorMember(tenantId, data.instructorId);
    } else if (isLegacyV1Payload) {
      throw new BadRequestException('Instructor is required for legacy recurring batches.');
    }

    if (data.defaultSequenceVersionId) {
      await this.validatePublishedV2Sequence(tenantId, data.defaultSequenceVersionId);
    }

    const { category, customCategoryLabel } = this.normalizeCategoryFields(
      (data.category ?? 'PRACTICING') as BatchCategory,
      data.customCategoryLabel
    );

    const normalizedPackages = (data.pricingPackages ?? []).map((pkg) =>
      this.normalizeAndValidatePricingPackage(pkg, organization.currency)
    );

    const batchModelVersion = isLegacyV1Payload ? 1 : 2;
    const requestedStatus: BatchStatus = isLegacyV1Payload
      ? ((data.status as BatchStatus | undefined) ?? 'ACTIVE')
      : ((data.status as BatchStatus | undefined) ?? 'DRAFT');

    if (batchModelVersion === 2 && requestedStatus !== 'DRAFT' && !(isYttc && requestedStatus === 'PUBLISHED')) {
      if (requestedStatus === 'PUBLISHED') {
        throw new BadRequestException(
          'Cannot publish a batch without at least one active weekly class slot. Save as Draft and configure the Weekly Schedule first.'
        );
      }
      if (requestedStatus === 'ACTIVE') {
        throw new BadRequestException(
          'V2 batches use DRAFT/PUBLISHED lifecycle statuses and must start as DRAFT.'
        );
      }
      throw new BadRequestException('New batches must start in DRAFT status.');
    }

    const teacherSlot =
      isLegacyV1Payload && data.instructorId && data.daysOfWeek?.length && data.startTime && data.endTime
        ? {
            instructorId: data.instructorId,
            name: data.name,
            daysOfWeek: data.daysOfWeek,
            startTime: data.startTime,
            endTime: data.endTime,
            startDate,
            endDate,
            timezone: organization.timezone || 'Asia/Kolkata',
          }
        : null;

    if (isLegacyV1Payload && requestedStatus === 'ACTIVE' && teacherSlot) {
      await this.conflicts.validateRecurringTeacherSlot(teacherSlot);
    }

    const batch = await serializableTransaction(async (tx) => {
      if (isLegacyV1Payload && requestedStatus === 'ACTIVE' && teacherSlot) {
        await this.conflicts.validateRecurringTeacherSlot(teacherSlot, new Date(), tx);
      }
      return tx.classBatch.create({
        data: {
          tenantId,
          classTypeId: data.classTypeId ?? null,
          branchId: data.branchId,
          roomId: resolvedRoomId,
          instructorId: data.instructorId ?? null,
          defaultSequenceVersionId: data.defaultSequenceVersionId ?? null,
          name: data.name.trim(),
          description: data.description ?? null,
          category,
          customCategoryLabel,
          batchModelVersion,
          scheduleType: (data.scheduleType as BatchScheduleType) || 'RECURRING_WEEKLY',
          status: requestedStatus,
          deliveryMode: (data.deliveryMode as DeliveryMode) || (classType?.deliveryMode as DeliveryMode) || 'OFFLINE',
          dropInPrice: data.dropInPrice !== undefined ? data.dropInPrice : (classType?.dropInPrice ?? null),
          meetingUrl: data.meetingUrl?.trim() || null,
          startDate,
          endDate,
          capacity: resolvedCapacity,
          sessionDurationMins: data.sessionDurationMins || 60,
          daysOfWeek: isLegacyV1Payload ? (data.daysOfWeek ?? []) : [],
          startTime: isLegacyV1Payload ? (data.startTime ?? null) : null,
          endTime: isLegacyV1Payload ? (data.endTime ?? null) : null,
          pricingPackages:
            normalizedPackages.length > 0
              ? {
                  create: normalizedPackages.map((pkg) => ({
                    tenantId,
                    ...pkg,
                  })),
                }
              : undefined,
        },
      });
    });

    await this.audit.log({
      tenantId,
      branchId: batch.branchId,
      userId,
      action: 'BATCH_CREATE',
      resourceType: 'ClassBatch',
      resourceId: batch.id,
      details: {
        name: batch.name,
        category: batch.category,
        batchModelVersion: batch.batchModelVersion,
        status: batch.status,
      },
    });

    if (batch.batchModelVersion === 1 && batch.status === 'ACTIVE') {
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
      include: {
        pricingPackages: true,
        weeklySlots: true,
        branch: { select: { id: true, isActive: true, deletedAt: true } },
        organization: { select: { timezone: true, currency: true, deletedAt: true } },
      },
    });

    if (!batch || batch.tenantId !== tenantId || (batch.deletedAt && batch.status !== 'ARCHIVED')) {
      throw new NotFoundException('Batch not found');
    }
    if (batch.status === 'ARCHIVED') {
      throw new BadRequestException('Archived batches cannot be edited.');
    }

    assertBranchAllowed(batch.branchId, branchScope);
    if (data.branchId) {
      assertBranchAllowed(data.branchId, branchScope);
    }

    const organization = batch.organization;
    const targetBranchId = data.branchId ?? batch.branchId;
    const targetRoomId = data.roomId === undefined ? batch.roomId : data.roomId;

    if (data.classTypeId) {
      const classType = await prisma.classType.findFirst({
        where: { id: data.classTypeId, tenantId, deletedAt: null },
      });
      if (!classType) {
        throw new BadRequestException('Selected class type does not exist in this organization');
      }
    }

    if ((data.roomId || data.branchId) && targetRoomId) {
      const room = await prisma.room.findFirst({
        where: { id: targetRoomId, tenantId, branchId: targetBranchId, isActive: true },
      });
      if (!room) {
        throw new ForbiddenException('Choose an active room in the selected branch');
      }
    }

    const effectiveStartTime = data.startTime === undefined ? batch.startTime : data.startTime;
    const effectiveEndTime = data.endTime === undefined ? batch.endTime : data.endTime;
    if (effectiveStartTime && effectiveEndTime && effectiveStartTime >= effectiveEndTime) {
      throw new BadRequestException('Start time must be strictly before end time');
    }

    const startDate = data.startDate ? new Date(data.startDate) : batch.startDate;
    const endDate = data.endDate === undefined ? batch.endDate : data.endDate ? new Date(data.endDate) : null;
    if (endDate && startDate > endDate) {
      throw new BadRequestException('Start date cannot be after end date');
    }

    if (data.branchId && data.branchId !== batch.branchId) {
      const branch = await prisma.branch.findUnique({ where: { id: data.branchId } });
      if (!branch || branch.tenantId !== tenantId || branch.deletedAt || !branch.isActive) {
        throw new ForbiddenException('Invalid or inactive branch');
      }
    } else if (data.status === 'PUBLISHED' && (!batch.branch.isActive || batch.branch.deletedAt)) {
      throw new BadRequestException('Cannot publish batch in an inactive or deleted branch.');
    }

    if (data.instructorId && data.instructorId !== batch.instructorId) {
      await this.validateInstructorMember(tenantId, data.instructorId);
    }

    if (data.defaultSequenceVersionId) {
      await this.validatePublishedV2Sequence(tenantId, data.defaultSequenceVersionId);
    }

    const targetCategory = (data.category ?? batch.category) as BatchCategory;
    const { category, customCategoryLabel } = this.normalizeCategoryFields(
      targetCategory,
      data.customCategoryLabel,
      batch.customCategoryLabel
    );

    const nextInstructorId = data.instructorId === undefined ? batch.instructorId : data.instructorId;
    const nextSequenceVersionId =
      data.defaultSequenceVersionId === undefined ? batch.defaultSequenceVersionId : data.defaultSequenceVersionId;
    const nextStatus = (data.status ?? batch.status) as BatchStatus;
    const activeWeeklySlots = batch.weeklySlots.filter((s) => s.isActive);

    if (batch.batchModelVersion >= 2) {
      this.assertValidV2StatusTransition(batch.status, nextStatus, activeWeeklySlots.length > 0, category);
    }

    // Validate V2 weekly slot teacher requirements & conflicts when publishing OR updating defaults of a published V2 batch
    const v2ConflictInputs =
      batch.batchModelVersion >= 2 && nextStatus === 'PUBLISHED'
        ? this.toConflictInputs(activeWeeklySlots, {
            id,
            instructorId: nextInstructorId,
            startDate,
            endDate,
            organization,
          })
        : [];
    const inheritingSlotIds =
      batch.batchModelVersion >= 2
        ? activeWeeklySlots.filter((s) => !s.instructorId).map((s) => s.id)
        : [];

    if (
      batch.batchModelVersion >= 2 &&
      nextStatus === 'PUBLISHED' &&
      (data.status === 'PUBLISHED' ||
        data.instructorId !== undefined ||
        data.startDate !== undefined ||
        data.endDate !== undefined)
    ) {
      await this.conflicts.validateV2WeeklySlots(v2ConflictInputs, {
        excludeSlotIdsFromSessionCheck: batch.status === 'PUBLISHED' ? inheritingSlotIds : [],
      });
    }

    const existingById = new Map(batch.pricingPackages.map((p) => [p.id, p]));
    const normalizedPackages = data.pricingPackages
      ? data.pricingPackages.map((pkg) => {
          const existingPkg = pkg.id ? existingById.get(pkg.id) : undefined;
          if (pkg.id && !existingPkg) {
            throw new NotFoundException(`Pricing package ${pkg.id} not found on this batch.`);
          }
          return {
            id: pkg.id,
            data: this.normalizeAndValidatePricingPackage(pkg, organization.currency, existingPkg),
          };
        })
      : null;

    const isChangingInstructor = Boolean(data.instructorId !== undefined && data.instructorId !== batch.instructorId);
    const nextDaysOfWeek = batch.batchModelVersion === 1 ? (data.daysOfWeek ?? batch.daysOfWeek) : batch.daysOfWeek;
    const nextStartTime = batch.batchModelVersion === 1 ? effectiveStartTime : null;
    const nextEndTime = batch.batchModelVersion === 1 ? effectiveEndTime : null;

    const shouldValidateTeacherSlot =
      batch.batchModelVersion === 1 &&
      nextStatus === 'ACTIVE' &&
      Boolean(nextInstructorId && nextStartTime && nextEndTime && nextDaysOfWeek.length > 0) &&
      (isChangingInstructor ||
        (data.status === 'ACTIVE' && batch.status !== 'ACTIVE') ||
        data.daysOfWeek !== undefined ||
        data.startTime !== undefined ||
        data.endTime !== undefined ||
        data.startDate !== undefined ||
        data.endDate !== undefined);

    const teacherSlot =
      nextInstructorId && nextStartTime && nextEndTime
        ? {
            id,
            instructorId: nextInstructorId,
            name: data.name ?? batch.name,
            daysOfWeek: nextDaysOfWeek,
            startTime: nextStartTime,
            endTime: nextEndTime,
            startDate,
            endDate,
            timezone: organization.timezone || 'Asia/Kolkata',
          }
        : null;

    if (shouldValidateTeacherSlot && teacherSlot) {
      await this.conflicts.validateRecurringTeacherSlot(teacherSlot);
    }

    if (batch.batchModelVersion === 1 && isChangingInstructor && data.instructorId) {
      const futureSessions = await prisma.classSessionInstance.findMany({
        where: { tenantId, batchId: id, status: SessionStatus.SCHEDULED, startTimestamp: { gt: new Date() } },
        select: { id: true, startTimestamp: true, endTimestamp: true },
      });
      for (const session of futureSessions) {
        await this.conflicts.validateInstructorAvailability(
          data.instructorId,
          session.startTimestamp,
          session.endTimestamp,
          session.id
        );
      }
    }

    const isArchiving = data.status === 'ARCHIVED';
    const isPublishingV2 =
      batch.batchModelVersion >= 2 && nextStatus === 'PUBLISHED' && batch.status !== 'PUBLISHED';
    const now = new Date();

    const updated = await serializableTransaction(async (tx) => {
      if (shouldValidateTeacherSlot && teacherSlot) {
        await this.conflicts.validateRecurringTeacherSlot(teacherSlot, now, tx);
      }
      if (
        batch.batchModelVersion >= 2 &&
        nextStatus === 'PUBLISHED' &&
        (isPublishingV2 ||
          data.instructorId !== undefined ||
          data.startDate !== undefined ||
          data.endDate !== undefined)
      ) {
        await this.conflicts.validateV2WeeklySlots(v2ConflictInputs, {
          now,
          db: tx,
          excludeSlotIdsFromSessionCheck: batch.status === 'PUBLISHED' ? inheritingSlotIds : [],
        });
      }

      const updatedBatch = await tx.classBatch.update({
        where: { id },
        data: {
          name: data.name !== undefined ? data.name.trim() : undefined,
          description: data.description !== undefined ? data.description : undefined,
          classTypeId: data.classTypeId !== undefined ? data.classTypeId : undefined,
          branchId: data.branchId ?? undefined,
          roomId: data.roomId !== undefined ? data.roomId : undefined,
          instructorId: data.instructorId !== undefined ? data.instructorId : undefined,
          defaultSequenceVersionId:
            data.defaultSequenceVersionId !== undefined ? data.defaultSequenceVersionId : undefined,
          category: data.category !== undefined || data.customCategoryLabel !== undefined ? category : undefined,
          customCategoryLabel:
            data.category !== undefined || data.customCategoryLabel !== undefined ? customCategoryLabel : undefined,
          status: data.status ? (data.status as BatchStatus) : undefined,
          deletedAt: isArchiving ? new Date() : undefined,
          deliveryMode: data.deliveryMode ? (data.deliveryMode as DeliveryMode) : undefined,
          dropInPrice: data.dropInPrice !== undefined ? data.dropInPrice : undefined,
          meetingUrl: data.meetingUrl !== undefined ? data.meetingUrl?.trim() || null : undefined,
          startDate: data.startDate ? new Date(data.startDate) : undefined,
          endDate: data.endDate !== undefined ? (data.endDate ? new Date(data.endDate) : null) : undefined,
          capacity: data.capacity !== undefined ? data.capacity : undefined,
          sessionDurationMins: data.sessionDurationMins ?? undefined,
          daysOfWeek: batch.batchModelVersion === 1 ? (data.daysOfWeek ?? undefined) : undefined,
          startTime: batch.batchModelVersion === 1 ? (data.startTime ?? undefined) : undefined,
          endTime: batch.batchModelVersion === 1 ? (data.endTime ?? undefined) : undefined,
        },
      });

      if (normalizedPackages) {
        const retainedIds = new Set(normalizedPackages.map((p) => p.id).filter(Boolean) as string[]);
        const omittedIds = batch.pricingPackages.filter((p) => !retainedIds.has(p.id) && p.isActive).map((p) => p.id);
        if (omittedIds.length > 0) {
          await tx.batchPricingPackage.updateMany({
            where: { id: { in: omittedIds }, tenantId, batchId: id },
            data: { isActive: false },
          });
        }
        for (const item of normalizedPackages) {
          if (item.id) {
            await tx.batchPricingPackage.update({
              where: { id: item.id },
              data: item.data,
            });
          } else {
            await tx.batchPricingPackage.create({
              data: {
                tenantId,
                batchId: id,
                ...item.data,
              },
            });
          }
        }
      }

      if (isArchiving) {
        await tx.classSessionInstance.updateMany({
          where: {
            batchId: id,
            status: 'SCHEDULED',
            startTimestamp: { gt: now },
          },
          data: {
            status: 'CANCELLED',
            cancellationReason: 'Batch archived by management',
          },
        });
      } else if (batch.batchModelVersion === 1 && isChangingInstructor && data.instructorId) {
        await tx.classSessionInstance.updateMany({
          where: {
            tenantId,
            batchId: id,
            status: SessionStatus.SCHEDULED,
            startTimestamp: { gt: now },
          },
          data: {
            instructorId: data.instructorId,
          },
        });
      } else if (batch.batchModelVersion >= 2 && updatedBatch.status === 'PUBLISHED') {
        await this.syncBatchDefaultsToFutureSessions(
          tx,
          tenantId,
          updatedBatch,
          activeWeeklySlots,
          {
            instructorChanged: isChangingInstructor ? (nextInstructorId ?? null) : undefined,
            sequenceChanged:
              data.defaultSequenceVersionId !== undefined ? (nextSequenceVersionId ?? null) : undefined,
            deliveryChanged: data.deliveryMode !== undefined ? updatedBatch.deliveryMode : undefined,
            meetingUrlChanged: data.meetingUrl !== undefined ? updatedBatch.meetingUrl : undefined,
            datesChanged: data.startDate !== undefined || data.endDate !== undefined,
          },
          now
        );
      }

      return updatedBatch;
    });

    if (userId !== 'SYSTEM') {
      await this.audit.log({
        tenantId,
        branchId: updated.branchId,
        userId,
        action: isArchiving ? 'BATCH_ARCHIVED' : isPublishingV2 ? 'BATCH_PUBLISHED' : 'BATCH_UPDATE',
        resourceType: 'ClassBatch',
        resourceId: id,
        details: data,
      });
    }

    if (updated.batchModelVersion === 1 && updated.status === 'ACTIVE' && (isChangingInstructor || data.status === 'ACTIVE')) {
      const horizonDate = new Date(Math.max(startDate.getTime(), Date.now()) + 30 * 24 * 60 * 60 * 1000);
      const targetUpToDate = endDate && endDate < horizonDate ? endDate : horizonDate;
      await this.generateBatchSessionsInternal(tenantId, id, targetUpToDate);
    } else if (updated.batchModelVersion >= 2 && updated.status === 'PUBLISHED') {
      const horizon = studioCalendarDate(now, organization.timezone || 'Asia/Kolkata');
      horizon.setUTCDate(horizon.getUTCDate() + 30);
      await this.generateV2BatchSessionsInternal(tenantId, id, horizon, now);
    }

    return this.getBatch(tenantId, id, branchScope);
  }

  private async syncBatchDefaultsToFutureSessions(
    tx: Prisma.TransactionClient,
    tenantId: string,
    batch: {
      id: string;
      startDate: Date;
      endDate: Date | null;
      deliveryMode: DeliveryMode;
      meetingUrl: string | null;
    },
    activeSlots: Array<{
      id: string;
      instructorId: string | null;
      inheritDefaultSequence: boolean;
    }>,
    changes: {
      instructorChanged?: string | null;
      sequenceChanged?: string | null;
      deliveryChanged?: DeliveryMode;
      meetingUrlChanged?: string | null;
      datesChanged?: boolean;
    },
    now: Date
  ) {
    if (changes.instructorChanged) {
      const inheritingTeacherSlotIds = activeSlots.filter((s) => !s.instructorId).map((s) => s.id);
      if (inheritingTeacherSlotIds.length > 0) {
        const untouchedSessions = await tx.classSessionInstance.findMany({
          where: {
            tenantId,
            batchId: batch.id,
            sourceWeeklySlotId: { in: inheritingTeacherSlotIds },
            status: SessionStatus.SCHEDULED,
            isManualOverride: false,
            startTimestamp: { gt: now },
          },
          select: { id: true, startTimestamp: true, endTimestamp: true },
        });
        for (const sess of untouchedSessions) {
          await this.conflicts.validateInstructorAvailability(
            changes.instructorChanged,
            sess.startTimestamp,
            sess.endTimestamp,
            sess.id,
            tx
          );
        }
        await tx.classSessionInstance.updateMany({
          where: { id: { in: untouchedSessions.map((s) => s.id) } },
          data: { instructorId: changes.instructorChanged },
        });
      }
    }

    if (changes.sequenceChanged !== undefined) {
      const inheritingSeqSlotIds = activeSlots.filter((s) => s.inheritDefaultSequence).map((s) => s.id);
      if (inheritingSeqSlotIds.length > 0) {
        await tx.classSessionInstance.updateMany({
          where: {
            tenantId,
            batchId: batch.id,
            sourceWeeklySlotId: { in: inheritingSeqSlotIds },
            status: SessionStatus.SCHEDULED,
            isManualOverride: false,
            startTimestamp: { gt: now },
          },
          data: { attachedSequenceVersionId: changes.sequenceChanged },
        });
      }
    }

    if (changes.deliveryChanged !== undefined || changes.meetingUrlChanged !== undefined) {
      await tx.classSessionInstance.updateMany({
        where: {
          tenantId,
          batchId: batch.id,
          sourceWeeklySlotId: { not: null },
          status: SessionStatus.SCHEDULED,
          isManualOverride: false,
          startTimestamp: { gt: now },
        },
        data: {
          ...(changes.deliveryChanged !== undefined ? { deliveryMode: changes.deliveryChanged } : {}),
          ...(changes.meetingUrlChanged !== undefined ? { meetingUrl: changes.meetingUrlChanged } : {}),
        },
      });
    }

    if (changes.datesChanged) {
      const startFloor = getUtcSessionDate(batch.startDate.toISOString());
      const endCeil = batch.endDate ? getUtcSessionDate(batch.endDate.toISOString()) : null;
      await tx.classSessionInstance.updateMany({
        where: {
          tenantId,
          batchId: batch.id,
          sourceWeeklySlotId: { not: null },
          status: SessionStatus.SCHEDULED,
          isManualOverride: false,
          startTimestamp: { gt: now },
          OR: [
            { sessionDate: { lt: startFloor } },
            ...(endCeil ? [{ sessionDate: { gt: endCeil } }] : []),
          ],
        },
        data: {
          status: SessionStatus.CANCELLED,
          cancellationReason: 'Batch date range updated',
        },
      });
    }
  }

  // ==========================================================================
  // Weekly Planner API (Prompt 2)
  // ==========================================================================

  async getWeeklySchedule(
    tenantId: string,
    batchId: string,
    branchScope?: BranchScopeContext
  ): Promise<BatchWeeklySlotDetails[]> {
    const batch = await prisma.classBatch.findUnique({
      where: { id: batchId },
      include: {
        instructor: { select: { fullName: true } },
        defaultSequenceVersion: { select: SEQUENCE_VERSION_SELECT },
        weeklySlots: {
          include: WEEKLY_SLOT_INCLUDE,
          orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
        },
      },
    });

    if (!batch || batch.tenantId !== tenantId || (batch.deletedAt && batch.status !== 'ARCHIVED')) {
      throw new NotFoundException('Batch not found');
    }
    assertBranchAllowed(batch.branchId, branchScope);

    return batch.weeklySlots.map((slot) => this.mapWeeklySlot(slot, batch));
  }

  async createWeeklySlot(
    tenantId: string,
    batchId: string,
    data: CreateBatchWeeklySlotRequest,
    userId: string,
    branchScope?: BranchScopeContext
  ): Promise<BatchWeeklySlotDetails> {
    const batch = await prisma.classBatch.findUnique({
      where: { id: batchId },
      include: {
        organization: { select: { timezone: true } },
        weeklySlots: { where: { isActive: true } },
      },
    });
    if (!batch || batch.tenantId !== tenantId || (batch.deletedAt && batch.status !== 'ARCHIVED')) {
      throw new NotFoundException('Batch not found');
    }
    if (batch.status === 'ARCHIVED') {
      throw new BadRequestException('Archived batches cannot modify weekly schedules.');
    }
    assertBranchAllowed(batch.branchId, branchScope);

    if (data.startTime >= data.endTime) {
      throw new BadRequestException('Start time must be strictly before end time.');
    }
    if (data.instructorId) {
      await this.validateInstructorMember(tenantId, data.instructorId);
    }

    const inheritSeq = data.inheritDefaultSequence ?? true;
    const slotSeqId = inheritSeq ? null : data.defaultSequenceVersionId ?? null;
    if (slotSeqId) {
      await this.validatePublishedV2Sequence(tenantId, slotSeqId);
    }

    const isActive = data.isActive ?? true;
    const now = new Date();
    const conflictInputs = isActive
      ? this.toConflictInputs(
          [
            ...batch.weeklySlots.map((s) => ({
              id: s.id,
              dayOfWeek: s.dayOfWeek,
              startTime: s.startTime,
              endTime: s.endTime,
              instructorId: s.instructorId,
              isActive: s.isActive,
            })),
            {
              dayOfWeek: data.dayOfWeek,
              startTime: data.startTime,
              endTime: data.endTime,
              instructorId: data.instructorId ?? null,
              isActive,
            },
          ],
          batch,
          { allowMissingInstructor: batch.status !== 'PUBLISHED' }
        )
      : [];

    if (conflictInputs.length > 0) {
      await this.conflicts.validateV2WeeklySlots(conflictInputs, { now });
    }

    const created = await serializableTransaction(async (tx) => {
      if (conflictInputs.length > 0) {
        await this.conflicts.validateV2WeeklySlots(conflictInputs, { now, db: tx });
      }
      return tx.batchWeeklySlot.create({
        data: {
          tenantId,
          batchId,
          dayOfWeek: data.dayOfWeek,
          startTime: data.startTime,
          endTime: data.endTime,
          instructorId: data.instructorId ?? null,
          inheritDefaultSequence: inheritSeq,
          defaultSequenceVersionId: slotSeqId,
          title: data.title?.trim() || null,
          description: data.description?.trim() || null,
          isActive,
          sortOrder: data.sortOrder ?? 0,
        },
        include: WEEKLY_SLOT_INCLUDE,
      });
    });

    await this.audit.log({
      tenantId,
      branchId: batch.branchId,
      userId,
      action: 'BATCH_WEEKLY_SLOT_CREATED',
      resourceType: 'BatchWeeklySlot',
      resourceId: created.id,
      details: {
        batchId,
        dayOfWeek: created.dayOfWeek,
        startTime: created.startTime,
        endTime: created.endTime,
      },
    });

    if (batch.batchModelVersion >= 2 && batch.status === 'PUBLISHED' && created.isActive) {
      const horizon = studioCalendarDate(now, batch.organization.timezone || 'Asia/Kolkata');
      horizon.setUTCDate(horizon.getUTCDate() + 30);
      await this.generateV2BatchSessionsInternal(tenantId, batchId, horizon, now);
    }

    const reloadedBatch = await prisma.classBatch.findUnique({
      where: { id: batchId },
      include: {
        instructor: { select: { fullName: true } },
        defaultSequenceVersion: { select: SEQUENCE_VERSION_SELECT },
      },
    });
    return this.mapWeeklySlot(created, reloadedBatch);
  }

  async updateWeeklySlot(
    tenantId: string,
    batchId: string,
    slotId: string,
    data: UpdateBatchWeeklySlotRequest,
    userId: string,
    branchScope?: BranchScopeContext
  ): Promise<BatchWeeklySlotDetails> {
    const batch = await prisma.classBatch.findUnique({
      where: { id: batchId },
      include: {
        organization: { select: { timezone: true } },
        instructor: { select: { fullName: true } },
        defaultSequenceVersion: { select: SEQUENCE_VERSION_SELECT },
        weeklySlots: true,
      },
    });
    if (!batch || batch.tenantId !== tenantId || (batch.deletedAt && batch.status !== 'ARCHIVED')) {
      throw new NotFoundException('Batch not found');
    }
    if (batch.status === 'ARCHIVED') {
      throw new BadRequestException('Archived batches cannot modify weekly schedules.');
    }
    assertBranchAllowed(batch.branchId, branchScope);

    const existing = batch.weeklySlots.find((s) => s.id === slotId);
    if (!existing) {
      throw new NotFoundException('Weekly slot not found on this batch.');
    }

    const nextDayOfWeek = data.dayOfWeek ?? existing.dayOfWeek;
    const nextStartTime = data.startTime ?? existing.startTime;
    const nextEndTime = data.endTime ?? existing.endTime;
    if (nextStartTime >= nextEndTime) {
      throw new BadRequestException('Start time must be strictly before end time.');
    }

    const nextInstructorId = data.instructorId === undefined ? existing.instructorId : data.instructorId;
    if (nextInstructorId && nextInstructorId !== existing.instructorId) {
      await this.validateInstructorMember(tenantId, nextInstructorId);
    }

    const nextInheritSeq = data.inheritDefaultSequence ?? existing.inheritDefaultSequence;
    const nextSeqId = nextInheritSeq
      ? null
      : data.defaultSequenceVersionId !== undefined
        ? data.defaultSequenceVersionId
        : existing.defaultSequenceVersionId;
    if (nextSeqId) {
      await this.validatePublishedV2Sequence(tenantId, nextSeqId);
    }

    const nextIsActive = data.isActive ?? existing.isActive;
    if (batch.status === 'PUBLISHED' && batch.category !== 'YTTC' && existing.isActive && !nextIsActive) {
      const remainingActive = batch.weeklySlots.filter((s) => s.isActive && s.id !== slotId);
      if (remainingActive.length === 0) {
        throw new BadRequestException(
          'A published batch must keep at least one active weekly slot. Pause or archive the batch instead.'
        );
      }
    }

    const now = new Date();
    const conflictInputs = nextIsActive
      ? this.toConflictInputs(
          [
            ...batch.weeklySlots
              .filter((s) => s.isActive && s.id !== slotId)
              .map((s) => ({
                id: s.id,
                dayOfWeek: s.dayOfWeek,
                startTime: s.startTime,
                endTime: s.endTime,
                instructorId: s.instructorId,
                isActive: s.isActive,
              })),
            {
              id: slotId,
              dayOfWeek: nextDayOfWeek,
              startTime: nextStartTime,
              endTime: nextEndTime,
              instructorId: nextInstructorId,
              isActive: true,
            },
          ],
          batch,
          { allowMissingInstructor: batch.status !== 'PUBLISHED' }
        )
      : [];

    if (conflictInputs.length > 0) {
      await this.conflicts.validateV2WeeklySlots(conflictInputs, {
        now,
        excludeSlotIdsFromSessionCheck: [slotId],
      });
    }

    const updated = await serializableTransaction(async (tx) => {
      if (conflictInputs.length > 0) {
        await this.conflicts.validateV2WeeklySlots(conflictInputs, {
          now,
          db: tx,
          excludeSlotIdsFromSessionCheck: [slotId],
        });
      }

      const savedSlot = await tx.batchWeeklySlot.update({
        where: { id: slotId },
        data: {
          dayOfWeek: nextDayOfWeek,
          startTime: nextStartTime,
          endTime: nextEndTime,
          instructorId: nextInstructorId,
          inheritDefaultSequence: nextInheritSeq,
          defaultSequenceVersionId: nextSeqId,
          title: data.title !== undefined ? data.title?.trim() || null : existing.title,
          description: data.description !== undefined ? data.description?.trim() || null : existing.description,
          isActive: nextIsActive,
          sortOrder: data.sortOrder ?? existing.sortOrder,
        },
        include: WEEKLY_SLOT_INCLUDE,
      });

      if (batch.status === 'PUBLISHED') {
        if (!nextIsActive) {
          await tx.classSessionInstance.updateMany({
            where: {
              tenantId,
              batchId,
              sourceWeeklySlotId: slotId,
              status: SessionStatus.SCHEDULED,
              isManualOverride: false,
              startTimestamp: { gt: now },
            },
            data: {
              status: SessionStatus.CANCELLED,
              cancellationReason: 'Weekly schedule slot deactivated',
            },
          });
        } else {
          await this.syncSlotToFutureSessions(
            tx,
            batch,
            savedSlot,
            batch.organization.timezone || 'Asia/Kolkata',
            now
          );
        }
      }

      return savedSlot;
    });

    await this.audit.log({
      tenantId,
      branchId: batch.branchId,
      userId,
      action: 'BATCH_WEEKLY_SLOT_UPDATED',
      resourceType: 'BatchWeeklySlot',
      resourceId: slotId,
      details: {
        batchId,
        previous: {
          dayOfWeek: existing.dayOfWeek,
          startTime: existing.startTime,
          endTime: existing.endTime,
          isActive: existing.isActive,
        },
        next: {
          dayOfWeek: updated.dayOfWeek,
          startTime: updated.startTime,
          endTime: updated.endTime,
          isActive: updated.isActive,
        },
      },
    });

    if (batch.batchModelVersion >= 2 && batch.status === 'PUBLISHED' && updated.isActive) {
      const horizon = studioCalendarDate(now, batch.organization.timezone || 'Asia/Kolkata');
      horizon.setUTCDate(horizon.getUTCDate() + 30);
      await this.generateV2BatchSessionsInternal(tenantId, batchId, horizon, now);
    }

    return this.mapWeeklySlot(updated, batch);
  }

  async removeWeeklySlot(
    tenantId: string,
    batchId: string,
    slotId: string,
    mode: 'DEACTIVATE' | 'DELETE',
    userId: string,
    branchScope?: BranchScopeContext
  ): Promise<void> {
    const batch = await prisma.classBatch.findUnique({
      where: { id: batchId },
      include: { weeklySlots: true },
    });
    if (!batch || batch.tenantId !== tenantId || (batch.deletedAt && batch.status !== 'ARCHIVED')) {
      throw new NotFoundException('Batch not found');
    }
    if (batch.status === 'ARCHIVED') {
      throw new BadRequestException('Archived batches cannot modify weekly schedules.');
    }
    assertBranchAllowed(batch.branchId, branchScope);

    const existing = batch.weeklySlots.find((s) => s.id === slotId);
    if (!existing) {
      throw new NotFoundException('Weekly slot not found on this batch.');
    }

    if (batch.status === 'PUBLISHED' && batch.category !== 'YTTC' && existing.isActive) {
      const remainingActive = batch.weeklySlots.filter((s) => s.isActive && s.id !== slotId);
      if (remainingActive.length === 0) {
        throw new BadRequestException(
          'A published batch must keep at least one active weekly slot. Pause or archive the batch first.'
        );
      }
    }

    const now = new Date();
    await serializableTransaction(async (tx) => {
      await tx.classSessionInstance.updateMany({
        where: {
          tenantId,
          batchId,
          sourceWeeklySlotId: slotId,
          status: SessionStatus.SCHEDULED,
          isManualOverride: false,
          startTimestamp: { gt: now },
        },
        data: {
          status: SessionStatus.CANCELLED,
          cancellationReason:
            mode === 'DELETE' ? 'Weekly schedule slot removed' : 'Weekly schedule slot deactivated',
        },
      });

      if (mode === 'DELETE') {
        await tx.batchWeeklySlot.delete({ where: { id: slotId } });
      } else {
        await tx.batchWeeklySlot.update({
          where: { id: slotId },
          data: { isActive: false },
        });
      }
    });

    await this.audit.log({
      tenantId,
      branchId: batch.branchId,
      userId,
      action: mode === 'DELETE' ? 'BATCH_WEEKLY_SLOT_REMOVED' : 'BATCH_WEEKLY_SLOT_DEACTIVATED',
      resourceType: 'BatchWeeklySlot',
      resourceId: slotId,
      details: { batchId, dayOfWeek: existing.dayOfWeek, startTime: existing.startTime, endTime: existing.endTime },
    });
  }

  async saveWeeklySchedule(
    tenantId: string,
    batchId: string,
    data: BulkSaveWeeklySlotsRequest,
    userId: string,
    branchScope?: BranchScopeContext
  ): Promise<BatchWeeklySlotDetails[]> {
    const batch = await prisma.classBatch.findUnique({
      where: { id: batchId },
      include: {
        organization: { select: { timezone: true } },
        instructor: { select: { fullName: true } },
        defaultSequenceVersion: { select: SEQUENCE_VERSION_SELECT },
        weeklySlots: true,
      },
    });
    if (!batch || batch.tenantId !== tenantId || (batch.deletedAt && batch.status !== 'ARCHIVED')) {
      throw new NotFoundException('Batch not found');
    }
    if (batch.status === 'ARCHIVED') {
      throw new BadRequestException('Archived batches cannot modify weekly schedules.');
    }
    assertBranchAllowed(batch.branchId, branchScope);

    const existingById = new Map(batch.weeklySlots.map((s) => [s.id, s]));
    for (const slot of data.slots) {
      if (slot.id && !existingById.has(slot.id)) {
        throw new NotFoundException(`Weekly slot ${slot.id} not found on this batch.`);
      }
      if (slot.startTime >= slot.endTime) {
        throw new BadRequestException('Start time must be strictly before end time for every weekly slot.');
      }
      if (slot.instructorId) {
        await this.validateInstructorMember(tenantId, slot.instructorId);
      }
      const inheritSeq = slot.inheritDefaultSequence ?? true;
      if (!inheritSeq && slot.defaultSequenceVersionId) {
        await this.validatePublishedV2Sequence(tenantId, slot.defaultSequenceVersionId);
      }
    }

    const activeIncoming = data.slots.filter((s) => s.isActive !== false);
    if (batch.status === 'PUBLISHED' && batch.category !== 'YTTC' && activeIncoming.length === 0) {
      throw new BadRequestException(
        'A published batch must keep at least one active weekly class slot. Pause or archive the batch first.'
      );
    }

    const now = new Date();
    const conflictInputs = this.toConflictInputs(
      data.slots.map((s) => ({
        id: s.id,
        dayOfWeek: s.dayOfWeek,
        startTime: s.startTime,
        endTime: s.endTime,
        instructorId: s.instructorId ?? null,
        isActive: s.isActive ?? true,
      })),
      batch,
      { allowMissingInstructor: batch.status !== 'PUBLISHED' }
    );
    const existingIdsInPayload = data.slots.map((s) => s.id).filter(Boolean) as string[];
    const omittedSlotIds = batch.weeklySlots
      .filter((s) => !existingIdsInPayload.includes(s.id))
      .map((s) => s.id);
    const excludeSlotIds = [...existingIdsInPayload, ...omittedSlotIds];

    if (conflictInputs.length > 0) {
      await this.conflicts.validateV2WeeklySlots(conflictInputs, {
        now,
        excludeSlotIdsFromSessionCheck: excludeSlotIds,
      });
    }

    await serializableTransaction(async (tx) => {
      if (conflictInputs.length > 0) {
        await this.conflicts.validateV2WeeklySlots(conflictInputs, {
          now,
          db: tx,
          excludeSlotIdsFromSessionCheck: excludeSlotIds,
        });
      }

      if (omittedSlotIds.length > 0) {
        await tx.classSessionInstance.updateMany({
          where: {
            tenantId,
            batchId,
            sourceWeeklySlotId: { in: omittedSlotIds },
            status: SessionStatus.SCHEDULED,
            isManualOverride: false,
            startTimestamp: { gt: now },
          },
          data: {
            status: SessionStatus.CANCELLED,
            cancellationReason: 'Weekly schedule slot removed',
          },
        });
        await tx.batchWeeklySlot.deleteMany({
          where: { id: { in: omittedSlotIds }, tenantId, batchId },
        });
      }

      const timezone = batch.organization.timezone || 'Asia/Kolkata';

      for (let i = 0; i < data.slots.length; i++) {
        const s = data.slots[i];
        const inheritSeq = s.inheritDefaultSequence ?? true;
        const seqId = inheritSeq ? null : s.defaultSequenceVersionId ?? null;
        const isActive = s.isActive ?? true;

        if (s.id) {
          const updatedSlot = await tx.batchWeeklySlot.update({
            where: { id: s.id },
            data: {
              dayOfWeek: s.dayOfWeek,
              startTime: s.startTime,
              endTime: s.endTime,
              instructorId: s.instructorId ?? null,
              inheritDefaultSequence: inheritSeq,
              defaultSequenceVersionId: seqId,
              title: s.title?.trim() || null,
              description: s.description?.trim() || null,
              isActive,
              sortOrder: s.sortOrder ?? i,
            },
          });

          if (batch.status === 'PUBLISHED') {
            if (!isActive) {
              await tx.classSessionInstance.updateMany({
                where: {
                  tenantId,
                  batchId,
                  sourceWeeklySlotId: updatedSlot.id,
                  status: SessionStatus.SCHEDULED,
                  isManualOverride: false,
                  startTimestamp: { gt: now },
                },
                data: {
                  status: SessionStatus.CANCELLED,
                  cancellationReason: 'Weekly schedule slot deactivated',
                },
              });
            } else {
              await this.syncSlotToFutureSessions(tx, batch, updatedSlot, timezone, now);
            }
          }
        } else {
          await tx.batchWeeklySlot.create({
            data: {
              tenantId,
              batchId,
              dayOfWeek: s.dayOfWeek,
              startTime: s.startTime,
              endTime: s.endTime,
              instructorId: s.instructorId ?? null,
              inheritDefaultSequence: inheritSeq,
              defaultSequenceVersionId: seqId,
              title: s.title?.trim() || null,
              description: s.description?.trim() || null,
              isActive,
              sortOrder: s.sortOrder ?? i,
            },
          });
        }
      }
    });

    await this.audit.log({
      tenantId,
      branchId: batch.branchId,
      userId,
      action: 'BATCH_WEEKLY_SCHEDULE_SAVED',
      resourceType: 'ClassBatch',
      resourceId: batchId,
      details: { totalSlots: data.slots.length, activeSlots: activeIncoming.length },
    });

    if (batch.batchModelVersion >= 2 && batch.status === 'PUBLISHED') {
      const horizon = studioCalendarDate(now, batch.organization.timezone || 'Asia/Kolkata');
      horizon.setUTCDate(horizon.getUTCDate() + 30);
      await this.generateV2BatchSessionsInternal(tenantId, batchId, horizon, now);
    }

    return this.getWeeklySchedule(tenantId, batchId, branchScope);
  }

  /**
   * Synchronizes edits to a weekly slot onto future untouched SCHEDULED sessions.
   * Preserves completed, cancelled, in-progress, past, and manually overridden sessions.
   */
  private async syncSlotToFutureSessions(
    tx: Prisma.TransactionClient,
    batch: {
      id: string;
      tenantId: string;
      instructorId: string | null;
      defaultSequenceVersionId: string | null;
      startDate: Date;
      endDate: Date | null;
    },
    slot: {
      id: string;
      dayOfWeek: number;
      startTime: string;
      endTime: string;
      instructorId: string | null;
      inheritDefaultSequence: boolean;
      defaultSequenceVersionId: string | null;
      title: string | null;
      description: string | null;
    },
    timezone: string,
    now: Date
  ) {
    const effectiveInstructorId = slot.instructorId ?? batch.instructorId;
    if (!effectiveInstructorId) {
      throw new BadRequestException(
        'Cannot sync published weekly slot without an effective teacher.'
      );
    }
    const effectiveSequenceId = slot.inheritDefaultSequence
      ? batch.defaultSequenceVersionId
      : slot.defaultSequenceVersionId;

    const untouchedSessions = await tx.classSessionInstance.findMany({
      where: {
        tenantId: batch.tenantId,
        batchId: batch.id,
        sourceWeeklySlotId: slot.id,
        status: SessionStatus.SCHEDULED,
        isManualOverride: false,
        startTimestamp: { gt: now },
      },
      orderBy: { startTimestamp: 'asc' },
    });

    const batchStartCal = getUtcSessionDate(batch.startDate.toISOString());
    const batchEndCal = batch.endDate ? getUtcSessionDate(batch.endDate.toISOString()) : null;

    for (const s of untouchedSessions) {
      const oldRecurrence = s.recurrenceDate ?? s.sessionDate;
      const oldDow = oldRecurrence.getUTCDay();
      const targetDate =
        oldDow === slot.dayOfWeek ? oldRecurrence : addUtcDays(oldRecurrence, slot.dayOfWeek - oldDow);

      const newStart = parseLocalTimeToUtc(
        targetDate.getUTCFullYear(),
        targetDate.getUTCMonth() + 1,
        targetDate.getUTCDate(),
        slot.startTime,
        timezone
      );
      const newEnd = parseLocalTimeToUtc(
        targetDate.getUTCFullYear(),
        targetDate.getUTCMonth() + 1,
        targetDate.getUTCDate(),
        slot.endTime,
        timezone
      );

      const outOfRange =
        targetDate < batchStartCal ||
        (batchEndCal !== null && targetDate > batchEndCal) ||
        newStart <= now ||
        newEnd <= newStart;

      if (outOfRange) {
        await tx.classSessionInstance.update({
          where: { id: s.id },
          data: {
            status: SessionStatus.CANCELLED,
            cancellationReason: 'Weekly schedule day or time updated outside valid window',
          },
        });
        continue;
      }

      if (targetDate.getTime() !== oldRecurrence.getTime()) {
        const collision = await tx.classSessionInstance.findFirst({
          where: {
            sourceWeeklySlotId: slot.id,
            recurrenceDate: targetDate,
            id: { not: s.id },
          },
          select: { id: true },
        });
        if (collision) {
          await tx.classSessionInstance.update({
            where: { id: s.id },
            data: {
              status: SessionStatus.CANCELLED,
              cancellationReason: 'Weekly schedule day updated; target date already handled',
            },
          });
          continue;
        }
      }

      await this.conflicts.validateInstructorAvailability(
        effectiveInstructorId,
        newStart,
        newEnd,
        s.id,
        tx
      );

      await tx.classSessionInstance.update({
        where: { id: s.id },
        data: {
          sessionDate: targetDate,
          recurrenceDate: targetDate,
          startTimestamp: newStart,
          endTimestamp: newEnd,
          instructorId: effectiveInstructorId,
          attachedSequenceVersionId: effectiveSequenceId ?? null,
          title: slot.title ?? null,
          description: slot.description ?? null,
        },
      });
    }
  }

  async addPricingPackage(
    tenantId: string,
    batchId: string,
    data: CreateBatchPricingPackageRequest,
    userId: string,
    branchScope?: BranchScopeContext
  ): Promise<BatchPricingPackageDetails> {
    const batch = await prisma.classBatch.findUnique({
      where: { id: batchId },
      include: { organization: { select: { currency: true } } },
    });
    if (!batch || batch.tenantId !== tenantId || (batch.deletedAt && batch.status !== 'ARCHIVED')) {
      throw new NotFoundException('Batch not found');
    }
    if (batch.status === 'ARCHIVED') {
      throw new BadRequestException('Cannot add pricing packages to an archived batch.');
    }
    assertBranchAllowed(batch.branchId, branchScope);

    const normalized = this.normalizeAndValidatePricingPackage(data, batch.organization.currency);
    const created = await prisma.batchPricingPackage.create({
      data: {
        tenantId,
        batchId,
        ...normalized,
      },
    });

    await this.audit.log({
      tenantId,
      branchId: batch.branchId,
      userId,
      action: 'BATCH_PRICING_CREATE',
      resourceType: 'BatchPricingPackage',
      resourceId: created.id,
      details: { batchId, intervalType: created.intervalType, durationDays: created.durationDays, price: Number(created.price) },
    });

    return this.mapPricingPackage(created);
  }

  async updatePricingPackage(
    tenantId: string,
    batchId: string,
    packageId: string,
    data: UpdateBatchPricingPackageRequest,
    userId: string,
    branchScope?: BranchScopeContext
  ): Promise<BatchPricingPackageDetails> {
    const batch = await prisma.classBatch.findUnique({
      where: { id: batchId },
      include: { organization: { select: { currency: true } } },
    });
    if (!batch || batch.tenantId !== tenantId || (batch.deletedAt && batch.status !== 'ARCHIVED')) {
      throw new NotFoundException('Batch not found');
    }
    if (batch.status === 'ARCHIVED') {
      throw new BadRequestException('Cannot update pricing packages on an archived batch.');
    }
    assertBranchAllowed(batch.branchId, branchScope);

    const existing = await prisma.batchPricingPackage.findFirst({
      where: { id: packageId, tenantId, batchId },
    });
    if (!existing) {
      throw new NotFoundException('Pricing package not found');
    }

    const normalized = this.normalizeAndValidatePricingPackage(data, batch.organization.currency, existing);
    const updated = await prisma.batchPricingPackage.update({
      where: { id: packageId },
      data: normalized,
    });

    await this.audit.log({
      tenantId,
      branchId: batch.branchId,
      userId,
      action: 'BATCH_PRICING_UPDATE',
      resourceType: 'BatchPricingPackage',
      resourceId: updated.id,
      details: { batchId, ...data },
    });

    return this.mapPricingPackage(updated);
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

    if (!batch || batch.tenantId !== tenantId || batch.deletedAt || batch.status === 'ARCHIVED') {
      throw new NotFoundException('Batch not found');
    }

    assertBranchAllowed(batch.branchId, branchScope);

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
      branchId: batch.branchId,
      userId,
      action: 'BATCH_ARCHIVED',
      resourceType: 'ClassBatch',
      resourceId: id,
    });
  }

  /**
   * V2 rolling session generator driven by active BatchWeeklySlot rows.
   * Respects studio timezone/DST, batch start/end dates, idempotency, cancelled/completed locks, and sequence snapshots.
   */
  async generateV2BatchSessionsInternal(
    tenantId: string,
    batchId: string,
    upToDate: Date,
    now = new Date()
  ): Promise<{ generatedCount: number }> {
    const batch = await prisma.classBatch.findUnique({
      where: { id: batchId },
      include: {
        organization: { select: { timezone: true, deletedAt: true } },
        branch: { select: { isActive: true, deletedAt: true } },
        weeklySlots: {
          where: { isActive: true },
          orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }, { sortOrder: 'asc' }],
        },
      },
    });

    if (!batch || batch.tenantId !== tenantId || batch.deletedAt) {
      throw new NotFoundException('Batch not found');
    }

    if (
      batch.batchModelVersion < 2 ||
      batch.status !== 'PUBLISHED' ||
      !batch.branch.isActive ||
      batch.branch.deletedAt ||
      batch.organization.deletedAt ||
      batch.weeklySlots.length === 0
    ) {
      return { generatedCount: 0 };
    }

    const timezone = batch.organization.timezone || 'Asia/Kolkata';
    const startCal = getUtcSessionDate(batch.startDate.toISOString());
    const todayCal = studioCalendarDate(now, timezone);
    const effectiveStart = startCal > todayCal ? startCal : todayCal;

    const upToCal = studioCalendarDate(upToDate, timezone);
    const endCal = batch.endDate ? getUtcSessionDate(batch.endDate.toISOString()) : upToCal;
    const effectiveEnd = endCal < upToCal ? endCal : upToCal;

    if (effectiveStart > effectiveEnd) {
      return { generatedCount: 0 };
    }

    // Verify any referenced sequenceVersion IDs are still published V2 & not archived
    const candidateSeqIds = Array.from(
      new Set(
        [
          batch.defaultSequenceVersionId,
          ...batch.weeklySlots.map((s) => (s.inheritDefaultSequence ? batch.defaultSequenceVersionId : s.defaultSequenceVersionId)),
        ].filter(Boolean) as string[]
      )
    );
    const validSeqSet = new Set<string>();
    if (candidateSeqIds.length > 0) {
      const validVersions = await (prisma as any).sequenceVersion.findMany({
        where: {
          id: { in: candidateSeqIds },
          tenantId,
          status: 'PUBLISHED',
          publishedAt: { not: null },
          builderVersion: 2,
          sequence: { tenantId, deletedAt: null, builderVersion: 2 },
        },
        select: { id: true },
      });
      for (const v of validVersions) validSeqSet.add(v.id);
    }

    let generatedCount = 0;
    const current = new Date(effectiveStart);

    while (current <= effectiveEnd) {
      const year = current.getUTCFullYear();
      const month = current.getUTCMonth() + 1;
      const day = current.getUTCDate();
      const weekday = current.getUTCDay();
      const sessionDate = getUtcSessionDate(year, month, day);

      const daySlots = batch.weeklySlots.filter((s) => s.dayOfWeek === weekday);
      for (const slot of daySlots) {
        const effectiveInstructorId = slot.instructorId ?? batch.instructorId;
        if (!effectiveInstructorId) continue;

        const rawSeqId = slot.inheritDefaultSequence
          ? batch.defaultSequenceVersionId
          : slot.defaultSequenceVersionId;
        const effectiveSequenceId = rawSeqId && validSeqSet.has(rawSeqId) ? rawSeqId : null;

        const startTimestamp = parseLocalTimeToUtc(year, month, day, slot.startTime, timezone);
        const endTimestamp = parseLocalTimeToUtc(year, month, day, slot.endTime, timezone);
        if (startTimestamp < now || endTimestamp <= startTimestamp) continue;

        try {
          const result = await serializableTransaction(async (tx) => {
            const existing = await tx.classSessionInstance.findFirst({
              where: { sourceWeeklySlotId: slot.id, recurrenceDate: sessionDate },
              select: { id: true },
            });
            if (existing) return { created: false };

            const activeBatch = await tx.classBatch.findFirst({
              where: {
                id: batchId,
                tenantId,
                status: 'PUBLISHED',
                deletedAt: null,
                branch: { isActive: true, deletedAt: null },
                organization: { deletedAt: null },
              },
              select: { id: true },
            });
            if (!activeBatch) return { created: false };

            const activeSlot = await tx.batchWeeklySlot.findFirst({
              where: { id: slot.id, batchId, isActive: true },
              select: { id: true },
            });
            if (!activeSlot) return { created: false };

            await this.conflicts.validateInstructorAvailability(
              effectiveInstructorId,
              startTimestamp,
              endTimestamp,
              undefined,
              tx
            );

            await tx.classSessionInstance.create({
              data: {
                tenantId,
                batchId,
                sourceWeeklySlotId: slot.id,
                classTypeId: batch.classTypeId ?? null,
                branchId: batch.branchId,
                roomId: batch.roomId ?? null,
                instructorId: effectiveInstructorId,
                title: slot.title ?? null,
                description: slot.description ?? null,
                sessionDate,
                recurrenceDate: sessionDate,
                startTimestamp,
                endTimestamp,
                capacity: batch.capacity ?? 20,
                status: 'SCHEDULED',
                deliveryMode: batch.deliveryMode,
                dropInPrice: batch.dropInPrice,
                attachedSequenceVersionId: effectiveSequenceId,
                meetingUrl: batch.meetingUrl,
                isManualOverride: false,
                overriddenFields: [],
                isMakeup: false,
              },
              select: { id: true },
            });
            return { created: true };
          });
          if (result.created) generatedCount++;
        } catch (error) {
          const duplicate =
            error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
          if (!(error instanceof ConflictException) && !duplicate) throw error;
        }
      }

      current.setUTCDate(current.getUTCDate() + 1);
    }

    return { generatedCount };
  }

  /**
   * Deterministic generation of session instances for V2 PUBLISHED batches or legacy V1 ACTIVE batches.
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

    if (batch.batchModelVersion >= 2) {
      return this.generateV2BatchSessionsInternal(tenantId, batchId, upToDate, now);
    }

    if (
      batch.status !== 'ACTIVE' ||
      !batch.instructorId ||
      !batch.startTime ||
      !batch.endTime ||
      !batch.capacity ||
      batch.daysOfWeek.length === 0
    ) {
      return { generatedCount: 0 };
    }

    const instructorId = batch.instructorId;
    const startTimeStr = batch.startTime;
    const endTimeStr = batch.endTime;
    const batchCapacity = batch.capacity;

    const timezone = batch.organization.timezone || 'Asia/Kolkata';
    const effectiveStart = new Date(
      Math.max(
        getUtcSessionDate(batch.startDate.toISOString()).getTime(),
        studioCalendarDate(now, timezone).getTime()
      )
    );
    const effectiveEnd = batch.endDate && batch.endDate < upToDate ? batch.endDate : upToDate;

    let generatedCount = 0;
    const current = new Date(effectiveStart);

    while (current <= effectiveEnd) {
      const year = current.getUTCFullYear();
      const month = current.getUTCMonth() + 1;
      const day = current.getUTCDate();
      const dayOfWeek = current.getUTCDay();

      if (batch.daysOfWeek.includes(dayOfWeek)) {
        const sessionDate = getUtcSessionDate(year, month, day);
        const startTimestamp = parseLocalTimeToUtc(year, month, day, startTimeStr, timezone);
        const endTimestamp = parseLocalTimeToUtc(year, month, day, endTimeStr, timezone);
        if (startTimestamp >= now && endTimestamp > startTimestamp) {
          try {
            const result = await serializableTransaction(async (tx) => {
              const existing = await tx.classSessionInstance.findFirst({
                where: {
                  tenantId,
                  batchId,
                  OR: [{ recurrenceDate: sessionDate }, { recurrenceDate: null, sessionDate }],
                },
                select: { id: true },
              });
              if (existing) return { id: existing.id, created: false };
              const currentBatch = await tx.classBatch.findFirst({
                where: {
                  id: batchId,
                  tenantId,
                  batchModelVersion: 1,
                  status: 'ACTIVE',
                  updatedAt: batch.updatedAt,
                  deletedAt: null,
                  branch: { isActive: true, deletedAt: null },
                  organization: { deletedAt: null },
                },
                select: { id: true },
              });
              if (!currentBatch) return null;
              await this.conflicts.validateInstructorAvailability(
                instructorId,
                startTimestamp,
                endTimestamp,
                undefined,
                tx
              );
              const created = await tx.classSessionInstance.create({
                data: {
                  tenantId,
                  batchId,
                  classTypeId: batch.classTypeId,
                  branchId: batch.branchId,
                  roomId: batch.roomId,
                  instructorId,
                  sessionDate,
                  recurrenceDate: sessionDate,
                  startTimestamp,
                  endTimestamp,
                  capacity: batchCapacity,
                  status: 'SCHEDULED',
                  deliveryMode: batch.deliveryMode,
                  dropInPrice: batch.dropInPrice,
                  meetingUrl: batch.meetingUrl,
                },
                select: { id: true },
              });
              return { id: created.id, created: true };
            });
            if (result?.created) generatedCount++;
          } catch (error) {
            const retryable =
              error instanceof Prisma.PrismaClientKnownRequestError &&
              ['P2002', 'P2034'].includes(error.code);
            if (!(error instanceof ConflictException) && !retryable) throw error;
          }
        }
      }

      current.setUTCDate(current.getUTCDate() + 1);
    }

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
      include: { weeklySlots: { where: { isActive: true }, select: { id: true } } },
    });
    if (!batch || batch.tenantId !== tenantId || batch.deletedAt) {
      throw new NotFoundException('Batch not found');
    }
    assertBranchAllowed(batch.branchId, branchScope);

    if (batch.batchModelVersion >= 2 && batch.status !== 'PUBLISHED') {
      throw new BadRequestException(
        'Only Published batches can generate sessions. Configure the Weekly Schedule and publish this batch first.'
      );
    }
    if (batch.batchModelVersion >= 2 && batch.weeklySlots.length === 0) {
      throw new BadRequestException('Cannot generate sessions without at least one active weekly slot.');
    }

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
