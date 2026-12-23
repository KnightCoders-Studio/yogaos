import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import {
  prisma,
  InstructorPayModel,
  PayrollStatus,
  PaymentMode,
  InvoiceStatus,
} from '@yogaos/database';
import type {
  UpdateInstructorCompensationRequest,
  CreateTeacherPayoutRequest,
  MarkTeacherPayoutPaidRequest,
  CreateStudentFeeChallanRequest,
  CollectStudentFeeRequest,
  PayrollOverviewResponse,
  InstructorCompensationRow,
  TeacherPayoutDetails,
  StudentFeeLedgerRow,
  MyInstructorPayrollResponse,
} from '@yogaos/contracts';
import { AuditService } from '../../common/services/audit.service.js';
import { loadTeacherClasses, studioTimezone, teacherPay } from '../teacher-attendance/teacher-classes.js';
import { InvoicesService } from '../billing/invoices.service.js';
import { PaymentsService } from '../billing/payments.service.js';
import {
  BranchScopeContext,
  applyBranchFilter,
  assertAllBranchesAccess,
  resolveEffectiveBranchScope,
} from '../../common/utils/branch-scope.util.js';

function getMonthRange(startStr?: string, endStr?: string): { start: Date; end: Date } {
  if (startStr && endStr) {
    const start = new Date(startStr);
    const end = new Date(endStr);
    if (!isNaN(start.getTime()) && !isNaN(end.getTime()) && start < end) {
      return { start, end };
    }
  }
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59, 999));
  return { start, end };
}

@Injectable()
export class PayrollService {
  constructor(
    private readonly audit: AuditService,
    private readonly invoicesService: InvoicesService,
    private readonly paymentsService: PaymentsService
  ) {}

  private mapPayout(p: any): TeacherPayoutDetails {
    return {
      id: p.id,
      tenantId: p.tenantId,
      instructorId: p.instructorId,
      instructorName: p.instructor?.fullName || 'Instructor',
      instructorEmail: p.instructor?.email || '',
      payModelSnapshot: p.payModelSnapshot,
      rateSnapshot: Number(p.rateSnapshot),
      periodStart: p.periodStart.toISOString(),
      periodEnd: p.periodEnd.toISOString(),
      sessionsCount: p.sessionsCount,
      totalHours: Number(p.totalHours),
      baseAmount: Number(p.baseAmount),
      bonusAmount: Number(p.bonusAmount),
      deductionAmount: Number(p.deductionAmount),
      netAmount: Number(p.netAmount),
      status: p.status,
      paymentMode: p.paymentMode ?? null,
      payoutReference: p.payoutReference ?? null,
      paidAt: p.paidAt ? p.paidAt.toISOString() : null,
      notes: p.notes ?? null,
      createdAt: p.createdAt.toISOString(),
    };
  }

