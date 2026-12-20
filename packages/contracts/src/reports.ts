import { z } from 'zod';

export const ReportsQuerySchema = z.object({
  dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  branchId: z.string().uuid().optional(),
});
export type ReportsQuery = z.infer<typeof ReportsQuerySchema>;

export interface OperationalNotificationItem {
  id: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  category:
    | 'REGISTRATION'
    | 'PAYMENT'
    | 'ATTENDANCE'
    | 'WEBSITE'
    | 'ENGAGEMENT'
    | 'SETUP';
  title: string;
  detail: string;
  href: string;
  createdAt: string;
}

export interface ReportsOverviewResponse {
  currency: string;
  timezone: string;
  generatedAt: string;
  students: {
    totalActive: number;
    newInPeriod: number;
    activeEnrollments: number;
    attendanceRatePercent: number;
    byBatch: Array<{ batchId: string; batchName: string; studentCount: number; capacity: number | null }>;
  };
  classes: {
    activeBatches: number;
    upcomingSessions: number;
    completedSessions: number;
    cancelledSessions: number;
    occupancyPercent: number;
    teacherCoveragePercent: number;
  };
  teachers: Array<{
    instructorId: string;
    name: string;
    assignedBatches: number;
    scheduledSessions: number;
    completedSessions: number;
  }>;
  website: {
    isPublished: boolean;
    version: number;
    publishedAt: string | null;
    totalRegistrations: number;
    approvedEnrolled: number;
    pendingApproval: number;
    pendingPayment: number;
    failedPayments: number;
    conversionRatePercent: number;
    websiteInquiries: number;
    trafficAnalyticsAvailable: false;
  };
  finance: {
    grossCollections: number;
    totalRefunds: number;
    netCollections: number;
    outstandingDues: number;
    studioExpenses: number;
  };
  engagement: {
    selfPracticeEntries: number;
    selfPracticeMinutes: number;
    readyRecordings: number;
    processingRecordings: number;
    failedRecordings: number;
    badgesAwarded: number;
    gpsExceptionsOpen: number;
  };
  externalProviders: {
    razorpayConfigured: boolean;
    stripeConfigured: boolean;
    livekitEgressConfigured: boolean;
    emailConfigured: boolean;
    smsConfigured: boolean;
    whatsappConfigured: boolean;
  };
  notifications: OperationalNotificationItem[];
}
