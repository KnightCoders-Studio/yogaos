import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { prisma, PlanType } from '@yogaos/database';
import {
  CreateMembershipPlanRequest,
  UpdateMembershipPlanRequest,
  MembershipPlanDetails,
  MembershipPlanListQuery,
  classAttendanceModes,
} from '@yogaos/contracts';
import { AuditService } from '../../common/services/audit.service.js';
import {
  mapPlanCourseMetadata,
  normalizeYogaTopics,
} from './course-enrollment.helper.js';
import {
  BranchScopeContext,
  applyBranchFilter,
  assertBranchAllowed,
} from '../../common/utils/branch-scope.util.js';

const PLAN_BATCH_INCLUDE = {
  homeBranch: { select: { name: true } },
  batch: {
    select: {
      name: true,
      deliveryMode: true,
      daysOfWeek: true,
      startTime: true,
      endTime: true,
      classType: { select: { name: true, category: true, level: true } },
      instructor: { select: { fullName: true } },
    },
  },
} as const;

@Injectable()
export class PlansService {
  constructor(private readonly audit: AuditService) {}

  async createPlan(
    tenantId: string,
    data: CreateMembershipPlanRequest,
    userId: string,
    branchScope?: BranchScopeContext
  ): Promise<MembershipPlanDetails> {
    if (data.planType !== 'COURSE_PACKAGE' && data.planType !== 'TIME_UNLIMITED') throw new BadRequestException('New plans must be time-based memberships or fixed-batch packages');
    assertBranchAllowed(data.homeBranchId ?? null, branchScope, false);
    if (data.homeBranchId) {
      const branch = await prisma.branch.findFirst({
        where: { id: data.homeBranchId, tenantId, deletedAt: null },
      });
      if (!branch) {
        throw new NotFoundException(`Branch with ID ${data.homeBranchId} not found`);
      }
    }

    let homeBranchId = data.homeBranchId ?? null;
    let attendanceMode = data.attendanceMode ?? null;
    if (data.batchId) {
      const batch = await prisma.classBatch.findFirst({
        where: { id: data.batchId, tenantId, deletedAt: null },
      });
      if (!batch) {
        throw new NotFoundException(`Class batch with ID ${data.batchId} not found`);
      }
      assertBranchAllowed(batch.branchId, branchScope);
      if (attendanceMode && !classAttendanceModes(batch.deliveryMode, attendanceMode).length) {
        throw new BadRequestException('Attendance mode must match the selected batch');
      }
      if (!attendanceMode && batch.deliveryMode !== 'HYBRID') attendanceMode = batch.deliveryMode;
      if (data.planType === 'TIME_UNLIMITED') {
        throw new BadRequestException('Studio-wide memberships cannot be linked to a fixed batch');
      }
      if (data.isMultiBranchValid === false) {
        if (homeBranchId && homeBranchId !== batch.branchId) {
          throw new BadRequestException('Membership branch must match the assigned batch');
        }
        homeBranchId = batch.branchId;
      }
    }

    if (data.planType === 'COURSE_PACKAGE' && !data.batchId) {
      throw new BadRequestException('Monthly course packages must select a class batch');
    }

    const creditCount =
      data.planType === 'TIME_UNLIMITED' || data.planType === 'COURSE_PACKAGE'
        ? null
        : data.planType === 'SINGLE_DROP_IN'
        ? data.creditCount || 1
        : data.creditCount;

    const autoEnrollClasses = Boolean(data.batchId && (data.autoEnrollClasses ?? data.planType === 'COURSE_PACKAGE'));

    const plan = await prisma.membershipPlan.create({
      data: {
        tenantId,
        name: data.name,
        description: data.description ?? null,
        planType: data.planType as PlanType,
        attendanceMode,
        price: data.price,
        taxRatePercent: data.taxRatePercent ?? 18.0,
        sacCode: data.sacCode ?? '9992',
        validityDays: data.validityDays,
        creditCount: creditCount ?? null,
        maxFreezesAllowed: data.maxFreezesAllowed ?? 0,
        maxFreezeDays: data.maxFreezeDays ?? 0,
        isMultiBranchValid: data.isMultiBranchValid ?? true,
        homeBranchId,
        batchId: data.batchId ?? null,
        autoEnrollClasses,
        yogaStyle: data.yogaStyle?.trim() || null,
        imageUrl: data.imageUrl?.trim() || null,
        includedYogaTopics: normalizeYogaTopics(data.includedYogaTopics),
        isActive: true,
      },
      include: PLAN_BATCH_INCLUDE,
    });

    await this.audit.log({
      tenantId,
      userId,
      action: 'MEMBERSHIP_PLAN_CREATED',
      resourceType: 'MembershipPlan',
      resourceId: plan.id,
      details: {
        name: plan.name,
        planType: plan.planType,
        price: Number(plan.price),
        validityDays: plan.validityDays,
      },
    });

    return this.mapToDto(plan);
  }

