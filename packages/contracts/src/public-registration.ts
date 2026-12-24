import { z } from 'zod';

export const PublicBatchRegistrationStatusSchema = z.enum([
  'PENDING_PAYMENT',
  'PENDING_APPROVAL',
  'APPROVED_ENROLLED',
  'REJECTED',
  'CANCELLED',
  'PAYMENT_FAILED',
]);
export type PublicBatchRegistrationStatus = z.infer<typeof PublicBatchRegistrationStatusSchema>;

export const CreatePublicRegistrationSchema = z.object({
  fullName: z.string().trim().min(2, 'Please enter your full name').max(120),
  mobilePhone: z.string().trim().min(7, 'Please enter a valid phone number').max(30),
  email: z.string().trim().email('Please enter a valid email').max(160).optional().or(z.literal('')),
  pricingPackageId: z.string().uuid().optional().or(z.literal('')),
  notes: z.string().trim().max(1000).optional().or(z.literal('')),
  /** ONLINE: pay now through the checkout. OFFLINE: pay at the studio (cash/UPI). Default ONLINE. */
  paymentChoice: z.enum(['ONLINE', 'OFFLINE']).optional(),
  idempotencyKey: z.string().trim().min(8).max(120),
});
export type CreatePublicRegistrationRequest = z.infer<typeof CreatePublicRegistrationSchema>;

/** A signed-in student joins as themself: who they are comes from their login, never from the form. */
export const CreateStudentRegistrationSchema = CreatePublicRegistrationSchema.omit({ fullName: true, mobilePhone: true, email: true });
export type CreateStudentRegistrationRequest = z.infer<typeof CreateStudentRegistrationSchema>;

export const SandboxPaymentActionSchema = z.object({
  outcome: z.enum(['SUCCEEDED', 'FAILED', 'CANCELLED']),
  providerPaymentId: z.string().trim().min(1).max(120).optional(),
  amount: z.number().nonnegative().optional(),
  currency: z.string().trim().length(3).optional(),
  eventId: z.string().trim().min(4).max(120).optional(),
});
export type SandboxPaymentActionRequest = z.infer<typeof SandboxPaymentActionSchema>;

export const OwnerReviewRegistrationSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  reviewNote: z.string().trim().max(600).optional().or(z.literal('')),
  /** For a pay-at-studio registration: how the student paid. Required to approve one. */
  paymentMode: z.enum(['CASH', 'UPI', 'CARD', 'BANK_TRANSFER']).optional(),
  utrReference: z.string().trim().max(120).optional().or(z.literal('')),
});
export type OwnerReviewRegistrationRequest = z.infer<typeof OwnerReviewRegistrationSchema>;

export const OwnerRefundRegistrationSchema = z.object({
  amount: z.number().positive('Refund amount must be positive').optional(),
  reason: z.string().trim().min(3, 'Please provide a refund reason').max(500),
});
export type OwnerRefundRegistrationRequest = z.infer<typeof OwnerRefundRegistrationSchema>;

export interface PublicRegistrationResponse {
  registrationId: string;
  registrationReference: string;
  status: PublicBatchRegistrationStatus;
  paymentRequired: boolean;
  requiresApproval: boolean;
  amount: number;
  currency: string;
  batchName: string;
  packageName: string | null;
  branchName: string;
  paymentMode: 'FREE' | 'SANDBOX' | 'GATEWAY_UNCONFIGURED';
  /** How the student chose to pay. */
  paymentChoice: 'ONLINE' | 'OFFLINE' | 'FREE';
  gatewayOrderId: string | null;
  paymentStatus: string | null;
  receiptNumber: string | null;
  message: string;
}

export interface PublicReceiptResponse {
  receiptNumber: string;
  registrationReference: string;
  studioName: string;
  studentName: string;
  batchName: string;
  packageName: string | null;
  amount: number;
  currency: string;
  status: string;
  paymentMethod: string;
  gatewayProvider: string | null;
  gatewayOrderId: string | null;
  gatewayPaymentId: string | null;
  paidAt: string;
  isSandbox: boolean;
}

export interface OwnerRegistrationSummary {
  id: string;
  registrationReference: string;
  registrationStatus: PublicBatchRegistrationStatus;
  paymentRequired: boolean;
  requiresApproval: boolean;
  /** How the student chose to pay. */
  paymentChoice: 'ONLINE' | 'OFFLINE' | 'FREE';
  expectedAmount: number;
  currency: string;
  notes: string | null;
  ownerReviewNote: string | null;
  reviewedAt: string | null;
  enrolledAt: string | null;
  createdAt: string;
  student: { id: string; fullName: string; mobilePhone: string; email: string | null };
  batch: { id: string; name: string; deliveryMode: string; branchName: string };
  package: { id: string; name: string; durationDays: number } | null;
  payment: {
    id: string;
    status: string;
    amount: number;
    refundedAmount: number;
    currency: string;
    receiptNumber: string | null;
    gatewayOrderId: string | null;
    gatewayPaymentId: string | null;
    gatewayProvider: string | null;
    reconciliationStatus: string;
    paidAt: string | null;
    isSandbox: boolean;
    refundSupported: boolean;
  } | null;
  enrollment: { id: string; status: string } | null;
}
