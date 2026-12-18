import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  BatchEnrollmentStatus,
  Prisma,
  prisma,
} from '@yogaos/database';
import type {
  BatchEnrollmentDetails,
  BatchEnrollmentListQuery,
  CreateBatchEnrollmentRequest,
  TransitionBatchEnrollmentRequest,
  UpdateBatchEnrollmentRequest,
} from '@yogaos/contracts';
import { AuditService } from '../../common/services/audit.service.js';
import {
  BranchScopeContext,
  applyBranchFilter,
  assertBranchAllowed,
} from '../../common/utils/branch-scope.util.js';
import { serializableTransaction } from '../../common/utils/serializable-transaction.js';

const ENROLLMENT_INCLUDE = {
  branch: { select: { name: true } },
  batch: { select: { name: true } },
  student: {
    select: {
      fullName: true,
      mobilePhone: true,
      email: true,
      hasHealthAlert: true,
    },
  },
  pricingPackage: {
    select: {
      id: true,
      name: true,
      intervalType: true,
      durationDays: true,
      effectivePrice: true,
      currency: true,
    },
  },
} as const;

const VALID_TRANSITIONS: Record<BatchEnrollmentStatus, BatchEnrollmentStatus[]> = {
  ACTIVE: ['PAUSED', 'COMPLETED', 'CANCELLED'],
  PAUSED: ['ACTIVE', 'COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

@Injectable()
export class BatchEnrollmentsService {
  constructor(private readonly audit: AuditService) {}

  private mapEnrollment(row: any): BatchEnrollmentDetails {
    return {
      id: row.id,
      tenantId: row.tenantId,
      branchId: row.branchId,
      branchName: row.branch?.name ?? '',
      batchId: row.batchId,
      batchName: row.batch?.name ?? '',
      studentId: row.studentId,
      studentName: row.student?.fullName ?? '',
      studentPhone: row.student?.mobilePhone ?? '',
      studentEmail: row.student?.email ?? null,
      hasHealthAlert: Boolean(row.student?.hasHealthAlert),
      pricingPackageId: row.pricingPackageId ?? null,
      pricingPackage: row.pricingPackage
        ? {
            id: row.pricingPackage.id,
            label: row.pricingPackage.name,
            intervalType: row.pricingPackage.intervalType,
            durationDays: row.pricingPackage.durationDays,
            effectivePrice: Number(row.pricingPackage.effectivePrice),
            currency: row.pricingPackage.currency,
          }
        : null,
      status: row.status,
      enrolledAt: row.enrolledAt.toISOString(),
      startDate: row.startDate ? row.startDate.toISOString() : null,
      endDate: row.endDate ? row.endDate.toISOString() : null,
      pausedAt: row.pausedAt ? row.pausedAt.toISOString() : null,
      completedAt: row.completedAt ? row.completedAt.toISOString() : null,
      cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
      cancellationReason: row.cancellationReason ?? null,
      notes: row.notes ?? null,
      createdByUserId: row.createdByUserId ?? null,
      legacySourceType: row.legacySourceType ?? null,
      legacySourceId: row.legacySourceId ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async listBatchEnrollments(
    tenantId: string,
    batchId: string,
    query: BatchEnrollmentListQuery = { page: 1, limit: 50 },
    branchScope?: BranchScopeContext
  ): Promise<{ enrollments: BatchEnrollmentDetails[]; total: number; page: number; limit: number }> {
    const batch = await prisma.classBatch.findFirst({
      where: { id: batchId, tenantId },
      select: { id: true, branchId: true },
    });
    if (!batch) {
      throw new NotFoundException('Batch not found');
    }
    assertBranchAllowed(batch.branchId, branchScope);

    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 50));
    const skip = (page - 1) * limit;

    const where: any = {
      tenantId,
      batchId,
      ...(query.status ? { status: query.status as BatchEnrollmentStatus } : {}),
      ...(query.search?.trim()
        ? {
            student: {
              OR: [
                { fullName: { contains: query.search.trim(), mode: 'insensitive' } },
                { mobilePhone: { contains: query.search.trim(), mode: 'insensitive' } },
                { email: { contains: query.search.trim(), mode: 'insensitive' } },
              ],
            },
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      prisma.batchEnrollment.findMany({
        where,
        include: ENROLLMENT_INCLUDE,
        orderBy: [{ status: 'asc' }, { enrolledAt: 'desc' }],
        skip,
        take: limit,
      }),
      prisma.batchEnrollment.count({ where }),
    ]);

    return {
      enrollments: rows.map((r) => this.mapEnrollment(r)),
      total,
      page,
      limit,
    };
  }

  async enrollStudent(
    tenantId: string,
    batchId: string,
    data: CreateBatchEnrollmentRequest,
    userId: string,
    branchScope?: BranchScopeContext
  ): Promise<BatchEnrollmentDetails> {
    const batch = await prisma.classBatch.findFirst({
      where: { id: batchId, tenantId },
      select: { id: true, branchId: true, status: true, deletedAt: true },
    });
    if (!batch || (batch.deletedAt && batch.status !== 'ARCHIVED')) {
      throw new NotFoundException('Batch not found');
    }
    if (batch.status === 'ARCHIVED') {
      throw new BadRequestException('Cannot enroll students into an archived batch.');
    }
    assertBranchAllowed(batch.branchId, branchScope);

    const student = await prisma.student.findFirst({
      where: { id: data.studentId, tenantId, deletedAt: null },
      select: { id: true, fullName: true },
    });
    if (!student) {
      throw new NotFoundException('Student not found in this organization.');
    }

    if (data.pricingPackageId) {
      const pkg = await prisma.batchPricingPackage.findFirst({
        where: { id: data.pricingPackageId, tenantId, batchId, isActive: true },
        select: { id: true },
      });
      if (!pkg) {
        throw new BadRequestException('Selected pricing package is not active on this batch.');
      }
    }

    const startDate = data.startDate ? new Date(data.startDate) : null;
    const endDate = data.endDate ? new Date(data.endDate) : null;
    if (startDate && endDate && startDate > endDate) {
      throw new BadRequestException('Enrollment start date cannot be after end date.');
    }

    let created: any;
    try {
      created = await serializableTransaction(async (tx) => {
        const existingActive = await tx.batchEnrollment.findFirst({
          where: {
            tenantId,
            batchId,
            studentId: data.studentId,
            status: BatchEnrollmentStatus.ACTIVE,
          },
          select: { id: true },
        });
        if (existingActive) {
          throw new ConflictException(
            'Student already has an active enrollment in this batch.'
          );
        }

        return tx.batchEnrollment.create({
          data: {
            tenantId,
            branchId: batch.branchId,
            batchId,
            studentId: data.studentId,
            pricingPackageId: data.pricingPackageId ?? null,
            status: BatchEnrollmentStatus.ACTIVE,
            enrolledAt: data.enrolledAt ? new Date(data.enrolledAt) : new Date(),
            startDate,
            endDate,
            notes: data.notes?.trim() || null,
            createdByUserId: userId,
          },
          include: ENROLLMENT_INCLUDE,
        });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Student already has an active enrollment in this batch.');
      }
      throw error;
    }

    await this.audit.log({
      tenantId,
      branchId: batch.branchId,
      userId,
      action: 'BATCH_ENROLLMENT_CREATED',
      resourceType: 'BatchEnrollment',
      resourceId: created.id,
      details: {
        batchId,
        studentId: data.studentId,
        pricingPackageId: data.pricingPackageId ?? null,
      },
    });

    return this.mapEnrollment(created);
  }

  async getEnrollment(
    tenantId: string,
    enrollmentId: string,
    branchScope?: BranchScopeContext
  ): Promise<BatchEnrollmentDetails> {
    const row = await prisma.batchEnrollment.findFirst({
      where: { id: enrollmentId, tenantId },
      include: ENROLLMENT_INCLUDE,
    });
    if (!row) {
      throw new NotFoundException('Batch enrollment not found');
    }
    assertBranchAllowed(row.branchId, branchScope);
    return this.mapEnrollment(row);
  }

  async updateEnrollment(
    tenantId: string,
    enrollmentId: string,
    data: UpdateBatchEnrollmentRequest,
    userId: string,
    branchScope?: BranchScopeContext
  ): Promise<BatchEnrollmentDetails> {
    const existing = await prisma.batchEnrollment.findFirst({
      where: { id: enrollmentId, tenantId },
    });
    if (!existing) {
      throw new NotFoundException('Batch enrollment not found');
    }
    assertBranchAllowed(existing.branchId, branchScope);

    if (existing.status === 'COMPLETED' || existing.status === 'CANCELLED') {
      throw new BadRequestException('Completed or cancelled enrollments cannot be edited.');
    }

    if (data.pricingPackageId) {
      const pkg = await prisma.batchPricingPackage.findFirst({
        where: {
          id: data.pricingPackageId,
          tenantId,
          batchId: existing.batchId,
        },
        select: { id: true },
      });
      if (!pkg) {
        throw new BadRequestException('Selected pricing package does not belong to this batch.');
      }
    }

    const startDate =
      data.startDate === undefined
        ? existing.startDate
        : data.startDate
        ? new Date(data.startDate)
        : null;
    const endDate =
      data.endDate === undefined
        ? existing.endDate
        : data.endDate
        ? new Date(data.endDate)
        : null;

    if (startDate && endDate && startDate > endDate) {
      throw new BadRequestException('Enrollment start date cannot be after end date.');
    }

    const updated = await prisma.batchEnrollment.update({
      where: { id: enrollmentId },
      data: {
        pricingPackageId:
          data.pricingPackageId === undefined ? undefined : data.pricingPackageId,
        startDate,
        endDate,
        notes: data.notes === undefined ? undefined : data.notes?.trim() || null,
      },
      include: ENROLLMENT_INCLUDE,
    });

    await this.audit.log({
      tenantId,
      branchId: existing.branchId,
      userId,
      action: 'BATCH_ENROLLMENT_UPDATED',
      resourceType: 'BatchEnrollment',
      resourceId: enrollmentId,
      details: data,
    });

    return this.mapEnrollment(updated);
  }

  async transitionEnrollment(
    tenantId: string,
    enrollmentId: string,
    data: TransitionBatchEnrollmentRequest,
    userId: string,
    branchScope?: BranchScopeContext
  ): Promise<BatchEnrollmentDetails> {
    const existing = await prisma.batchEnrollment.findFirst({
      where: { id: enrollmentId, tenantId },
    });
    if (!existing) {
      throw new NotFoundException('Batch enrollment not found');
    }
    assertBranchAllowed(existing.branchId, branchScope);

    const nextStatus = data.status as BatchEnrollmentStatus;
    if (existing.status === nextStatus) {
      return this.getEnrollment(tenantId, enrollmentId, branchScope);
    }

    const allowed = VALID_TRANSITIONS[existing.status] ?? [];
    if (!allowed.includes(nextStatus)) {
      throw new BadRequestException(
        `Cannot transition enrollment from ${existing.status} to ${nextStatus}.`
      );
    }

    const now = new Date();
    let updated: any;
    try {
      updated = await serializableTransaction(async (tx) => {
        if (nextStatus === 'ACTIVE') {
          const duplicate = await tx.batchEnrollment.findFirst({
            where: {
              tenantId,
              batchId: existing.batchId,
              studentId: existing.studentId,
              status: BatchEnrollmentStatus.ACTIVE,
              id: { not: enrollmentId },
            },
            select: { id: true },
          });
          if (duplicate) {
            throw new ConflictException(
              'Student already has another active enrollment in this batch.'
            );
          }
        }

        return tx.batchEnrollment.update({
          where: { id: enrollmentId },
          data: {
            status: nextStatus,
            pausedAt: nextStatus === 'PAUSED' ? now : existing.pausedAt,
            completedAt: nextStatus === 'COMPLETED' ? now : existing.completedAt,
            cancelledAt: nextStatus === 'CANCELLED' ? now : existing.cancelledAt,
            cancellationReason:
              nextStatus === 'CANCELLED'
                ? data.reason?.trim() || existing.cancellationReason || null
                : existing.cancellationReason,
          },
          include: ENROLLMENT_INCLUDE,
        });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Student already has another active enrollment in this batch.');
      }
      throw error;
    }

    await this.audit.log({
      tenantId,
      branchId: existing.branchId,
      userId,
      action: 'BATCH_ENROLLMENT_STATUS_UPDATED',
      resourceType: 'BatchEnrollment',
      resourceId: enrollmentId,
      details: {
        fromStatus: existing.status,
        toStatus: nextStatus,
        reason: data.reason?.trim() || null,
      },
    });

    return this.mapEnrollment(updated);
  }

  async getStudentEnrollments(
    tenantId: string,
    studentId: string,
    branchScope?: BranchScopeContext
  ): Promise<BatchEnrollmentDetails[]> {
    const student = await prisma.student.findFirst({
      where: { id: studentId, tenantId, deletedAt: null },
      select: { id: true },
    });
    if (!student) {
      throw new NotFoundException('Student not found');
    }

    const rows = await prisma.batchEnrollment.findMany({
      where: {
        tenantId,
        studentId,
        ...applyBranchFilter('branchId', undefined, branchScope),
      },
      include: ENROLLMENT_INCLUDE,
      orderBy: [{ status: 'asc' }, { enrolledAt: 'desc' }],
    });

    return rows.map((r) => this.mapEnrollment(r));
  }
}
