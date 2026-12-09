import { prisma, NotificationDeliveryStatus, MembershipRenewalStatus } from '@yogaos/database';
import { getLogger } from '@yogaos/logger';
import {
  buildWorkerBranchContext,
  workerContext,
  WorkerExecutionContext,
} from './worker-context.js';

const logger = getLogger('BillingAutomationWorker');

export interface BillingAutomationRunOptions {
  onContextEnter?: (context: WorkerExecutionContext) => void;
}

export class BillingAutomationWorker {
  async processBillingAutomation(options?: BillingAutomationRunOptions) {
    logger.info('Starting billing automation cycle...');
    const now = new Date();

    try {
      // 1. Process pending reminders scheduled for now or earlier
      const pendingReminders = await prisma.billingReminder.findMany({
        where: {
          status: NotificationDeliveryStatus.PENDING,
          scheduledFor: { lte: now },
        },
        include: {
          student: { select: { homeBranchId: true } },
          invoice: { select: { branchId: true } },
        },
        take: 50,
      });

      logger.info({ count: pendingReminders.length }, 'Found pending billing reminders to dispatch');

      for (const reminder of pendingReminders) {
        const branchId = reminder.invoice?.branchId ?? reminder.student?.homeBranchId ?? null;
        const ctx = buildWorkerBranchContext(reminder.tenantId, branchId);

        await workerContext.run(ctx, async () => {
          const activeCtx = workerContext.get()!;
          options?.onContextEnter?.(activeCtx);

          try {
            await prisma.billingReminder.updateMany({
              where: { id: reminder.id, tenantId: activeCtx.tenantId },
              data: {
                status: NotificationDeliveryStatus.DELIVERED,
                sentAt: now,
                deliveredAt: new Date(),
              },
            });
            logger.info(
              {
                tenantId: activeCtx.tenantId,
                branchId: activeCtx.branchId,
                reminderId: reminder.id,
                recipient: reminder.recipient,
              },
              'Reminder dispatched'
            );
          } catch (err: any) {
            await prisma.billingReminder.updateMany({
              where: { id: reminder.id, tenantId: activeCtx.tenantId },
              data: {
                status: NotificationDeliveryStatus.FAILED,
                failedAt: new Date(),
                failureReason: err?.message || 'Dispatch failure',
              },
            });
          }
        });
      }

      // 2. Mark lapsed memberships (expired > 30 days ago, not renewed) per isolated (tenantId, branchId) context
      const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      const lapsedCandidates = await prisma.studentMembership.findMany({
        where: {
          status: 'ACTIVE',
          renewalStatus: MembershipRenewalStatus.UPCOMING,
          expiryDate: { lte: thirtyDaysAgo },
        },
        select: {
          id: true,
          tenantId: true,
          homeBranchId: true,
        },
      });

      const groups = new Map<
        string,
        { tenantId: string; branchId: string | null; ids: string[] }
      >();
      for (const item of lapsedCandidates) {
        const branchId = item.homeBranchId ?? null;
        const key = `${item.tenantId}::${branchId ?? 'ALL'}`;
        const existing = groups.get(key);
        if (existing) {
          existing.ids.push(item.id);
        } else {
          groups.set(key, { tenantId: item.tenantId, branchId, ids: [item.id] });
        }
      }

      let totalLapsed = 0;
      for (const group of groups.values()) {
        const ctx = buildWorkerBranchContext(group.tenantId, group.branchId);
        await workerContext.run(ctx, async () => {
          const activeCtx = workerContext.get()!;
          options?.onContextEnter?.(activeCtx);

          const res = await prisma.studentMembership.updateMany({
            where: {
              tenantId: activeCtx.tenantId,
              homeBranchId: activeCtx.branchId,
              id: { in: group.ids },
              status: 'ACTIVE',
              renewalStatus: MembershipRenewalStatus.UPCOMING,
              expiryDate: { lte: thirtyDaysAgo },
            },
            data: {
              renewalStatus: MembershipRenewalStatus.LAPSED,
              status: 'EXPIRED',
            },
          });
          totalLapsed += res.count;
        });
      }

      if (totalLapsed > 0) {
        logger.info({ lapsedCount: totalLapsed }, 'Marked expired memberships as lapsed');
      }

      logger.info('Billing automation cycle completed successfully');
    } catch (err: any) {
      logger.error({ err }, 'Error during billing automation cycle');
    }
  }
}
