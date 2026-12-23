import { z } from 'zod';

export const REPORT_KEYS = ['students', 'attendance', 'classes', 'yttc', 'enquiries', 'payments', 'fees-due', 'expenses', 'salary', 'teachers', 'shop-orders', 'stock'] as const;
export type ReportKey = (typeof REPORT_KEYS)[number];

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => !Number.isNaN(Date.parse(d)), 'Choose a valid date');
export const ReportsQuerySchema = z.object({
  dateFrom: day.optional(),
  dateTo: day.optional(),
  branchId: z.string().uuid().optional(),
}).refine((q) => !q.dateFrom || !q.dateTo || q.dateFrom <= q.dateTo, 'The end date is before the start date');
export type ReportsQuery = z.infer<typeof ReportsQuerySchema>;

export interface OperationalNotificationItem {
  id: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  title: string;
  detail: string;
  href: string;
}

/** One report: a few key figures and the number of lines its CSV file has. */
export interface ReportCard {
  key: ReportKey;
  /** Whether the dates of the filter apply; the others show how things stand today. */
  period: boolean;
  stats: Array<{ label: string; value: number; kind: 'count' | 'money' | 'percent' | 'hours' }>;
  rows: number;
}

/** Reports the user may not see, or that do not exist for a single branch, are left out. */
export interface ReportsOverviewResponse {
  currency: string;
  cards: ReportCard[];
  notifications: OperationalNotificationItem[];
}
