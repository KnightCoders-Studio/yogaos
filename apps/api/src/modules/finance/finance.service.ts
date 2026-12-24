import crypto from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  prisma,
  InvoiceStatus,
  PaymentMode,
  PaymentStatus,
  PayrollStatus,
  ReconciliationStatus,
  RefundStatus,
} from '@yogaos/database';
import { studioInstant, studioLocalDate } from '@yogaos/contracts';
import type {
  FinanceAttentionItem,
  FinanceBreakdownItem,
  FinanceDashboardResponse,
  FinanceQuery,
  FinanceStudentDueRow,
  FinanceTimeSeriesPoint,
  FinanceTransactionRow,
  RecordOfflinePaymentRequest,
} from '@yogaos/contracts';
import { applyBranchFilter, assertBranchAllowed, resolveEffectiveBranchScope } from '../../common/utils/branch-scope.util.js';
import { AuditService } from '../../common/services/audit.service.js';
import { BatchFeesService } from '../classes/batch-fees.service.js';
import {
  buildCsv,
  computeDueStatus,
  computeNetCollected,
  roundMoney,
  sumMoney,
} from './finance.utils.js';

function makeReceiptNumber(): string {
  return `RCPT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

@Injectable()
export class FinanceService {
  constructor(private readonly audit: AuditService, private readonly batchFees: BatchFeesService) {}

  async getDashboard(
    tenantId: string,
    query: FinanceQuery = {}
  ): Promise<FinanceDashboardResponse> {
    const org = await prisma.organization.findFirst({
      where: { id: tenantId, deletedAt: null },
      select: {
        id: true,
        currency: true,
        timezone: true,
        isGstRegistered: true,
        gstin: true,
        legalEntityName: true,
      },
    });
    if (!org) throw new NotFoundException('Organization not found.');

    const paidAtFilter: any = {};
    if (query.dateFrom) paidAtFilter.gte = studioInstant(query.dateFrom, '00:00', org.timezone);
    if (query.dateTo) {
      const nextDay = new Date(Date.parse(`${query.dateTo}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
      paidAtFilter.lt = studioInstant(nextDay, '00:00', org.timezone);
    }
    const hasDateFilter = Boolean(query.dateFrom || query.dateTo);

    // Staff limited to some branches only see those; salaries, expenses and shop sales belong to the whole studio.
    const scope = resolveEffectiveBranchScope();
    const branch = applyBranchFilter('branchId', query.branchId, scope);
    const wholeStudioOnly = scope.allBranches ? {} : { id: { in: [] as string[] } };

    const txWhere: any = {
      tenantId,
      ...branch,
      ...(hasDateFilter ? { paidAt: paidAtFilter } : {}),
    };

    const [
      transactions,
      refunds,
      invoices,
      payouts,
      expenses,
      publicRegs,
      branches,
      storeSales,
      classFees,
    ] = await Promise.all([
      prisma.paymentTransaction.findMany({
        where: txWhere,
        include: {
          student: { select: { id: true, fullName: true, mobilePhone: true } },
          branch: { select: { id: true, name: true } },
          batchEnrollment: { select: { batchId: true, batch: { select: { name: true } } } },
        },
        orderBy: { paidAt: 'desc' },
      }),
      prisma.refundRecord.findMany({
        where: {
          tenantId,
          status: RefundStatus.COMPLETED,
          ...(scope.allBranches ? {} : { payment: branch }),
          ...(hasDateFilter ? { createdAt: paidAtFilter } : {}),
        },
        select: {
          id: true,
          amount: true,
          createdAt: true,
          paymentTransactionId: true,
        },
      }),
      prisma.taxInvoice.findMany({
        where: {
          tenantId,
          ...branch,
          status: {
            in: [
              InvoiceStatus.ISSUED,
              InvoiceStatus.PARTIALLY_PAID,
            ],
          },
        },
        include: {
          student: { select: { id: true, fullName: true, mobilePhone: true } },
          branch: { select: { name: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.teacherPayout.findMany({
        where: {
          tenantId,
          ...wholeStudioOnly,
          // Money that left in this period, plus every payslip that is still unpaid today.
          OR: [
            { status: PayrollStatus.PAID, ...(hasDateFilter ? { paidAt: paidAtFilter } : {}) },
            { status: { in: [PayrollStatus.DRAFT, PayrollStatus.APPROVED] } },
          ],
        },
        select: {
          id: true,
          netAmount: true,
          status: true,
          periodStart: true,
          periodEnd: true,
          createdAt: true,
          instructor: { select: { fullName: true } },
        },
      }),
      prisma.instituteExpense.findMany({
        where: { tenantId, ...wholeStudioOnly },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.publicBatchRegistration.findMany({
        where: {
          tenantId,
          ...branch,
        },
        select: {
          batchId: true,
          paymentTransactionId: true,
          registrationReference: true,
          registrationStatus: true,
        },
      }),
      prisma.branch.findMany({
        where: { tenantId, deletedAt: null },
        select: { id: true, name: true },
      }),
      prisma.instituteStoreOrder.aggregate({
        where: {
          tenantId,
          status: { in: ['CONFIRMED', 'HANDED_OVER'] },
          ...wholeStudioOnly,
          ...(hasDateFilter ? { paidAt: paidAtFilter } : {}),
        },
        _sum: { totalMinor: true },
      }),
      this.batchFees.feesDue(tenantId, query.branchId ? { allBranches: false, allowedBranchIds: [query.branchId] } : scope),
    ]);

    const batchIds = [...new Set(publicRegs.map((r) => r.batchId))];
    const batches = batchIds.length
      ? await prisma.classBatch.findMany({
          where: { id: { in: batchIds }, tenantId },
          select: { id: true, name: true },
        })
      : [];
    const batchNameMap = new Map(batches.map((b) => [b.id, b.name]));
    const regByPayment = new Map(
      publicRegs
        .filter((r) => r.paymentTransactionId)
        .map((r) => [r.paymentTransactionId!, r])
    );

    const collectedTxs = transactions.filter((t) =>
      ([
        PaymentStatus.COMPLETED,
        PaymentStatus.PARTIALLY_REFUNDED,
        PaymentStatus.REFUNDED,
      ] as PaymentStatus[]).includes(t.status)
    );
    const pendingTxs = transactions.filter((t) => t.status === PaymentStatus.PENDING);
    const failedTxs = transactions.filter((t) => t.status === PaymentStatus.FAILED);

    const grossCollections = sumMoney(collectedTxs.map((t) => Number(t.amount)));
    const totalRefunds = sumMoney(refunds.map((r) => Number(r.amount)));
    const netCollectedRevenue = computeNetCollected(grossCollections, totalRefunds);
    const pendingPaymentsAmount = sumMoney(pendingTxs.map((t) => Number(t.amount)));
    const failedPaymentsAmount = sumMoney(failedTxs.map((t) => Number(t.amount)));

    const now = Date.now();
    const studentDues: FinanceStudentDueRow[] = invoices
      .map((inv) => {
        const expected = Number(inv.totalAmount);
        const paid = Number(inv.amountPaid);
        const balance = roundMoney(Math.max(0, expected - paid));
        const isPastDue = Boolean(inv.dueDate && inv.dueDate.getTime() < now && balance > 0);
        return {
          studentId: inv.studentId,
          studentName: inv.student?.fullName ?? 'Student',
          mobilePhone: inv.student?.mobilePhone ?? '',
          branchName: inv.branch?.name ?? 'Studio',
          batchId: null,
          batchName: null,
          invoiceId: inv.id,
          expectedFee: expected,
          paidAmount: paid,
          balanceDue: balance,
          currency: inv.currency || org.currency,
          status: computeDueStatus({ expected, paid, isPastDue }),
          source: 'INVOICE' as const,
        };
      })
      .filter((d) => d.balanceDue > 0);
    // Class fees have no invoice: a student owes the next fee once their paid period is over.
    for (const fee of classFees.rows) {
      if (fee.feeStatus !== 'OVERDUE' || !fee.packagePrice) continue;
      studentDues.push({
        studentId: fee.studentId,
        studentName: fee.studentName,
        mobilePhone: fee.studentPhone,
        branchName: fee.branchName,
        batchId: fee.batchId,
        batchName: fee.batchName,
        expectedFee: fee.packagePrice,
        paidAmount: 0,
        balanceDue: fee.packagePrice,
        currency: fee.currency,
        status: 'OVERDUE',
        source: 'BATCH_ENROLLMENT',
      });
    }

    const outstandingDuesAmount = sumMoney(studentDues.map((d) => d.balanceDue));

    const teacherPayoutsPaid = sumMoney(
      payouts
        .filter((p) => p.status === PayrollStatus.PAID)
        .map((p) => Number(p.netAmount))
    );
    const teacherPayoutsPending = sumMoney(
      payouts
        .filter((p) => p.status !== PayrollStatus.PAID && p.status !== PayrollStatus.CANCELLED)
        .map((p) => Number(p.netAmount))
    );

    const filteredExpenses = expenses.filter((e) => {
      if (query.dateFrom && e.expenseDate < query.dateFrom) return false;
      if (query.dateTo && e.expenseDate > query.dateTo) return false;
      return true;
    });
    const studioExpensesTotal = sumMoney(filteredExpenses.map((e) => e.amountMinor / 100));
    // Shop sales have no fee invoice, so they are counted on their own.
    const storeSalesTotal = roundMoney((storeSales._sum.totalMinor ?? 0) / 100);
    const netOperatingCashPosition = roundMoney(
      netCollectedRevenue + storeSalesTotal - teacherPayoutsPaid - studioExpensesTotal
    );

    // Breakdowns
    const branchMap = new Map<string, FinanceBreakdownItem>();
    for (const b of branches) {
      branchMap.set(b.id, { key: b.id, label: b.name, amount: 0, count: 0 });
    }
    const methodMap = new Map<string, FinanceBreakdownItem>();
    const batchRevMap = new Map<string, FinanceBreakdownItem>();
    const dayMap = new Map<string, FinanceTimeSeriesPoint>();

    for (const tx of collectedTxs) {
      const amt = Number(tx.amount);
      const bKey = tx.branchId || 'unassigned';
      const bItem = branchMap.get(bKey) ?? {
        key: bKey,
        label: tx.branch?.name || 'Unassigned',
        amount: 0,
        count: 0,
      };
      bItem.amount = roundMoney(bItem.amount + amt);
      bItem.count += 1;
      branchMap.set(bKey, bItem);

      const mItem = methodMap.get(tx.paymentMode) ?? {
        key: tx.paymentMode,
        label: tx.paymentMode.replaceAll('_', ' '),
        amount: 0,
        count: 0,
      };
      mItem.amount = roundMoney(mItem.amount + amt);
      mItem.count += 1;
      methodMap.set(tx.paymentMode, mItem);

      const reg = regByPayment.get(tx.id);
      // Website registrations and class fees (regular monthly / fixed batches) both count per batch.
      const revBatchId = reg?.batchId ?? tx.batchEnrollment?.batchId ?? null;
      if (revBatchId) {
        const name = batchNameMap.get(revBatchId) || tx.batchEnrollment?.batch?.name || 'Class Batch';
        const batchItem = batchRevMap.get(revBatchId) ?? {
          key: revBatchId,
          label: name,
          amount: 0,
          count: 0,
        };
        batchItem.amount = roundMoney(batchItem.amount + amt);
        batchItem.count += 1;
        batchRevMap.set(revBatchId, batchItem);
      }

      const dayKey = tx.paidAt.toISOString().slice(0, 10);
      const point = dayMap.get(dayKey) ?? { period: dayKey, gross: 0, refunds: 0, net: 0 };
      point.gross = roundMoney(point.gross + amt);
      point.net = computeNetCollected(point.gross, point.refunds);
      dayMap.set(dayKey, point);
    }

    for (const r of refunds) {
      const dayKey = r.createdAt.toISOString().slice(0, 10);
      const point = dayMap.get(dayKey) ?? { period: dayKey, gross: 0, refunds: 0, net: 0 };
      point.refunds = roundMoney(point.refunds + Number(r.amount));
      point.net = computeNetCollected(point.gross, point.refunds);
      dayMap.set(dayKey, point);
    }

    const expCatMap = new Map<string, FinanceBreakdownItem>();
    for (const e of filteredExpenses) {
      const cat = e.category || 'GENERAL';
      const item = expCatMap.get(cat) ?? { key: cat, label: cat, amount: 0, count: 0 };
      item.amount = roundMoney(item.amount + e.amountMinor / 100);
      item.count += 1;
      expCatMap.set(cat, item);
    }

    const recentTransactions: FinanceTransactionRow[] = transactions.slice(0, 50).map((t) => {
      const gwMeta = (t.gatewayResponse as Record<string, any> | null) ?? {};
      return {
        id: t.id,
        receiptNumber: t.receiptNumber,
        studentId: t.studentId,
        studentName: t.student?.fullName ?? 'Student',
        branchName: t.branch?.name ?? 'Studio',
        amount: Number(t.amount),
        refundedAmount: Number(t.refundedAmount),
        currency: t.currency || org.currency,
        paymentMode: t.paymentMode,
        status: t.status,
        gatewayProvider: t.gatewayProvider ?? (gwMeta.sandbox ? 'SANDBOX' : null),
        gatewayOrderId: t.gatewayOrderId,
        gatewayPaymentId: t.gatewayPaymentId,
        reconciliationStatus: t.reconciliationStatus,
        isSandbox: Boolean(gwMeta.sandbox),
        paidAt: t.paidAt.toISOString(),
      };
    });

    const attentionItems: FinanceAttentionItem[] = [];
    for (const tx of transactions.filter((t) => t.reconciliationStatus === ReconciliationStatus.DISCREPANCY).slice(0, 10)) {
      attentionItems.push({
        id: `disc-${tx.id}`,
        type: 'DISCREPANCY',
        title: `Reconciliation discrepancy: ${tx.student?.fullName ?? 'Student'}`,
        subtitle: `Receipt/Order: ${tx.gatewayOrderId || tx.receiptNumber || tx.id}`,
        amount: Number(tx.amount),
        currency: tx.currency || org.currency,
        createdAt: tx.paidAt.toISOString(),
      });
    }
    for (const tx of pendingTxs.slice(0, 10)) {
      attentionItems.push({
        id: `pend-${tx.id}`,
        type: 'PENDING_PAYMENT',
        title: `Pending payment: ${tx.student?.fullName ?? 'Student'}`,
        subtitle: `Order: ${tx.gatewayOrderId || tx.id}`,
        amount: Number(tx.amount),
        currency: tx.currency || org.currency,
        createdAt: tx.paidAt.toISOString(),
      });
    }
    for (const tx of failedTxs.slice(0, 10)) {
      attentionItems.push({
        id: `fail-${tx.id}`,
        type: 'FAILED_PAYMENT',
        title: `Failed payment: ${tx.student?.fullName ?? 'Student'}`,
        subtitle: tx.notes || `Order: ${tx.gatewayOrderId || tx.id}`,
        amount: Number(tx.amount),
        currency: tx.currency || org.currency,
        createdAt: tx.paidAt.toISOString(),
      });
    }
    for (const d of studentDues.filter((x) => x.status === 'OVERDUE').slice(0, 10)) {
      attentionItems.push({
        id: `due-${d.invoiceId ?? d.batchId}-${d.studentId}`,
        type: 'OVERDUE_INVOICE',
        title: `Fee overdue: ${d.studentName}`,
        subtitle: d.batchName ?? d.branchName,
        amount: d.balanceDue,
        currency: d.currency,
        createdAt: new Date().toISOString(),
      });
    }
    for (const p of payouts.filter((x) => x.status !== PayrollStatus.PAID).slice(0, 5)) {
      attentionItems.push({
        id: `pay-${p.id}`,
        type: 'PENDING_PAYOUT',
        title: `Salary to pay: ${p.instructor.fullName}`,
        subtitle: `${studioLocalDate(p.periodStart, org.timezone)} to ${studioLocalDate(p.periodEnd, org.timezone)}`,
        amount: Number(p.netAmount),
        currency: org.currency,
        createdAt: p.createdAt.toISOString(),
      });
    }

    const taxConfigComplete = Boolean(
      org.legalEntityName && (!org.isGstRegistered || org.gstin)
    );

    return {
      totals: {
        currency: org.currency,
        grossCollections,
        totalRefunds,
        netCollectedRevenue,
        pendingPaymentsAmount,
        pendingPaymentsCount: pendingTxs.length,
        failedPaymentsAmount,
        failedPaymentsCount: failedTxs.length,
        outstandingDuesAmount,
        teacherPayoutsPaid,
        teacherPayoutsPending,
        studioExpensesTotal,
        storeSalesTotal,
        netOperatingCashPosition,
        taxConfigComplete,
        isGstRegistered: org.isGstRegistered,
        gstin: org.gstin,
      },
      byBranch: [...branchMap.values()].filter((b) => b.amount > 0 || b.count > 0),
      byPaymentMethod: [...methodMap.values()],
      byBatch: [...batchRevMap.values()].sort((a, b) => b.amount - a.amount),
      expensesByCategory: [...expCatMap.values()].sort((a, b) => b.amount - a.amount),
      timeSeries: [...dayMap.values()].sort((a, b) => a.period.localeCompare(b.period)),
      recentTransactions,
      studentDues,
      attentionItems,
      generatedAt: new Date().toISOString(),
    };
  }

  async recordOfflinePayment(
    tenantId: string,
    actorUserId: string,
    dto: RecordOfflinePaymentRequest
  ) {
    const existing = await prisma.paymentTransaction.findUnique({
      where: {
        tenantId_idempotencyKey: {
          tenantId,
          idempotencyKey: dto.idempotencyKey,
        },
      },
    });
    if (existing) return existing;

    const student = await prisma.student.findFirst({
      where: { id: dto.studentId, tenantId, deletedAt: null },
      select: { id: true, homeBranchId: true },
    });
    if (!student) throw new NotFoundException('Student not found.');

    const branchId = dto.branchId || student.homeBranchId;
    const branch = await prisma.branch.findFirst({
      where: { id: branchId, tenantId, deletedAt: null },
      select: { id: true },
    });
    if (!branch) throw new BadRequestException('Invalid branch for this organization.');
    assertBranchAllowed(branch.id);
    assertBranchAllowed(student.homeBranchId);

    const org = await prisma.organization.findUnique({
      where: { id: tenantId },
      select: { currency: true },
    });

    const created = await prisma.$transaction(async (tx) => {
      const payment = await tx.paymentTransaction.create({
        data: {
          tenantId,
          branchId: branch.id,
          invoiceId: dto.invoiceId || null,
          studentId: student.id,
          receiptNumber: makeReceiptNumber(),
          amount: roundMoney(dto.amount),
          currency: org?.currency || 'INR',
          paymentMode: dto.paymentMode as PaymentMode,
          utrReference: dto.utrReference?.trim() || null,
          idempotencyKey: dto.idempotencyKey,
          status: PaymentStatus.COMPLETED,
          recordedByUserId: actorUserId,
          notes: dto.notes?.trim() || 'Offline payment recorded by Owner',
          reconciliationStatus: ReconciliationStatus.MANUALLY_RECONCILED,
        },
      });

      if (dto.invoiceId) {
        const inv = await tx.taxInvoice.findFirst({
          where: { id: dto.invoiceId, tenantId },
        });
        if (inv) {
          const nextPaid = roundMoney(Number(inv.amountPaid) + dto.amount);
          const nextDue = roundMoney(Math.max(0, Number(inv.totalAmount) - nextPaid));
          await tx.taxInvoice.update({
            where: { id: inv.id },
            data: {
              amountPaid: nextPaid,
              status: nextDue <= 0 ? InvoiceStatus.PAID : InvoiceStatus.PARTIALLY_PAID,
            },
          });
        }
      }

      return payment;
    });

    await this.audit.log({
      tenantId,
      branchId: branch.id,
      userId: actorUserId,
      action: 'OFFLINE_PAYMENT_RECORDED',
      resourceType: 'PaymentTransaction',
      resourceId: created.id,
      details: {
        studentId: student.id,
        amount: dto.amount,
        paymentMode: dto.paymentMode,
        receiptNumber: created.receiptNumber,
      },
    });

    return created;
  }

  async exportTransactionsCsv(tenantId: string, query: FinanceQuery = {}): Promise<string> {
    const dashboard = await this.getDashboard(tenantId, query);
    return buildCsv(
      [
        'Paid At',
        'Receipt #',
        'Student',
        'Branch',
        'Amount',
        'Refunded',
        'Currency',
        'Method',
        'Status',
        'Provider',
        'Gateway Order ID',
        'Reconciliation',
        'Sandbox',
      ],
      dashboard.recentTransactions.map((t) => [
        t.paidAt,
        t.receiptNumber || '',
        t.studentName,
        t.branchName,
        t.amount,
        t.refundedAmount,
        t.currency,
        t.paymentMode,
        t.status,
        t.gatewayProvider || '',
        t.gatewayOrderId || '',
        t.reconciliationStatus,
        t.isSandbox ? 'YES' : 'NO',
      ])
    );
  }

  async exportDuesCsv(tenantId: string, query: FinanceQuery = {}): Promise<string> {
    const dashboard = await this.getDashboard(tenantId, query);
    return buildCsv(
      ['Student', 'Phone', 'Branch', 'For', 'Expected Fee', 'Paid', 'Balance Due', 'Currency', 'Status'],
      dashboard.studentDues.map((d) => [
        d.studentName,
        d.mobilePhone,
        d.branchName,
        d.batchName ?? 'Invoice',
        d.expectedFee,
        d.paidAmount,
        d.balanceDue,
        d.currency,
        d.status,
      ])
    );
  }
}