  async getOverview(
    tenantId: string,
    periodStartStr?: string,
    periodEndStr?: string,
    branchScope?: BranchScopeContext,
    branchId?: string
  ): Promise<PayrollOverviewResponse> {
    const { start, end } = getMonthRange(periodStartStr, periodEndStr);
    const scope = resolveEffectiveBranchScope(branchScope);
    const sessionBranchFilter = applyBranchFilter('branchId', branchId, scope);
    const homeBranchFilter = applyBranchFilter('homeBranchId', branchId, scope);

    const memberWhere: any = {
      tenantId,
      status: 'ACTIVE',
      role: { in: ['INSTRUCTOR', 'MANAGER', 'OWNER'] },
    };
    if (!scope.allBranches || branchId) {
      const targetIds = branchId ? [branchId] : scope.allowedBranchIds;
      memberWhere.OR = [
        { allBranches: true },
        { branchAccesses: { some: { branchId: { in: targetIds } } } },
      ];
    }

    const [members, profiles, classes, payouts, students, invoices, payments] =
      await Promise.all([
        prisma.organizationMember.findMany({
          where: memberWhere,
          include: {
            user: { select: { id: true, fullName: true, email: true } },
          },
          orderBy: { user: { fullName: 'asc' } },
        }),
        prisma.instructorProfile.findMany({
          where: { tenantId },
        }),
        loadTeacherClasses(tenantId, start, end, sessionBranchFilter),
        prisma.teacherPayout.findMany({
          where: { tenantId },
          include: {
            instructor: { select: { fullName: true, email: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 100,
        }),
        prisma.student.findMany({
          where: { tenantId, deletedAt: null, ...homeBranchFilter },
          include: {
            homeBranch: { select: { name: true } },
          },
          orderBy: { fullName: 'asc' },
          take: 250,
        }),
        prisma.taxInvoice.findMany({
          where: { tenantId, status: { not: InvoiceStatus.VOID }, ...sessionBranchFilter },
          orderBy: { issueDate: 'desc' },
        }),
        prisma.paymentTransaction.findMany({
          where: { tenantId, status: 'COMPLETED', ...sessionBranchFilter },
          orderBy: { paidAt: 'desc' },
        }),
      ]);

    const scopedMemberIds = new Set(members.map((m) => m.userId));
    const scopedPayouts =
      !scope.allBranches || branchId
        ? payouts.filter((p) => scopedMemberIds.has(p.instructorId))
        : payouts;

    const timezone = await studioTimezone(tenantId);
    const profileByUser = new Map(profiles.map((p) => [p.userId, p]));

    const teachers: InstructorCompensationRow[] = members.map((m) => {
      const prof = profileByUser.get(m.userId);
      const teacherClasses = classes.filter((c) => c.teacherId === m.userId);
      const pay = teacherPay(teacherClasses, prof, start, end, timezone);
      const { payModel, baseAmount } = pay;

      const teacherPayoutsInPeriod = scopedPayouts.filter(
        (p) =>
          p.instructorId === m.userId &&
          p.status !== PayrollStatus.CANCELLED &&
          p.periodStart <= end &&
          p.periodEnd >= start
      );
      const paidThisPeriodAmount = teacherPayoutsInPeriod
        .filter((p) => p.status === PayrollStatus.PAID)
        .reduce((sum, p) => sum + Number(p.netAmount), 0);

      const pendingCreatedAmount = teacherPayoutsInPeriod
        .filter((p) => p.status === PayrollStatus.DRAFT || p.status === PayrollStatus.APPROVED)
        .reduce((sum, p) => sum + Number(p.netAmount), 0);

      return {
        instructorId: m.userId,
        fullName: m.user.fullName,
        email: m.user.email,
        role: m.role,
        payModel,
        hourlyRate: prof?.hourlyRate !== null && prof?.hourlyRate !== undefined ? Number(prof.hourlyRate) : null,
        perSessionRate:
          prof?.perSessionRate !== null && prof?.perSessionRate !== undefined
            ? Number(prof.perSessionRate)
            : null,
        monthlySalary:
          prof?.monthlySalary !== null && prof?.monthlySalary !== undefined
            ? Number(prof.monthlySalary)
            : null,
        bankAccountHint: prof?.bankAccountHint ?? null,
        periodSessionsCount: teacherClasses.length,
        periodCompletedSessions: teacherClasses.filter((c) => c.ended).length,
        periodTotalHours: pay.totalHours,
        lateClasses: pay.late,
        absentClasses: pay.absent,
        leaveClasses: pay.leave,
        unmarkedClasses: pay.unmarked,
        attendanceCut: pay.attendanceCut,
        estimatedPayAmount: baseAmount,
        paidThisPeriodAmount: Math.round(paidThisPeriodAmount * 100) / 100,
        pendingPayoutAmount:
          pendingCreatedAmount > 0
            ? Math.round(pendingCreatedAmount * 100) / 100
            : Math.max(0, Math.round((baseAmount - paidThisPeriodAmount) * 100) / 100),
      };
    });

    const studentFees: StudentFeeLedgerRow[] = students.map((st) => {
      const stInvoices = invoices.filter((inv) => inv.studentId === st.id);
      const stPayments = payments.filter((pay) => pay.studentId === st.id);

      const totalInvoiced = stInvoices.reduce((sum, i) => sum + Number(i.totalAmount), 0);
      const totalPaidFromPayments = stPayments.reduce((sum, p) => sum + Number(p.amount), 0);
      const pendingDue = stInvoices.reduce((sum, i) => sum + Number(i.balanceDue), 0);
      const openInvoices = stInvoices
        .filter((i) => Number(i.balanceDue) > 0.001)
        .map((i) => ({
          id: i.id,
          invoiceNumber: i.invoiceNumber,
          issueDate: i.issueDate.toISOString(),
          dueDate: i.dueDate ? i.dueDate.toISOString() : null,
          totalAmount: Number(i.totalAmount),
          amountPaid: Number(i.amountPaid),
          balanceDue: Number(i.balanceDue),
          status: i.status,
        }));

      const lastPay = stPayments[0];

      return {
        studentId: st.id,
        fullName: st.fullName,
        mobilePhone: st.mobilePhone,
        email: st.email ?? null,
        branchName: st.homeBranch.name,
        activePlanName: null,
        membershipStatus: null,
        totalInvoiced: Math.round(totalInvoiced * 100) / 100,
        totalPaid: Math.round(totalPaidFromPayments * 100) / 100,
        pendingDue: Math.round(pendingDue * 100) / 100,
        unpaidInvoicesCount: openInvoices.length,
        lastPaymentAt: lastPay ? lastPay.paidAt.toISOString() : null,
        lastPaymentMode: lastPay ? lastPay.paymentMode : null,
        openInvoices,
      };
    });

    // Sort students with pending dues first
    studentFees.sort((a, b) => b.pendingDue - a.pendingDue || b.totalPaid - a.totalPaid);

    const mappedPayouts = scopedPayouts.map((p) => this.mapPayout(p));
    const totalPaidToTeachers = mappedPayouts
      .filter((p) => p.status === 'PAID')
      .reduce((sum, p) => sum + p.netAmount, 0);
    const totalPendingTeacherPayouts = mappedPayouts
      .filter((p) => p.status === 'DRAFT' || p.status === 'APPROVED')
      .reduce((sum, p) => sum + p.netAmount, 0);
    const totalEstimatedTeacherPayroll = teachers.reduce(
      (sum, t) => sum + t.estimatedPayAmount,
      0
    );
    const totalStudentFeesCollected = studentFees.reduce((sum, s) => sum + s.totalPaid, 0);
    const totalStudentPendingDues = studentFees.reduce((sum, s) => sum + s.pendingDue, 0);
    const studentsWithDuesCount = studentFees.filter((s) => s.pendingDue > 0).length;

    return {
      periodStart: start.toISOString(),
      periodEnd: end.toISOString(),
      summary: {
        totalEstimatedTeacherPayroll: Math.round(totalEstimatedTeacherPayroll * 100) / 100,
        totalPaidToTeachers: Math.round(totalPaidToTeachers * 100) / 100,
        totalPendingTeacherPayouts: Math.round(totalPendingTeacherPayouts * 100) / 100,
        totalStudentFeesCollected: Math.round(totalStudentFeesCollected * 100) / 100,
        totalStudentPendingDues: Math.round(totalStudentPendingDues * 100) / 100,
        studentsWithDuesCount,
      },
      teachers,
      payouts: mappedPayouts,
      studentFees,
    };
  }

  private async assertInstructorBranchScope(
    tenantId: string,
    instructorId: string,
    branchScope?: BranchScopeContext,
    period?: { start: Date; end: Date }
  ): Promise<void> {
    const scope = resolveEffectiveBranchScope(branchScope);
    if (scope.allBranches) {
      return;
    }

    const instMember = await prisma.organizationMember.findFirst({
      where: { tenantId, userId: instructorId, status: 'ACTIVE' },
      include: { branchAccesses: { select: { branchId: true } } },
    });

    if (!instMember) {
      throw new NotFoundException('Instructor not found in studio');
    }

    if (instMember.allBranches) {
      assertAllBranchesAccess(
        branchScope,
        'Payroll actions for organization-wide instructors'
      );
    }

    const allowed = new Set(scope.allowedBranchIds);
    const memberBranches = instMember.branchAccesses.map((b) => b.branchId);
    if (memberBranches.length === 0 || memberBranches.some((bId) => !allowed.has(bId))) {
      throw new ForbiddenException(
        'Instructor belongs to branches outside your authorized branch scope'
      );
    }

    if (period) {
      const outsideSessions = await prisma.classSessionInstance.count({
        where: {
          tenantId,
          instructorId,
          status: { not: 'CANCELLED' },
          startTimestamp: { gte: period.start, lte: period.end },
          branchId: { notIn: scope.allowedBranchIds },
        },
      });
      if (outsideSessions > 0) {
        throw new ForbiddenException(
          'Multi-branch instructor payouts require full branch access'
        );
      }
    }
  }

  async updateTeacherCompensation(
    tenantId: string,
    instructorId: string,
    data: UpdateInstructorCompensationRequest,
    callerUserId: string,
    branchScope?: BranchScopeContext
  ) {
    const member = await prisma.organizationMember.findFirst({
      where: {
        tenantId,
        userId: instructorId,
        status: 'ACTIVE',
      },
      include: { user: { select: { fullName: true } } },
    });

    if (!member) {
      throw new NotFoundException('Active team member / instructor not found in this studio');
    }

    await this.assertInstructorBranchScope(tenantId, instructorId, branchScope);

    const existing = await prisma.instructorProfile.findUnique({
      where: { tenantId_userId: { tenantId, userId: instructorId } },
    });

    const updated = await prisma.instructorProfile.upsert({
      where: { tenantId_userId: { tenantId, userId: instructorId } },
      create: {
        tenantId,
        userId: instructorId,
        displayName: member.user.fullName,
        payModel: data.payModel as InstructorPayModel,
        hourlyRate: data.hourlyRate ?? null,
        perSessionRate: data.perSessionRate ?? null,
        monthlySalary: data.monthlySalary ?? null,
        bankAccountHint: data.bankAccountHint?.trim() || null,
        isActive: true,
      },
      update: {
        payModel: data.payModel as InstructorPayModel,
        hourlyRate: data.hourlyRate !== undefined ? data.hourlyRate : existing?.hourlyRate,
        perSessionRate:
          data.perSessionRate !== undefined ? data.perSessionRate : existing?.perSessionRate,
        monthlySalary:
          data.monthlySalary !== undefined ? data.monthlySalary : existing?.monthlySalary,
        bankAccountHint:
          data.bankAccountHint !== undefined
            ? data.bankAccountHint?.trim() || null
            : existing?.bankAccountHint,
      },
    });

    await this.audit.log({
      tenantId,
      userId: callerUserId,
      action: 'INSTRUCTOR_COMPENSATION_UPDATED',
      resourceType: 'InstructorProfile',
      resourceId: updated.id,
      details: {
        instructorId,
        payModel: updated.payModel,
      },
    });

    return updated;
  }

  async createTeacherPayout(
    tenantId: string,
    data: CreateTeacherPayoutRequest,
    callerUserId: string,
    branchScope?: BranchScopeContext
  ): Promise<TeacherPayoutDetails> {
    const start = new Date(data.periodStart);
    const end = new Date(data.periodEnd);
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || start >= end) {
      throw new BadRequestException('Invalid payroll period start/end dates');
    }

    const member = await prisma.organizationMember.findFirst({
      where: { tenantId, userId: data.instructorId, status: 'ACTIVE' },
      include: { user: { select: { fullName: true, email: true } } },
    });
    if (!member) {
      throw new NotFoundException('Instructor not found in studio');
    }

    await this.assertInstructorBranchScope(tenantId, data.instructorId, branchScope, { start, end });
    const sessionBranchFilter = applyBranchFilter('branchId', undefined, branchScope);

    const [profile, classes, timezone] = await Promise.all([
      prisma.instructorProfile.findUnique({
        where: { tenantId_userId: { tenantId, userId: data.instructorId } },
      }),
      loadTeacherClasses(tenantId, start, end, sessionBranchFilter, data.instructorId),
      studioTimezone(tenantId),
    ]);
    const pay = teacherPay(classes, profile, start, end, timezone);
    const { payModel, rate, baseAmount } = pay;
    const attendanceNote = pay.absent ? `Attendance: ${pay.absent} absent, ₹${pay.attendanceCut} not paid.` : '';

    const bonusAmount = Number(data.bonusAmount ?? 0);
    const deductionAmount = Number(data.deductionAmount ?? 0);
    const netAmount = Math.max(0, Math.round((baseAmount + bonusAmount - deductionAmount) * 100) / 100);

    const created = await prisma.teacherPayout.create({
      data: {
        tenantId,
        instructorId: data.instructorId,
        periodStart: start,
        periodEnd: end,
        payModelSnapshot: payModel,
        rateSnapshot: rate,
        sessionsCount: pay.sessionsCount,
        totalHours: pay.totalHours,
        baseAmount,
        bonusAmount,
        deductionAmount,
        netAmount,
        status: PayrollStatus.APPROVED,
        notes: [attendanceNote, data.notes?.trim()].filter(Boolean).join(' ') || null,
        createdByUserId: callerUserId,
      },
      include: {
        instructor: { select: { fullName: true, email: true } },
      },
    });

    await this.audit.log({
      tenantId,
      userId: callerUserId,
      action: 'TEACHER_PAYOUT_CREATED',
      resourceType: 'TeacherPayout',
      resourceId: created.id,
      details: { instructorId: data.instructorId, netAmount, absentClasses: pay.absent, attendanceCut: pay.attendanceCut },
    });

    return this.mapPayout(created);
  }

  async markPayoutPaid(
    tenantId: string,
    payoutId: string,
    data: MarkTeacherPayoutPaidRequest,
    callerUserId: string,
    branchScope?: BranchScopeContext
  ): Promise<TeacherPayoutDetails> {
    const existing = await prisma.teacherPayout.findFirst({
      where: { id: payoutId, tenantId },
    });

    if (!existing) {
      throw new NotFoundException('Teacher payout record not found');
    }

    await this.assertInstructorBranchScope(
      tenantId,
      existing.instructorId,
      branchScope,
      { start: existing.periodStart, end: existing.periodEnd }
    );
    if (existing.status === PayrollStatus.PAID) {
      throw new BadRequestException('This payout is already marked as PAID');
    }
    if (existing.status === PayrollStatus.CANCELLED) {
      throw new BadRequestException('Cannot pay a cancelled payout');
    }

    const updated = await prisma.teacherPayout.update({
      where: { id: existing.id },
      data: {
        status: PayrollStatus.PAID,
        paymentMode: data.paymentMode as PaymentMode,
        payoutReference: data.payoutReference?.trim() || null,
        paidAt: new Date(),
        paidByUserId: callerUserId,
        notes: data.notes?.trim() || existing.notes,
      },
      include: {
        instructor: { select: { fullName: true, email: true } },
      },
    });

    await this.audit.log({
      tenantId,
      userId: callerUserId,
      action: 'TEACHER_PAYOUT_PAID',
      resourceType: 'TeacherPayout',
      resourceId: updated.id,
      details: {
        instructorId: updated.instructorId,
        netAmount: Number(updated.netAmount),
        paymentMode: updated.paymentMode,
      },
    });

    return this.mapPayout(updated);
  }

  async getMyPayroll(
    tenantId: string,
    userId: string,
    branchScope?: BranchScopeContext
  ): Promise<MyInstructorPayrollResponse> {
    const overview = await this.getOverview(tenantId, undefined, undefined, branchScope);
    const compensation = overview.teachers.find((t) => t.instructorId === userId) || null;
    const payouts = overview.payouts.filter((p) => p.instructorId === userId);
    return { compensation, payouts };
  }

  async createStudentFeeChallan(
    tenantId: string,
    data: CreateStudentFeeChallanRequest,
    callerUserId: string,
    branchScope?: BranchScopeContext
  ) {
    return this.invoicesService.createInvoice(
      tenantId,
      {
        studentId: data.studentId,
        dueDate: data.dueDate || null,
        discountAmount: 0,
        notes: data.notes || 'Student fee challan from Payroll & Fees',
        lineItems: [
          {
            description: data.title.trim(),
            sacCode: '9992',
            quantity: 1,
            unitPrice: Number(data.amount),
            discountAmount: 0,
          },
        ],
      },
      callerUserId,
      branchScope
    );
  }

  async collectStudentFee(
    tenantId: string,
    data: CollectStudentFeeRequest,
    callerUserId: string,
    branchScope?: BranchScopeContext
  ) {
    return this.paymentsService.recordPayment(
      tenantId,
      {
        studentId: data.studentId,
        invoiceId: data.invoiceId || null,
        amount: Number(data.amount),
        paymentMode: data.paymentMode,
        utrReference: data.utrReference || null,
        notes: data.notes || 'Collected via Student Fee Ledger',
        idempotencyKey: `fee-${data.studentId}-${Date.now()}`,
      },
      callerUserId,
      branchScope
    );
  }
}
