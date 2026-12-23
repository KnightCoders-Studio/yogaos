import { z } from 'zod';

export const FinanceQuerySchema = z.object({
  dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  branchId: z.string().uuid().optional(),
});
export type FinanceQuery = z.infer<typeof FinanceQuerySchema>;

export const RecordOfflinePaymentSchema = z.object({
  studentId: z.string().uuid(),
  branchId: z.string().uuid().optional(),
  invoiceId: z.string().uuid().optional(),
  amount: z.number().positive('Amount must be greater than 0'),
  paymentMode: z.enum(['CASH', 'UPI', 'CARD', 'BANK_TRANSFER']),
  utrReference: z.string().trim().max(120).optional().or(z.literal('')),
  notes: z.string().trim().max(600).optional().or(z.literal('')),
  idempotencyKey: z.string().trim().min(8).max(120),
});
export type RecordOfflinePaymentRequest = z.infer<typeof RecordOfflinePaymentSchema>;

export interface FinanceSummaryTotals {
  currency: string;
  grossCollections: number;
  totalRefunds: number;
  netCollectedRevenue: number;
  pendingPaymentsAmount: number;
  pendingPaymentsCount: number;
  failedPaymentsAmount: number;
  failedPaymentsCount: number;
  outstandingDuesAmount: number;
  teacherPayoutsPaid: number;
  teacherPayoutsPending: number;
  studioExpensesTotal: number;
  /** Paid shop sales; not part of the fee collections above. */
  storeSalesTotal: number;
  netOperatingCashPosition: number;
  taxConfigComplete: boolean;
  isGstRegistered: boolean;
  gstin: string | null;
}

export interface FinanceBreakdownItem {
  key: string;
  label: string;
  amount: number;
  count: number;
}

export interface FinanceTimeSeriesPoint {
  period: string;
  gross: number;
  refunds: number;
  net: number;
}

export interface FinanceAttentionItem {
  id: string;
  type: 'PENDING_PAYMENT' | 'FAILED_PAYMENT' | 'DISCREPANCY' | 'OVERDUE_INVOICE' | 'PENDING_PAYOUT';
  title: string;
  subtitle: string;
  amount: number;
  currency: string;
  createdAt: string;
}

export interface FinanceTransactionRow {
  id: string;
  receiptNumber: string | null;
  studentId: string;
  studentName: string;
  branchName: string;
  amount: number;
  refundedAmount: number;
  currency: string;
  paymentMode: string;
  status: string;
  gatewayProvider: string | null;
  gatewayOrderId: string | null;
  gatewayPaymentId: string | null;
  reconciliationStatus: string;
  isSandbox: boolean;
  paidAt: string;
}

export interface FinanceStudentDueRow {
  studentId: string;
  studentName: string;
  mobilePhone: string;
  branchName: string;
  /** Set for a class fee; null for an invoice */
  batchId: string | null;
  batchName: string | null;
  invoiceId?: string;
  expectedFee: number;
  paidAmount: number;
  balanceDue: number;
  currency: string;
  status: 'PAID' | 'PARTIALLY_PAID' | 'PENDING' | 'OVERDUE';
  source: 'INVOICE' | 'BATCH_ENROLLMENT';
}

export interface FinanceDashboardResponse {
  totals: FinanceSummaryTotals;
  byBranch: FinanceBreakdownItem[];
  byPaymentMethod: FinanceBreakdownItem[];
  byBatch: FinanceBreakdownItem[];
  expensesByCategory: FinanceBreakdownItem[];
  timeSeries: FinanceTimeSeriesPoint[];
  recentTransactions: FinanceTransactionRow[];
  studentDues: FinanceStudentDueRow[];
  attentionItems: FinanceAttentionItem[];
  generatedAt: string;
}
