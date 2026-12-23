import { Injectable } from '@nestjs/common';
import { prisma, PaymentGatewayProvider, UserRole } from '@yogaos/database';
import {
  DashboardOperationsQuery,
  DashboardOperationsData,
  IntegrationConnectionStatus,
} from '@yogaos/contracts';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
import {
  extractUserBranchScope,
  applyBranchFilter,
  resolveEffectiveBranchScope,
} from '../../common/utils/branch-scope.util.js';

@Injectable()
export class DashboardService {
  async getOperationsData(
    tenantId: string,
    query: DashboardOperationsQuery,
    user: AuthenticatedUser
  ): Promise<DashboardOperationsData> {
    const now = new Date();
    const branchScope = resolveEffectiveBranchScope(extractUserBranchScope(user));
    const sessionBranchFilter = applyBranchFilter('branchId', query.branchId, branchScope);
    const homeBranchFilter = applyBranchFilter('homeBranchId', query.branchId, branchScope);
    
    // Determine time range
    const startOfDay = query.startDate
      ? new Date(query.startDate)
      : new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    const endOfDay = query.endDate
      ? new Date(query.endDate)
      : new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);

    // Role checks
    const activeRole = user.activeRole;
    const isOwnerOrManager = activeRole === UserRole.OWNER || activeRole === UserRole.MANAGER;
    const isInstructor = activeRole === UserRole.INSTRUCTOR;

    // 1. Sessions query
    const sessionWhere: any = {
      tenantId,
      ...sessionBranchFilter,
      startTimestamp: {
        gte: startOfDay,
        lte: endOfDay,
      },
    };

    if (isInstructor && !isOwnerOrManager) {
      sessionWhere.instructorId = user.id;
    }

    const reminderBranchWhere =
      !branchScope.allBranches || query.branchId
        ? { student: { deletedAt: null, ...homeBranchFilter } }
        : {};

