import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { prisma } from '@yogaos/database';
import { ATTENDANCE_GRACE_MS } from '../../common/security/class-pass-policy.js';
import { BatchesService } from './batches.service.js';
import { SessionAttendanceService } from './session-attendance.service.js';
import { LeaderboardService } from './leaderboard.service.js';
import { studioCalendarDate } from './timezone.util.js';

@Injectable()
export class ClassScheduleMaintenance implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(ClassScheduleMaintenance.name);
  private timers: NodeJS.Timeout[] = [];

  constructor(private readonly batches: BatchesService, private readonly attendance?: SessionAttendanceService, private readonly leaderboard?: LeaderboardService) {}

  onApplicationBootstrap() {
    if (process.env.NODE_ENV === 'test') return;
    this.schedule(() => this.publishUpcomingSessions(), 60 * 60 * 1000);
    this.schedule(async () => this.leaderboard?.awardPrizes(), 60 * 60 * 1000);
    this.schedule(() => this.finalizeNoShows(), 5 * 60 * 1000);
    this.schedule(async () => this.attendance?.settleOnlineClasses(new Date()), 15 * 1000);
  }

  onApplicationShutdown() {
    for (const timer of this.timers) clearInterval(timer);
  }

  private schedule(action: () => Promise<unknown>, interval: number) {
    let running = false;
    const run = async () => {
      if (running) return;
      running = true;
      try {
        await action();
      } catch (error) {
        this.logger.error('Class schedule maintenance failed', error);
      } finally {
        running = false;
      }
    };
    void run();
    const timer = setInterval(() => void run(), interval);
    timer.unref();
    this.timers.push(timer);
  }

  async publishUpcomingSessions(now = new Date()) {
    let cursor: string | undefined;
    for (;;) {
      const batches = await prisma.classBatch.findMany({
        where: {
          deletedAt: null,
          OR: [
            { batchModelVersion: 1, status: 'ACTIVE', scheduleType: 'RECURRING_WEEKLY' },
            { batchModelVersion: 2, status: 'PUBLISHED' },
          ],
          branch: { isActive: true, deletedAt: null },
          organization: { deletedAt: null },
          AND: [
            { OR: [{ endDate: null }, { endDate: { gte: new Date(now.getTime() - 86400000) } }] },
            ...(cursor ? [{ id: { gt: cursor } }] : []),
          ],
        },
        select: { id: true, tenantId: true, organization: { select: { timezone: true } } },
        orderBy: { id: 'asc' },
        take: 50,
      });
      for (const batch of batches) {
        const horizon = studioCalendarDate(now, batch.organization.timezone);
        horizon.setUTCDate(horizon.getUTCDate() + 30);
        try {
          await this.batches.generateBatchSessionsInternal(batch.tenantId, batch.id, horizon, now);
        } catch (error) {
          this.logger.error(`Could not publish sessions for batch ${batch.id}`, error);
        }
      }
      if (batches.length < 50) return;
      cursor = batches[batches.length - 1].id;
    }
  }

  async finalizeNoShows(now = new Date()) {
    return prisma.booking.updateMany({
      where: {
        status: 'BOOKED',
        session: {
          status: { not: 'CANCELLED' },
          endTimestamp: { lte: new Date(now.getTime() - ATTENDANCE_GRACE_MS) },
          organization: { deletedAt: null },
        },
      },
      data: { status: 'NO_SHOW' },
    });
  }
}
