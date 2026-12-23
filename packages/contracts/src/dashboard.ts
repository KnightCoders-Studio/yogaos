import { z } from 'zod';

export const IntegrationConnectionStatusEnum = z.enum([
  'SANDBOX_CONFIGURED',
  'LIVE_CONFIGURED',
  'UNCONFIGURED',
]);
export type IntegrationConnectionStatus = z.infer<typeof IntegrationConnectionStatusEnum>;

export const DashboardOperationsQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
});
export type DashboardOperationsQuery = z.infer<typeof DashboardOperationsQuerySchema>;

export const DashboardSessionOverviewSchema = z.object({
  id: z.string().uuid(),
  classTemplateName: z.string(),
  batchName: z.string().optional(),
  branchId: z.string().uuid(),
  branchName: z.string(),
  roomId: z.string().uuid().nullable(),
  roomName: z.string(),
  instructorId: z.string().uuid(),
  instructorName: z.string(),
  startTime: z.string(),
  endTime: z.string(),
  /** Students of the batch plus single bookings, each counted once */
  studentsCount: z.number().int(),
  presentCount: z.number().int(),
  bookedCount: z.number(),
  attendedCount: z.number(),
  status: z.string(),
});
export type DashboardSessionOverview = z.infer<typeof DashboardSessionOverviewSchema>;

export const DashboardAttendanceSummarySchema = z.object({
  totalScheduledToday: z.number(),
  totalBooked: z.number(),
  totalAttended: z.number(),
  totalNoShow: z.number(),
  totalLateCancel: z.number(),
  attendanceRatePercentage: z.number(),
});
export type DashboardAttendanceSummary = z.infer<typeof DashboardAttendanceSummarySchema>;

export const DashboardFinancialSummarySchema = z.object({
  totalCollectedToday: z.number(),
  totalCollectedMonth: z.number(),
  totalOverdueAmount: z.number(),
  overdueInvoicesCount: z.number(),
  pendingInvoicesCount: z.number(),
});
export type DashboardFinancialSummary = z.infer<typeof DashboardFinancialSummarySchema>;

export const DashboardLeadPipelineSchema = z.object({
  totalLeads: z.number(),
  newLeads: z.number(),
  contactedLeads: z.number(),
  trialBookedLeads: z.number(),
  convertedLeads: z.number(),
  lostLeads: z.number(),
  conversionRatePercentage: z.number(),
});
export type DashboardLeadPipeline = z.infer<typeof DashboardLeadPipelineSchema>;

export const DashboardGatewayStatusSchema = z.object({
  provider: z.string(),
  status: IntegrationConnectionStatusEnum,
  isEnabled: z.boolean(),
  mode: z.string().optional(),
});
export type DashboardGatewayStatus = z.infer<typeof DashboardGatewayStatusSchema>;

export const DashboardFailedReminderItemSchema = z.object({
  id: z.string().uuid(),
  reminderType: z.string(),
  channel: z.string(),
  deliveryStatus: z.string(),
  recipientContact: z.string(),
  lastError: z.string().optional().nullable(),
  createdAt: z.string(),
  retryCount: z.number(),
});
export type DashboardFailedReminderItem = z.infer<typeof DashboardFailedReminderItemSchema>;

export const DashboardNotificationsSummarySchema = z.object({
  totalReminders: z.number(),
  pendingCount: z.number(),
  sentCount: z.number(),
  deliveredCount: z.number(),
  failedCount: z.number(),
  failedReminders: z.array(DashboardFailedReminderItemSchema),
});
export type DashboardNotificationsSummary = z.infer<typeof DashboardNotificationsSummarySchema>;

export const DashboardIntegrationsSummarySchema = z.object({
  gateways: z.array(DashboardGatewayStatusSchema),
  webhookExceptionsCount: z.number(),
  notifications: DashboardNotificationsSummarySchema,
  workerStatus: z.enum(['HEALTHY', 'DEGRADED', 'INACTIVE']),
});
export type DashboardIntegrationsSummary = z.infer<typeof DashboardIntegrationsSummarySchema>;

export const DashboardOperationsDataSchema = z.object({
  generatedAt: z.string(),
  tenantId: z.string().uuid(),
  branchId: z.string().uuid().optional().nullable(),
  todaySessions: z.array(DashboardSessionOverviewSchema),
  attendanceSummary: DashboardAttendanceSummarySchema,
  financialSummary: DashboardFinancialSummarySchema.optional().nullable(), // Nullable for restricted roles (e.g. Receptionist)
  leadPipeline: DashboardLeadPipelineSchema,
  integrations: DashboardIntegrationsSummarySchema,
});
export type DashboardOperationsData = z.infer<typeof DashboardOperationsDataSchema>;

export const DashboardAnalyticsQuerySchema = z.object({
  range: z.enum(['7d', 'month', '6m', '12m']).default('month'),
  branchId: z.string().uuid().optional(),
});
export type DashboardAnalyticsQuery = z.infer<typeof DashboardAnalyticsQuerySchema>;

export interface DashboardAnalyticsTotals {
  /** Fees after refunds plus paid shop orders. Null when the user may not see money. */
  moneyIn: number | null;
  /** Salary paid plus expenses. Null for one branch too, as these are recorded for the whole studio. */
  moneyOut: number | null;
  newStudents: number;
  present: number;
  absent: number;
}
export interface DashboardAnalytics {
  range: DashboardAnalyticsQuery['range'];
  /** First and last studio day of the range (YYYY-MM-DD) */
  from: string;
  to: string;
  currency: string;
  activeStudents: number;
  totals: DashboardAnalyticsTotals;
  /** The same number of days or months just before, up to the same day */
  previous: DashboardAnalyticsTotals;
  /** One entry per day (YYYY-MM-DD) or month (YYYY-MM) */
  buckets: Array<DashboardAnalyticsTotals & { key: string }>;
  sources: Array<{ key: 'CLASSES' | 'YTTC' | 'SHOP' | 'OTHER'; amount: number }> | null;
  classes: Array<{ key: string; name: string; present: number; absent: number }>;
  leads: Array<{ status: string; count: number }>;
}
