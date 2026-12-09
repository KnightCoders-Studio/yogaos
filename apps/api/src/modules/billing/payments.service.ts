import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import {
  prisma,
  PaymentMode,
  PaymentStatus,
  InvoiceStatus,
  MembershipStatus,
} from '@yogaos/database';
import {
  RecordPaymentRequest,
  PaymentTransactionDetails,
  PaymentListQuery,
} from '@yogaos/contracts';
import { NumberingService } from './numbering.service.js';
import { AuditService } from '../../common/services/audit.service.js';
import { autoEnrollMembershipInBatchSessions } from '../student-plans/course-enrollment.helper.js';
import {
  BranchScopeContext,
  assertBranchAllowed,
  applyBranchFilter,
} from '../../common/utils/branch-scope.util.js';

@Injectable()
export class PaymentsService {
  constructor(
    private readonly numberingService: NumberingService,
    private readonly audit: AuditService
  ) {}

  async recordPayment(
    tenantId: string,
    data: RecordPaymentRequest,
    userId: string | null = null,
    branchScope?: BranchScopeContext
  ): Promise<PaymentTransactionDetails> {
    // 1. Idempotency Check
    if (data.idempotencyKey) {
      const existing = await prisma.paymentTransaction.findUnique({
        where: {
          tenantId_idempotencyKey: {
            tenantId,
            idempotencyKey: data.idempotencyKey,
          },
        },
        include: {
          invoice: { select: { invoiceNumber: true } },
          student: { select: { fullName: true } },
          branch: { select: { name: true } },
          recordedByUser: { select: { fullName: true } },
        },
      });

      if (existing) {
        assertBranchAllowed(existing.branchId, branchScope);
        return this.mapToDto(existing);
      }
    }

    // 2. Validate Student
    const student = await prisma.student.findFirst({
      where: { id: data.studentId, tenantId, deletedAt: null },
      include: { homeBranch: true },
    });

    if (!student) {
      throw new NotFoundException(`Student with ID ${data.studentId} not found`);
    }

    // 3. Validate Invoice if linked
    let invoice: any = null;
    if (data.invoiceId) {
      invoice = await prisma.taxInvoice.findFirst({
        where: { id: data.invoiceId, tenantId },
      });

      if (!invoice) {
        throw new NotFoundException(`Invoice with ID ${data.invoiceId} not found`);
      }

      if (invoice.status === InvoiceStatus.VOID) {
        throw new BadRequestException('Cannot record payment for a voided invoice');
      }

      const balanceDue = Number(invoice.balanceDue);
      if (data.amount > balanceDue + 0.001) {
        throw new BadRequestException(
          `Payment amount (₹${data.amount}) exceeds invoice balance due (₹${balanceDue})`
        );
      }
    }

    const branchId = data.branchId || invoice?.branchId || student.homeBranchId || null;
    assertBranchAllowed(branchId, branchScope);
    const now = new Date();

    // 4. Record Payment in Transaction
    const transaction = await prisma.$transaction(async (tx) => {
      const receiptNumber = await this.numberingService.getNextReceiptNumber(tx, tenantId, now);

      const payment = await tx.paymentTransaction.create({
        data: {
          tenantId,
          branchId,
          invoiceId: invoice?.id || null,
          studentId: student.id,
          studentMembershipId: data.studentMembershipId || invoice?.studentMembershipId || null,
          receiptNumber,
          amount: data.amount,
          currency: 'INR',
          paymentMode: data.paymentMode as PaymentMode,
          utrReference: data.utrReference || null,
          idempotencyKey: data.idempotencyKey || null,
          status: PaymentStatus.COMPLETED,
          paidAt: now,
          recordedByUserId: userId,
          notes: data.notes || null,
          refundedAmount: 0.0,
        },
        include: {
          invoice: { select: { invoiceNumber: true } },
          student: { select: { fullName: true } },
          branch: { select: { name: true } },
          recordedByUser: { select: { fullName: true } },
        },
      });

      let resolvedMembershipId: string | null =
        data.studentMembershipId || invoice?.studentMembershipId || null;

      if (invoice) {
        const newPaid = Number(invoice.amountPaid) + data.amount;
        const newBalance = Math.max(0, Number(invoice.totalAmount) - newPaid);
        const newStatus = newBalance <= 0.001 ? InvoiceStatus.PAID : InvoiceStatus.PARTIALLY_PAID;

        // Auto-activate StudentMembership & load Credits Wallet when a Plan Challan/Invoice is fully paid
        if (
          newStatus === InvoiceStatus.PAID &&
          invoice.membershipPlanId &&
          !resolvedMembershipId
        ) {
          const plan = await tx.membershipPlan.findFirst({
            where: {
              id: invoice.membershipPlanId,
              tenantId,
              deletedAt: null,
            },
          });

          if (plan) {
            const expiryDate = new Date(now.getTime() + plan.validityDays * 24 * 60 * 60 * 1000);
            const totalCredits =
              plan.planType === 'TIME_UNLIMITED' || plan.planType === 'COURSE_PACKAGE'
                ? null
                : plan.planType === 'SINGLE_DROP_IN'
                ? plan.creditCount || 1
                : plan.creditCount;
            const autoEnrollSnapshot = Boolean(
              plan.autoEnrollClasses || plan.planType === 'COURSE_PACKAGE'
            );

            const createdMembership = await tx.studentMembership.create({
              data: {
                tenantId,
                studentId: student.id,
                membershipPlanId: plan.id,
                homeBranchId: plan.homeBranchId ?? student.homeBranchId ?? null,
                batchIdSnapshot: plan.batchId ?? null,
                autoEnrollSnapshot,
                planNameSnapshot: plan.name,
                planTypeSnapshot: plan.planType,
                priceSnapshot: plan.price,
                isMultiBranchSnapshot: plan.isMultiBranchValid,
                status: MembershipStatus.ACTIVE,
                startDate: now,
                expiryDate,
                totalCredits,
                remainingCredits: totalCredits,
                freezesUsed: 0,
                totalFrozenDays: 0,
                notes: `Activated via receipt ${receiptNumber}`,
              },
            });

            if (totalCredits !== null && totalCredits > 0) {
              await tx.membershipCreditLedger.create({
                data: {
                  tenantId,
                  studentMembershipId: createdMembership.id,
                  studentId: student.id,
                  entryType: 'INITIAL_ALLOCATION',
                  creditsDelta: totalCredits,
                  balanceAfter: totalCredits,
                  reason: `Plan purchased (${plan.name}) • Receipt ${receiptNumber}`,
                  performedByUserId: userId || null,
                },
              });
            }

            if (createdMembership.batchIdSnapshot && autoEnrollSnapshot) {
              await autoEnrollMembershipInBatchSessions(tx, {
                tenantId,
                studentId: student.id,
                membershipId: createdMembership.id,
                batchId: createdMembership.batchIdSnapshot,
                startDate: now,
                expiryDate,
                planName: plan.name,
              });
            }

            resolvedMembershipId = createdMembership.id;
            await tx.paymentTransaction.update({
              where: { id: payment.id },
              data: { studentMembershipId: createdMembership.id },
            });
          }
        }

        await tx.taxInvoice.update({
          where: { id: invoice.id },
          data: {
            amountPaid: newPaid,
            balanceDue: newBalance,
            status: newStatus,
            ...(resolvedMembershipId && !invoice.studentMembershipId
              ? { studentMembershipId: resolvedMembershipId }
              : {}),
          },
        });
      }

      return payment;
    });

    await this.audit.log({
      tenantId,
      branchId: branchId ?? undefined,
      userId: userId || undefined,
      action: 'PAYMENT_RECORDED',
      resourceType: 'PaymentTransaction',
      resourceId: transaction.id,
      details: {
        receiptNumber: transaction.receiptNumber,
        amount: Number(transaction.amount),
        paymentMode: transaction.paymentMode,
        studentId: student.id,
        invoiceId: invoice?.id,
        invoiceNumber: invoice?.invoiceNumber,
      },
    });

    return this.mapToDto(transaction);
  }