    const [
      sessions,
      leadCounts,
      gatewayConfigs,
      failedWebhookCount,
      reminderStats,
      failedReminders,
    ] = await Promise.all([
      // Sessions for the day
      prisma.classSessionInstance.findMany({
        where: sessionWhere,
        orderBy: { startTimestamp: 'asc' },
        include: {
          classType: { select: { name: true } },
          batch: { select: { name: true, enrollments: { where: { status: 'ACTIVE' }, select: { studentId: true } } } },
          sessionAttendances: { where: { status: { in: ['PRESENT', 'LATE'] } }, select: { studentId: true } },
          branch: { select: { id: true, name: true } },
          room: { select: { id: true, name: true } },
          instructor: { select: { id: true, fullName: true } },
          bookings: {
            select: {
              id: true,
              status: true,
              studentId: true,
            },
          },
        },
      }),

      // Lead breakdown by status
      prisma.lead.groupBy({
        by: ['status'],
        where: { tenantId, ...sessionBranchFilter },
        _count: { _all: true },
      }),

      // Gateway configurations
      prisma.paymentGatewayConfig.findMany({
        where: { tenantId },
      }),

      // Failed webhooks
      prisma.webhookEvent.count({
        where: { tenantId, status: 'FAILED' },
      }),

      // Billing reminder stats
      prisma.billingReminder.groupBy({
        by: ['status'],
        where: { tenantId, ...reminderBranchWhere },
        _count: { _all: true },
      }),

      // Recent failed reminders for actionable retry
      prisma.billingReminder.findMany({
        where: { tenantId, status: 'FAILED', ...reminderBranchWhere },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ]);

    // Financial calculations (strictly restricted to OWNER and MANAGER)
    let financialSummary = null;
    if (isOwnerOrManager) {
      const [todayPayments, monthPayments, overdueInvoices, pendingInvoicesCount] =
        await Promise.all([
          prisma.paymentTransaction.aggregate({
            _sum: { amount: true },
            where: {
              tenantId,
              status: 'COMPLETED',
              paidAt: { gte: startOfDay, lte: endOfDay },
              ...sessionBranchFilter,
            },
          }),
          prisma.paymentTransaction.aggregate({
            _sum: { amount: true },
            where: {
              tenantId,
              status: 'COMPLETED',
              paidAt: { gte: startOfMonth, lte: endOfMonth },
              ...sessionBranchFilter,
            },
          }),
          prisma.taxInvoice.aggregate({
            _sum: { balanceDue: true },
            _count: { _all: true },
            where: {
              tenantId,
              status: { in: ['ISSUED', 'PARTIALLY_PAID'] },
              dueDate: { lt: now },
              ...sessionBranchFilter,
            },
          }),
          prisma.taxInvoice.count({
            where: {
              tenantId,
              status: { in: ['ISSUED', 'PARTIALLY_PAID'] },
              ...sessionBranchFilter,
            },
          }),
        ]);

      financialSummary = {
        totalCollectedToday: Number(todayPayments._sum.amount ?? 0),
        totalCollectedMonth: Number(monthPayments._sum.amount ?? 0),
        totalOverdueAmount: Number(overdueInvoices._sum.balanceDue ?? 0),
        overdueInvoicesCount: overdueInvoices._count._all,
        pendingInvoicesCount,
      };
    }

    // Process Sessions
    let totalScheduledToday = sessions.length;
    let totalBooked = 0;
    let totalAttended = 0;
    let totalNoShow = 0;
    let totalLateCancel = 0;

    const todaySessions = sessions.map((s: any) => {
      const activeBookings = s.bookings.filter(
        (b: any) => b.status !== 'CANCELLED'
      );
      const bookedCount = activeBookings.length;
      totalBooked += bookedCount;

      const attendedInSession = s.bookings.filter(
        (b: any) => b.status === 'ATTENDED'
      ).length;
      totalAttended += attendedInSession;

      const noShowInSession = s.bookings.filter(
        (b: any) => b.status === 'NO_SHOW'
      ).length;
      totalNoShow += noShowInSession;

      const lateCancelInSession = s.bookings.filter(
        (b: any) => b.status === 'LATE_CANCEL'
      ).length;
      totalLateCancel += lateCancelInSession;

      return {
        id: s.id,
        classTemplateName: s.classType?.name ?? s.batch?.name ?? 'Yoga Class',
        batchName: s.batch?.name,
        branchId: s.branch.id,
        branchName: s.branch.name,
        roomId: s.room?.id ?? null,
        roomName: s.room?.name ?? 'Studio',
        instructorId: s.instructor.id,
        instructorName: s.instructor.fullName,
        startTime: s.startTimestamp.toISOString(),
        endTime: s.endTimestamp.toISOString(),
        capacity: s.capacity,
        studentsCount: new Set([...activeBookings, ...(s.batch?.enrollments ?? [])].map((r: any) => r.studentId)).size,
        presentCount: s.sessionAttendances.length,
        bookedCount,
        attendedCount: attendedInSession,
        status: s.status,
      };
    });

    const attendanceRatePercentage =
      totalBooked > 0 ? Math.round((totalAttended / totalBooked) * 100) : 0;

    // Process Leads
    const leadMap: Record<string, number> = {};
    let totalLeads = 0;
    leadCounts.forEach((l: any) => {
      leadMap[l.status] = l._count._all;
      totalLeads += l._count._all;
    });

    const convertedLeads = leadMap['CONVERTED'] || 0;
    const leadPipeline = {
      totalLeads,
      newLeads: leadMap['NEW'] || 0,
      contactedLeads: leadMap['CONTACTED'] || 0,
      trialBookedLeads: leadMap['TRIAL_BOOKED'] || 0,
      convertedLeads,
      lostLeads: leadMap['LOST'] || 0,
      conversionRatePercentage:
        totalLeads > 0 ? Math.round((convertedLeads / totalLeads) * 100) : 0,
    };

    // Process Integrations Health
    // Never falsely claim LIVE without credentials
    const gateways = [PaymentGatewayProvider.RAZORPAY, PaymentGatewayProvider.STRIPE].map((provider: any) => {
      const cfg = gatewayConfigs.find((c: any) => c.provider === provider);
      let status: IntegrationConnectionStatus = 'UNCONFIGURED';
      let isEnabled = false;

      if (cfg && cfg.isEnabled) {
        isEnabled = true;
        if (cfg.apiKey && cfg.apiKey.trim().length > 0) {
          status = cfg.isTestMode ? 'SANDBOX_CONFIGURED' : 'LIVE_CONFIGURED';
        }
      }

      return {
        provider,
        status,
        isEnabled,
        mode: cfg?.isTestMode ? 'test' : 'live',
      };
    });

    // Reminders
    let totalReminders = 0;
    let pendingReminders = 0;
    let sentReminders = 0;
    let deliveredReminders = 0;
    let failedRemindersCount = 0;

    reminderStats.forEach((r: any) => {
      totalReminders += r._count._all;
      if (r.status === 'PENDING') pendingReminders = r._count._all;
      if (r.status === 'SENT') sentReminders = r._count._all;
      if (r.status === 'DELIVERED') deliveredReminders = r._count._all;
      if (r.status === 'FAILED') failedRemindersCount = r._count._all;
    });

    return {
      generatedAt: now.toISOString(),
      tenantId,
      branchId: query.branchId ?? null,
      todaySessions,
      attendanceSummary: {
        totalScheduledToday,
        totalBooked,
        totalAttended,
        totalNoShow,
        totalLateCancel,
        attendanceRatePercentage,
      },
      financialSummary,
      leadPipeline,
      integrations: {
        gateways,
        webhookExceptionsCount: failedWebhookCount,
        notifications: {
          totalReminders,
          pendingCount: pendingReminders,
          sentCount: sentReminders,
          deliveredCount: deliveredReminders,
          failedCount: failedRemindersCount,
          failedReminders: failedReminders.map((f: any) => {
            const meta = (f.metadata as Record<string, any>) || {};
            return {
              id: f.id,
              reminderType: f.reminderType,
              channel: f.channel,
              deliveryStatus: f.status,
              recipientContact: f.recipient,
              lastError: f.failureReason,
              createdAt: f.createdAt.toISOString(),
              retryCount: meta.retryCount || 0,
            };
          }),
        },
        workerStatus: 'HEALTHY',
      },
    };
  }
}
