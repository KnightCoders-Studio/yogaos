import { Injectable, NotFoundException } from '@nestjs/common';
import {
  prisma,
  BatchEnrollmentStatus,
  ClassRecordingStatus,
  LeadSource,
  PaymentStatus,
  PublicRegistrationStatus,
  ReconciliationStatus,
  RefundStatus,
  SessionAttendanceStatus,
  StudentStatus,
} from '@yogaos/database';
import type {
  OperationalNotificationItem,
  ReportsOverviewResponse,
  ReportsQuery,
} from '@yogaos/contracts';
import { buildCsv, computeNetCollected, roundMoney, sumMoney } from '../finance/finance.utils.js';
import { isLiveKitEgressConfigured } from '../engagement/engagement.utils.js';

@Injectable()
export class ReportsService {
  async getOverview(
    tenantId: string,
    query: ReportsQuery = {}
  ): Promise<ReportsOverviewResponse> {
    const org = await prisma.organization.findFirst({
      where: { id: tenantId, deletedAt: null },
      select: {
        id: true,
        currency: true,
        timezone: true,
        legalEntityName: true,
        isGstRegistered: true,
        gstin: true,
      },
    });
    if (!org) throw new NotFoundException('Organization not found.');

    const branchFilter = query.branchId ? { branchId: query.branchId } : {};
    const dateRange: any = {};
    if (query.dateFrom) dateRange.gte = new Date(`${query.dateFrom}T00:00:00.000Z`);
    if (query.dateTo) dateRange.lte = new Date(`${query.dateTo}T23:59:59.999Z`);
    const hasDates = Boolean(query.dateFrom || query.dateTo);

    const [
      activeStudents,
      newStudents,
      activeEnrollments,
      attendanceTotal,
      attendancePresent,
      batches,
      sessions,
      instructors,
      website,
      publicRegs,
      websiteLeads,
      payments,
      refunds,
      invoices,
      expenses,
      practiceAgg,
      recordings,
      badgesCount,
      gpsExceptionsOpen,
    ] = await Promise.all([
      prisma.student.count({
        where: {
          tenantId,
          deletedAt: null,
          status: StudentStatus.ACTIVE,
          ...(query.branchId ? { homeBranchId: query.branchId } : {}),
        },
      }),
      prisma.student.count({
        where: {
          tenantId,
          deletedAt: null,
          ...(query.branchId ? { homeBranchId: query.branchId } : {}),
          ...(hasDates ? { createdAt: dateRange } : {}),
        },
      }),
      prisma.batchEnrollment.findMany({
        where: { tenantId, status: BatchEnrollmentStatus.ACTIVE, ...branchFilter },
        select: { batchId: true },
      }),
      prisma.sessionAttendance.count({
        where: { tenantId, ...(hasDates ? { recordedAt: dateRange } : {}) },
      }),
      prisma.sessionAttendance.count({
        where: {
          tenantId,
          status: { in: [SessionAttendanceStatus.PRESENT, SessionAttendanceStatus.LATE] },
          ...(hasDates ? { recordedAt: dateRange } : {}),
        },
      }),
      prisma.classBatch.findMany({
        where: { tenantId, deletedAt: null, status: 'ACTIVE', ...branchFilter },
        select: { id: true, name: true, capacity: true, instructorId: true },
      }),
      prisma.classSessionInstance.findMany({
        where: {
          tenantId,
          ...branchFilter,
          ...(hasDates ? { startTimestamp: dateRange } : {}),
        },
        select: { status: true, instructorId: true },
      }),
      prisma.instructorProfile.findMany({
        where: { tenantId, isActive: true },
        select: { userId: true, displayName: true },
      }),
      prisma.studioWebsite.findUnique({
        where: { tenantId },
        select: { version: true, publishedAt: true, publishedConfig: true },
      }),
      prisma.publicBatchRegistration.findMany({
        where: {
          tenantId,
          ...branchFilter,
          ...(hasDates ? { createdAt: dateRange } : {}),
        },
        select: { registrationStatus: true, createdAt: true },
      }),
      prisma.lead.count({
        where: {
          tenantId,
          source: LeadSource.WEBSITE,
          ...branchFilter,
          ...(hasDates ? { createdAt: dateRange } : {}),
        },
      }),
      prisma.paymentTransaction.findMany({
        where: {
          tenantId,
          ...branchFilter,
          ...(hasDates ? { paidAt: dateRange } : {}),
        },
        select: { amount: true, status: true, reconciliationStatus: true },
      }),
      prisma.refundRecord.findMany({
        where: {
          tenantId,
          status: RefundStatus.COMPLETED,
          ...(hasDates ? { createdAt: dateRange } : {}),
        },
        select: { amount: true },
      }),
      prisma.taxInvoice.findMany({
        where: {
          tenantId,
          ...branchFilter,
          status: { in: ['ISSUED', 'PARTIALLY_PAID'] },
        },
        select: { totalAmount: true, amountPaid: true },
      }),
      prisma.instituteExpense.findMany({
        where: { tenantId },
        select: { amountMinor: true, expenseDate: true },
      }),
      prisma.studentPracticeLog.aggregate({
        where: { tenantId },
        _count: { id: true },
        _sum: { durationMinutes: true },
      }),
      prisma.classRecording.groupBy({
        by: ['status'],
        where: { tenantId, deletedAt: null },
        _count: { id: true },
      }),
      prisma.studentRewardAward.count({ where: { tenantId } }),
      prisma.locationCheckInLog.count({ where: { tenantId, isException: true } }),
    ]);

    // Student & batch counts
    const enrolledByBatch = new Map<string, number>();
    for (const e of activeEnrollments) {
      enrolledByBatch.set(e.batchId, (enrolledByBatch.get(e.batchId) ?? 0) + 1);
    }
    const totalCapacity = batches.reduce((acc, b) => acc + (b.capacity ?? 0), 0);
    const totalEnrolledInActiveBatches = batches.reduce(
      (acc, b) => acc + (enrolledByBatch.get(b.id) ?? 0),
      0
    );
    const assignedBatchesCount = batches.filter((b) => Boolean(b.instructorId)).length;

    const upcomingSessions = sessions.filter(
      (s) => s.status === 'SCHEDULED' || s.status === 'IN_PROGRESS'
    ).length;
    const completedSessions = sessions.filter((s) => s.status === 'COMPLETED').length;
    const cancelledSessions = sessions.filter((s) => s.status === 'CANCELLED').length;

    const teacherRows = instructors.map((inst) => ({
      instructorId: inst.userId,
      name: inst.displayName,
      assignedBatches: batches.filter((b) => b.instructorId === inst.userId).length,
      scheduledSessions: sessions.filter(
        (s) =>
          s.instructorId === inst.userId &&
          (s.status === 'SCHEDULED' || s.status === 'IN_PROGRESS')
      ).length,
      completedSessions: sessions.filter(
        (s) => s.instructorId === inst.userId && s.status === 'COMPLETED'
      ).length,
    }));

    // Website & registrations
    const totalRegs = publicRegs.length;
    const approvedEnrolled = publicRegs.filter(
      (r) => r.registrationStatus === PublicRegistrationStatus.APPROVED_ENROLLED
    ).length;
    const pendingApproval = publicRegs.filter(
      (r) => r.registrationStatus === PublicRegistrationStatus.PENDING_APPROVAL
    ).length;
    const pendingPayment = publicRegs.filter(
      (r) => r.registrationStatus === PublicRegistrationStatus.PENDING_PAYMENT
    ).length;
    const failedRegPayments = publicRegs.filter(
      (r) => r.registrationStatus === PublicRegistrationStatus.PAYMENT_FAILED
    ).length;

    // Finance
    const collected = payments.filter((p) =>
      (['COMPLETED', 'PARTIALLY_REFUNDED', 'REFUNDED'] as PaymentStatus[]).includes(p.status)
    );
    const grossCollections = sumMoney(collected.map((p) => Number(p.amount)));
    const totalRefunds = sumMoney(refunds.map((r) => Number(r.amount)));
    const netCollections = computeNetCollected(grossCollections, totalRefunds);
    const outstandingDues = sumMoney(
      invoices.map((inv) => Math.max(0, roundMoney(Number(inv.totalAmount) - Number(inv.amountPaid))))
    );
    const filteredExpenses = expenses.filter((e) => {
      if (query.dateFrom && e.expenseDate < query.dateFrom) return false;
      if (query.dateTo && e.expenseDate > query.dateTo) return false;
      return true;
    });
    const studioExpenses = sumMoney(filteredExpenses.map((e) => e.amountMinor / 100));

    const recMap = new Map(recordings.map((r) => [r.status, r._count.id]));
    const discrepancyCount = payments.filter(
      (p) => p.reconciliationStatus === ReconciliationStatus.DISCREPANCY
    ).length;

    const notifications: OperationalNotificationItem[] = [];
    const nowIso = new Date().toISOString();
    if (pendingApproval > 0) {
      notifications.push({
        id: 'pending-approvals',
        severity: 'WARNING',
        category: 'REGISTRATION',
        title: `${pendingApproval} registration${pendingApproval === 1 ? '' : 's'} awaiting Owner approval`,
        detail: 'Review and approve or reject waiting website registrations.',
        href: '/website/registrations',
        createdAt: nowIso,
      });
    }
    if (discrepancyCount > 0) {
      notifications.push({
        id: 'recon-discrepancy',
        severity: 'CRITICAL',
        category: 'PAYMENT',
        title: `${discrepancyCount} payment reconciliation discrepanc${discrepancyCount === 1 ? 'y' : 'ies'}`,
        detail: 'Inspect mismatched payment amounts in Unified Studio Finance.',
        href: '/finance',
        createdAt: nowIso,
      });
    }
    if (failedRegPayments > 0) {
      notifications.push({
        id: 'failed-payments',
        severity: 'WARNING',
        category: 'PAYMENT',
        title: `${failedRegPayments} failed website payment${failedRegPayments === 1 ? '' : 's'}`,
        detail: 'Review failed checkout attempts and follow up if needed.',
        href: '/website/registrations',
        createdAt: nowIso,
      });
    }
    if (gpsExceptionsOpen > 0) {
      notifications.push({
        id: 'gps-exceptions',
        severity: 'WARNING',
        category: 'ATTENDANCE',
        title: `${gpsExceptionsOpen} open GPS check-in exception${gpsExceptionsOpen === 1 ? '' : 's'}`,
        detail: 'Review and manually override flagged check-ins.',
        href: '/engagement',
        createdAt: nowIso,
      });
    }
    if (!website?.publishedConfig) {
      notifications.push({
        id: 'website-unpublished',
        severity: 'INFO',
        category: 'WEBSITE',
        title: 'Public studio website is not published yet',
        detail: 'Customize and publish your studio site from the Website Builder.',
        href: '/website',
        createdAt: nowIso,
      });
    }
    if (!org.legalEntityName || (org.isGstRegistered && !org.gstin)) {
      notifications.push({
        id: 'tax-incomplete',
        severity: 'INFO',
        category: 'SETUP',
        title: 'Studio legal/tax details incomplete',
        detail: 'Add your legal entity name and GSTIN (if registered) in Studio Settings.',
        href: '/settings',
        createdAt: nowIso,
      });
    }

    return {
      currency: org.currency,
      timezone: org.timezone,
      generatedAt: nowIso,
      students: {
        totalActive: activeStudents,
        newInPeriod: newStudents,
        activeEnrollments: activeEnrollments.length,
        attendanceRatePercent:
          attendanceTotal > 0 ? Math.round((attendancePresent / attendanceTotal) * 100) : 0,
        byBatch: batches.map((b) => ({
          batchId: b.id,
          batchName: b.name,
          studentCount: enrolledByBatch.get(b.id) ?? 0,
          capacity: b.capacity,
        })),
      },
      classes: {
        activeBatches: batches.length,
        upcomingSessions,
        completedSessions,
        cancelledSessions,
        occupancyPercent:
          totalCapacity > 0
            ? Math.min(100, Math.round((totalEnrolledInActiveBatches / totalCapacity) * 100))
            : 0,
        teacherCoveragePercent:
          batches.length > 0 ? Math.round((assignedBatchesCount / batches.length) * 100) : 0,
      },
      teachers: teacherRows,
      website: {
        isPublished: Boolean(website?.publishedConfig),
        version: website?.version ?? 0,
        publishedAt: website?.publishedAt ? website.publishedAt.toISOString() : null,
        totalRegistrations: totalRegs,
        approvedEnrolled,
        pendingApproval,
        pendingPayment,
        failedPayments: failedRegPayments,
        conversionRatePercent:
          totalRegs > 0 ? Math.round((approvedEnrolled / totalRegs) * 100) : 0,
        websiteInquiries: websiteLeads,
        trafficAnalyticsAvailable: false,
      },
      finance: {
        grossCollections,
        totalRefunds,
        netCollections,
        outstandingDues,
        studioExpenses,
      },
      engagement: {
        selfPracticeEntries: practiceAgg._count.id ?? 0,
        selfPracticeMinutes: practiceAgg._sum.durationMinutes ?? 0,
        readyRecordings: recMap.get(ClassRecordingStatus.READY) ?? 0,
        processingRecordings: recMap.get(ClassRecordingStatus.PROCESSING) ?? 0,
        failedRecordings: recMap.get(ClassRecordingStatus.FAILED) ?? 0,
        badgesAwarded: badgesCount,
        gpsExceptionsOpen,
      },
      externalProviders: {
        razorpayConfigured: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
        stripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY),
        livekitEgressConfigured: isLiveKitEgressConfigured(),
        emailConfigured: Boolean(process.env.SMTP_HOST || process.env.RESEND_API_KEY),
        smsConfigured: Boolean(process.env.SMS_API_KEY),
        whatsappConfigured: Boolean(process.env.WHATSAPP_API_TOKEN),
      },
      notifications,
    };
  }

  async exportOverviewCsv(tenantId: string, query: ReportsQuery = {}): Promise<string> {
    const r = await this.getOverview(tenantId, query);
    return buildCsv(
      ['Section', 'Metric', 'Value'],
      [
        ['Students', 'Active Students', r.students.totalActive],
        ['Students', 'Active Enrollments', r.students.activeEnrollments],
        ['Students', 'Attendance Rate (%)', r.students.attendanceRatePercent],
        ['Classes', 'Active Batches', r.classes.activeBatches],
        ['Classes', 'Upcoming Sessions', r.classes.upcomingSessions],
        ['Classes', 'Completed Sessions', r.classes.completedSessions],
        ['Classes', 'Cancelled Sessions', r.classes.cancelledSessions],
        ['Classes', 'Batch Occupancy (%)', r.classes.occupancyPercent],
        ['Classes', 'Teacher Coverage (%)', r.classes.teacherCoveragePercent],
        ['Website', 'Published', r.website.isPublished ? 'YES' : 'NO'],
        ['Website', 'Public Registrations', r.website.totalRegistrations],
        ['Website', 'Approved & Enrolled', r.website.approvedEnrolled],
        ['Website', 'Website Inquiries', r.website.websiteInquiries],
        ['Finance', `Gross Collections (${r.currency})`, r.finance.grossCollections],
        ['Finance', `Total Refunds (${r.currency})`, r.finance.totalRefunds],
        ['Finance', `Net Collections (${r.currency})`, r.finance.netCollections],
        ['Finance', `Outstanding Dues (${r.currency})`, r.finance.outstandingDues],
        ['Finance', `Studio Expenses (${r.currency})`, r.finance.studioExpenses],
        ['Engagement', 'Self-Practice Entries', r.engagement.selfPracticeEntries],
        ['Engagement', 'Self-Practice Minutes', r.engagement.selfPracticeMinutes],
        ['Engagement', 'Ready Recordings', r.engagement.readyRecordings],
        ['Engagement', 'Badges Awarded', r.engagement.badgesAwarded],
        ['Engagement', 'Open GPS Exceptions', r.engagement.gpsExceptionsOpen],
      ]
    );
  }
}