  async updatePlan(
    tenantId: string,
    id: string,
    data: UpdateMembershipPlanRequest,
    userId: string,
    branchScope?: BranchScopeContext
  ): Promise<MembershipPlanDetails> {
    const existing = await prisma.membershipPlan.findFirst({
      where: { id, tenantId, deletedAt: null },
    });

    if (!existing) {
      throw new NotFoundException(`Membership plan with ID ${id} not found`);
    }

    assertBranchAllowed(existing.homeBranchId, branchScope, false);
    if (data.homeBranchId !== undefined) {
      assertBranchAllowed(data.homeBranchId, branchScope, false);
    }

    if (data.homeBranchId) {
      const branch = await prisma.branch.findFirst({
        where: { id: data.homeBranchId, tenantId, deletedAt: null },
      });
      if (!branch) {
        throw new NotFoundException(`Branch with ID ${data.homeBranchId} not found`);
      }
    }

    const batchId = data.batchId === undefined ? existing.batchId : data.batchId;
    const multiBranch = data.isMultiBranchValid ?? existing.isMultiBranchValid;
    let homeBranchId = data.homeBranchId === undefined ? existing.homeBranchId : data.homeBranchId;
    let attendanceMode = data.attendanceMode === undefined ? existing.attendanceMode : data.attendanceMode;
    if (existing.planType === 'COURSE_PACKAGE' && !batchId) {
      throw new BadRequestException('Fixed-batch memberships must have an assigned batch');
    }
    if (existing.planType === 'TIME_UNLIMITED' && data.batchId) {
      throw new BadRequestException('Studio-wide memberships cannot be linked to a fixed batch');
    }
    if (batchId && (data.batchId !== undefined || existing.planType === 'COURSE_PACKAGE')) {
      const batch = await prisma.classBatch.findFirst({
        where: { id: batchId, tenantId, deletedAt: null },
      });
      if (!batch) {
        throw new NotFoundException(`Class batch with ID ${data.batchId} not found`);
      }
      assertBranchAllowed(batch.branchId, branchScope);
      if (attendanceMode && !classAttendanceModes(batch.deliveryMode, attendanceMode).length) {
        throw new BadRequestException('Attendance mode must match the selected batch');
      }
      if (!attendanceMode && batch.deliveryMode !== 'HYBRID') attendanceMode = batch.deliveryMode;
      if (!multiBranch) {
        if (homeBranchId && homeBranchId !== batch.branchId) {
          throw new BadRequestException('Membership branch must match the assigned batch');
        }
        homeBranchId = batch.branchId;
      }
    }

    const updated = await prisma.membershipPlan.update({
      where: { id },
      data: {
        name: data.name !== undefined ? data.name : undefined,
        description: data.description !== undefined ? data.description : undefined,
        price: data.price !== undefined ? data.price : undefined,
        taxRatePercent: data.taxRatePercent !== undefined ? data.taxRatePercent : undefined,
        sacCode: data.sacCode !== undefined ? data.sacCode : undefined,
        validityDays: data.validityDays !== undefined ? data.validityDays : undefined,
        creditCount:
          existing.planType === 'COURSE_PACKAGE' || existing.planType === 'TIME_UNLIMITED'
            ? null
            : data.creditCount !== undefined
            ? data.creditCount
            : undefined,
        maxFreezesAllowed: data.maxFreezesAllowed !== undefined ? data.maxFreezesAllowed : undefined,
        maxFreezeDays: data.maxFreezeDays !== undefined ? data.maxFreezeDays : undefined,
        isMultiBranchValid: data.isMultiBranchValid !== undefined ? data.isMultiBranchValid : undefined,
        homeBranchId,
        attendanceMode,
        batchId: data.batchId !== undefined ? data.batchId : undefined,
        autoEnrollClasses: batchId ? data.autoEnrollClasses : false,
        yogaStyle: data.yogaStyle !== undefined ? (data.yogaStyle?.trim() || null) : undefined,
        imageUrl: data.imageUrl !== undefined ? (data.imageUrl?.trim() || null) : undefined,
        includedYogaTopics:
          data.includedYogaTopics !== undefined
            ? normalizeYogaTopics(data.includedYogaTopics)
            : undefined,
        isActive: data.isActive !== undefined ? data.isActive : undefined,
      },
      include: PLAN_BATCH_INCLUDE,
    });

    await this.audit.log({
      tenantId,
      userId,
      action: 'MEMBERSHIP_PLAN_UPDATED',
      resourceType: 'MembershipPlan',
      resourceId: updated.id,
      details: { updatedFields: Object.keys(data) },
    });

    return this.mapToDto(updated);
  }

