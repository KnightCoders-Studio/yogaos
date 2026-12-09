import { Injectable } from '@nestjs/common';
import { prisma, PaymentStatus } from '@yogaos/database';
import { DailyCollectionSummary } from '@yogaos/contracts';
import {
  BranchScopeContext,
  applyBranchFilter,
  resolveEffectiveBranchScope,
} from '../../common/utils/branch-scope.util.js';

@Injectable()
export class CollectionsSummaryService {
  async getDailySummary(
    tenantId: string,
    dateStr?: string,
    branchScope?: BranchScopeContext,
    branchId?: string
  ): Promise<DailyCollectionSummary> {
    const scope = resolveEffectiveBranchScope(branchScope);
    const paymentBranchWhere = applyBranchFilter('branchId', branchId, scope);
    const targetDate = dateStr ? new Date(dateStr) : new Date();
    const startOfDay = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate(), 0, 0, 0);
    const endOfDay = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate(), 23, 59, 59, 999);

    const payments = await prisma.paymentTransaction.findMany({
      where: {
        tenantId,
        ...paymentBranchWhere,
        paidAt: {
          gte: startOfDay,
          lte: endOfDay,
        },
        status: { in: [PaymentStatus.COMPLETED, PaymentStatus.PARTIALLY_REFUNDED, PaymentStatus.REFUNDED] },
      },
    });

    const refundWhere: any = {
      tenantId,
      createdAt: {
        gte: startOfDay,
        lte: endOfDay,
      },
    };
    if (!scope.allBranches || branchId) {
      refundWhere.payment = paymentBranchWhere;
    }

    const refunds = await prisma.refundRecord.findMany({
      where: refundWhere,
    });

    const byMode: Record<string, number> = {
      CASH: 0,
      UPI: 0,
      CARD: 0,
      BANK_TRANSFER: 0,
      ONLINE: 0,
    };

    let totalCollected = 0;
    for (const p of payments) {
      const amt = Number(p.amount);
      totalCollected += amt;
      byMode[p.paymentMode] = (byMode[p.paymentMode] || 0) + amt;
    }

    let totalRefunded = 0;
    for (const r of refunds) {
      totalRefunded += Number(r.amount);
    }

    const netCollected = Math.round((totalCollected - totalRefunded) * 100) / 100;

    return {
      date: startOfDay.toISOString().slice(0, 10),
      totalCollected: Math.round(totalCollected * 100) / 100,
      byMode,
      transactionCount: payments.length,
      totalRefunded: Math.round(totalRefunded * 100) / 100,
      netCollected,
    };
  }
}
