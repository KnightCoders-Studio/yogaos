import { prisma, NotificationDeliveryStatus } from '@yogaos/database';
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

      logger.info('Billing automation cycle completed successfully');
    } catch (err: any) {
      logger.error({ err }, 'Error during billing automation cycle');
    }
  }
}