  async getPayments(
    tenantId: string,
    query: PaymentListQuery = {},
    branchScope?: BranchScopeContext
  ): Promise<PaymentTransactionDetails[]> {
    const where: any = {
      tenantId,
      ...applyBranchFilter('branchId', query.branchId, branchScope),
    };

    if (query.studentId) {
      where.studentId = query.studentId;
    }

    if (query.invoiceId) {
      where.invoiceId = query.invoiceId;
    }

    if (query.paymentMode) {
      where.paymentMode = query.paymentMode;
    }

    if (query.status) {
      where.status = query.status;
    }

    const page = query.page || 1;
    const limit = query.limit || 50;

    const payments = await prisma.paymentTransaction.findMany({
      where,
      include: {
        invoice: { select: { invoiceNumber: true } },
        student: { select: { fullName: true } },
        branch: { select: { name: true } },
        recordedByUser: { select: { fullName: true } },
      },
      orderBy: { paidAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return payments.map((p) => this.mapToDto(p));
  }

  async getPayment(
    tenantId: string,
    id: string,
    branchScope?: BranchScopeContext
  ): Promise<PaymentTransactionDetails> {
    const payment = await prisma.paymentTransaction.findFirst({
      where: { id, tenantId },
      include: {
        invoice: { select: { invoiceNumber: true } },
        student: { select: { fullName: true } },
        branch: { select: { name: true } },
        recordedByUser: { select: { fullName: true } },
      },
    });

    if (!payment) {
      throw new NotFoundException(`Payment with ID ${id} not found`);
    }

    assertBranchAllowed(payment.branchId, branchScope);

    return this.mapToDto(payment);
  }

  async getStudentPayments(
    tenantId: string,
    studentId: string,
    branchScope?: BranchScopeContext
  ): Promise<PaymentTransactionDetails[]> {
    const student = await prisma.student.findFirst({
      where: { id: studentId, tenantId, deletedAt: null },
      select: { homeBranchId: true },
    });
    if (student) {
      assertBranchAllowed(student.homeBranchId, branchScope);
    }
    return this.getPayments(tenantId, { studentId }, branchScope);
  }

  private mapToDto(p: any): PaymentTransactionDetails {
    return {
      id: p.id,
      tenantId: p.tenantId,
      branchId: p.branchId,
      branchName: p.branch?.name || null,
      invoiceId: p.invoiceId,
      invoiceNumber: p.invoice?.invoiceNumber || null,
      studentId: p.studentId,
      studentName: p.student?.fullName,
      studentMembershipId: p.studentMembershipId,
      receiptNumber: p.receiptNumber,
      amount: Number(p.amount),
      currency: p.currency,
      paymentMode: p.paymentMode,
      utrReference: p.utrReference,
      idempotencyKey: p.idempotencyKey,
      status: p.status,
      paidAt: p.paidAt.toISOString(),
      recordedByUserId: p.recordedByUserId,
      recordedByUserName: p.recordedByUser?.fullName || null,
      gatewayProvider: p.gatewayProvider || null,
      gatewayOrderId: p.gatewayOrderId || null,
      gatewayPaymentId: p.gatewayPaymentId || null,
      reconciliationStatus: p.reconciliationStatus || null,
      notes: p.notes,
      refundedAmount: Number(p.refundedAmount),
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    };
  }
}