  async archivePlan(
    tenantId: string,
    id: string,
    userId: string,
    branchScope?: BranchScopeContext
  ): Promise<{ success: boolean; message: string }> {
    const existing = await prisma.membershipPlan.findFirst({
      where: { id, tenantId, deletedAt: null },
    });

    if (!existing) {
      throw new NotFoundException(`Membership plan with ID ${id} not found`);
    }

    assertBranchAllowed(existing.homeBranchId, branchScope, false);

    await prisma.membershipPlan.update({
      where: { id },
      data: {
        isActive: false,
        deletedAt: new Date(),
      },
    });

    await this.audit.log({
      tenantId,
      userId,
      action: 'MEMBERSHIP_PLAN_ARCHIVED',
      resourceType: 'MembershipPlan',
      resourceId: id,
      details: { name: existing.name },
    });

    return {
      success: true,
      message: `Membership plan ${existing.name} has been archived`,
    };
  }

  async getPlans(
    tenantId: string,
    query: MembershipPlanListQuery = {},
    branchScope?: BranchScopeContext
  ): Promise<MembershipPlanDetails[]> {
    const where: any = {
      tenantId,
      deletedAt: null,
      ...applyBranchFilter('homeBranchId', undefined, branchScope, true),
    };

    if (query.planType) {
      where.planType = query.planType;
    }

    if (query.isActive !== undefined) {
      where.isActive = query.isActive;
    }

    if (query.search) {
      where.name = { contains: query.search, mode: 'insensitive' };
    }

    const page = query.page || 1;
    const limit = query.limit || 50;

    const plans = await prisma.membershipPlan.findMany({
      where,
      include: PLAN_BATCH_INCLUDE,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return plans.map((p) => this.mapToDto(p));
  }

  async getPlan(
    tenantId: string,
    id: string,
    branchScope?: BranchScopeContext
  ): Promise<MembershipPlanDetails> {
    const plan = await prisma.membershipPlan.findFirst({
      where: { id, tenantId, deletedAt: null },
      include: PLAN_BATCH_INCLUDE,
    });

    if (!plan) {
      throw new NotFoundException(`Membership plan with ID ${id} not found`);
    }

    if (plan.homeBranchId !== null) {
      assertBranchAllowed(plan.homeBranchId, branchScope);
    }

    return this.mapToDto(plan);
  }

  private mapToDto(plan: any): MembershipPlanDetails {
    return {
      id: plan.id,
      tenantId: plan.tenantId,
      name: plan.name,
      description: plan.description,
      planType: plan.planType,
      price: Number(plan.price),
      taxRatePercent: Number(plan.taxRatePercent),
      sacCode: plan.sacCode,
      validityDays: plan.validityDays,
      creditCount: plan.creditCount,
      maxFreezesAllowed: plan.maxFreezesAllowed,
      maxFreezeDays: plan.maxFreezeDays,
      isMultiBranchValid: plan.isMultiBranchValid,
      homeBranchId: plan.homeBranchId,
      homeBranchName: plan.homeBranch?.name || null,
      ...mapPlanCourseMetadata(plan),
      isActive: plan.isActive,
      createdAt: plan.createdAt.toISOString(),
      updatedAt: plan.updatedAt.toISOString(),
    };
  }
}
