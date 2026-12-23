import { z } from 'zod';
import { PaymentModeEnum } from './billing.js';

export const InstructorPayModelEnum = z.enum([
  'PER_SESSION',
  'HOURLY',
  'FIXED_MONTHLY',
]);
export type InstructorPayModelType = z.infer<typeof InstructorPayModelEnum>;

export const PayrollStatusEnum = z.enum([
  'DRAFT',
  'APPROVED',
  'PAID',
  'CANCELLED',
]);
export type PayrollStatusType = z.infer<typeof PayrollStatusEnum>;

export const UpdateInstructorCompensationSchema = z.object({
  payModel: InstructorPayModelEnum,
  hourlyRate: z.coerce.number<number>().min(0).optional().nullable(),
  perSessionRate: z.coerce.number<number>().min(0).optional().nullable(),
  monthlySalary: z.coerce.number<number>().min(0).optional().nullable(),
  bankAccountHint: z.string().max(120).optional().nullable(),
});
export type UpdateInstructorCompensationRequest = z.input<
  typeof UpdateInstructorCompensationSchema
>;

export const TeacherPayoutDetailsSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  instructorId: z.string().uuid(),
  instructorName: z.string(),
  instructorEmail: z.string(),
  payModelSnapshot: InstructorPayModelEnum,
  rateSnapshot: z.number(),
  periodStart: z.string(),
  periodEnd: z.string(),
  sessionsCount: z.number().int(),
  totalHours: z.number(),
  baseAmount: z.number(),
  bonusAmount: z.number(),
  deductionAmount: z.number(),
  netAmount: z.number(),
  status: PayrollStatusEnum,
  paymentMode: PaymentModeEnum.nullable(),
  payoutReference: z.string().nullable(),
  paidAt: z.string().nullable(),
  notes: z.string().nullable(),
  createdAt: z.string(),
});
export type TeacherPayoutDetails = z.infer<typeof TeacherPayoutDetailsSchema>;

export const InstructorCompensationRowSchema = z.object({
  instructorId: z.string().uuid(),
  fullName: z.string(),
  email: z.string(),
  role: z.string(),
  payModel: InstructorPayModelEnum,
  hourlyRate: z.number().nullable(),
  perSessionRate: z.number().nullable(),
  monthlySalary: z.number().nullable(),
  bankAccountHint: z.string().nullable(),
  periodSessionsCount: z.number().int(),
  periodCompletedSessions: z.number().int(),
  /** Hours of the classes that are paid */
  periodTotalHours: z.number(),
  lateClasses: z.number().int(),
  absentClasses: z.number().int(),
  leaveClasses: z.number().int(),
  unmarkedClasses: z.number().int(),
  /** Already taken off estimatedPayAmount */
  attendanceCut: z.number(),
  estimatedPayAmount: z.number(),
  paidThisPeriodAmount: z.number(),
  /** Still to pay: the unpaid payslip, or the estimate while there is no payslip */
  pendingPayoutAmount: z.number(),
  /** Payslip of this period (one per teacher), null when none was made yet */
  payslip: TeacherPayoutDetailsSchema.nullable(),
});
export type InstructorCompensationRow = z.infer<
  typeof InstructorCompensationRowSchema
>;

export const CreateTeacherPayoutSchema = z.object({
  instructorId: z.string().uuid(),
  periodStart: z.string().datetime(),
  periodEnd: z.string().datetime(),
  bonusAmount: z.coerce.number<number>().min(0).default(0),
  deductionAmount: z.coerce.number<number>().min(0).default(0),
  notes: z.string().max(500).optional().nullable(),
});
export type CreateTeacherPayoutRequest = z.input<typeof CreateTeacherPayoutSchema>;

export const MarkTeacherPayoutPaidSchema = z.object({
  paymentMode: PaymentModeEnum,
  payoutReference: z.string().max(120).optional().nullable(),
  notes: z.string().max(500).optional().nullable(),
});
export type MarkTeacherPayoutPaidRequest = z.input<typeof MarkTeacherPayoutPaidSchema>;

export const StudentFeeLedgerRowSchema = z.object({
  studentId: z.string().uuid(),
  fullName: z.string(),
  mobilePhone: z.string(),
  email: z.string().nullable(),
  branchName: z.string(),
  activePlanName: z.string().nullable(),
  membershipStatus: z.string().nullable(),
  totalInvoiced: z.number(),
  totalPaid: z.number(),
  pendingDue: z.number(),
  unpaidInvoicesCount: z.number().int(),
  lastPaymentAt: z.string().nullable(),
  lastPaymentMode: z.string().nullable(),
  openInvoices: z.array(
    z.object({
      id: z.string().uuid(),
      invoiceNumber: z.string(),
      issueDate: z.string(),
      dueDate: z.string().nullable(),
      totalAmount: z.number(),
      amountPaid: z.number(),
      balanceDue: z.number(),
      status: z.string(),
    })
  ),
});
export type StudentFeeLedgerRow = z.infer<typeof StudentFeeLedgerRowSchema>;

export const CreateStudentFeeChallanSchema = z.object({
  studentId: z.string().uuid(),
  title: z.string().min(2).max(200),
  amount: z.coerce.number<number>().positive('Fee amount must be greater than zero'),
  dueDate: z.string().optional().nullable(),
  notes: z.string().max(500).optional().nullable(),
});
export type CreateStudentFeeChallanRequest = z.input<
  typeof CreateStudentFeeChallanSchema
>;

export const CollectStudentFeeSchema = z.object({
  studentId: z.string().uuid(),
  invoiceId: z.string().uuid().optional().nullable(),
  amount: z.coerce.number<number>().positive('Payment amount must be positive'),
  paymentMode: PaymentModeEnum,
  utrReference: z.string().max(120).optional().nullable(),
  notes: z.string().max(500).optional().nullable(),
});
export type CollectStudentFeeRequest = z.input<typeof CollectStudentFeeSchema>;

export const PayrollOverviewResponseSchema = z.object({
  periodStart: z.string(),
  periodEnd: z.string(),
  summary: z.object({
    totalEstimatedTeacherPayroll: z.number(),
    totalPaidToTeachers: z.number(),
    totalPendingTeacherPayouts: z.number(),
    totalStudentFeesCollected: z.number(),
    totalStudentPendingDues: z.number(),
    studentsWithDuesCount: z.number().int(),
  }),
  teachers: z.array(InstructorCompensationRowSchema),
  payouts: z.array(TeacherPayoutDetailsSchema),
  studentFees: z.array(StudentFeeLedgerRowSchema),
});
export type PayrollOverviewResponse = z.infer<typeof PayrollOverviewResponseSchema>;

export const MyInstructorPayrollResponseSchema = z.object({
  compensation: InstructorCompensationRowSchema.nullable(),
  payouts: z.array(TeacherPayoutDetailsSchema),
});
export type MyInstructorPayrollResponse = z.infer<
  typeof MyInstructorPayrollResponseSchema
>;
