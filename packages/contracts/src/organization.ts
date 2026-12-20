import { z } from 'zod';
import { phoneField } from './common.js';
import {
  UserRoleSchema,
  BaseCustomRoleSchema,
  MemberStatusSchema,
  UserProfileSchema,
} from './auth.js';

export const CreateOrganizationRequestSchema = z.object({
  name: z.string().trim().min(2, 'Organization name must be at least 2 characters long').max(150, 'Organization name is too long'),
  slug: z.string().trim().min(2, 'Web address must be at least 2 characters').max(60, 'Web address is too long').regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Web address can use lowercase letters, numbers and single hyphens'),
  legalEntityName: z.string().trim().max(200, 'Legal entity name is too long').optional(),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, 'Currency must be a 3-letter code such as INR').optional().default('INR'),
  timezone: z
    .string()
    .trim()
    .refine((value) => { try { new Intl.DateTimeFormat('en-US', { timeZone: value }); return true; } catch { return false; } }, 'Unknown timezone')
    .optional()
    .default('Asia/Kolkata'),
});
export type CreateOrganizationRequest = z.infer<typeof CreateOrganizationRequestSchema>;

export const OrganizationDetailsSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  slug: z.string(),
  legalEntityName: z.string().nullable().optional(),
  currency: z.string(),
  timezone: z.string(),
  isGstRegistered: z.boolean(),
  gstin: z.string().nullable().optional(),
  createdAt: z.string(),
});
export type OrganizationDetails = z.infer<typeof OrganizationDetailsSchema>;

export const InviteMemberRequestSchema = z.object({
  email: z.string().email(),
  role: UserRoleSchema,
  customRoleId: z.string().uuid().optional().nullable(),
  allBranches: z.boolean().optional(),
  allowedBranchIds: z.array(z.string().uuid()).optional(),
  branchScope: z.array(z.string()).optional(),
});
export type InviteMemberRequest = z.infer<typeof InviteMemberRequestSchema>;

export const ProvisionMemberRequestSchema = z.object({
  fullName: z.string().min(2, 'Full name is required').max(150),
  email: z.string().email('Valid email is required'),
  phone: phoneField().optional().nullable(),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
  role: UserRoleSchema.default('INSTRUCTOR'),
  customRoleId: z.string().uuid().optional().nullable(),
  allBranches: z.boolean().optional().default(true),
  allowedBranchIds: z.array(z.string().uuid()).optional(),
});
export type ProvisionMemberRequest = z.input<typeof ProvisionMemberRequestSchema>;

export const AcceptInviteRequestSchema = z.object({
  token: z.string().min(16),
});
export type AcceptInviteRequest = z.infer<typeof AcceptInviteRequestSchema>;

export const OrganizationMemberDetailsSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  userId: z.string().uuid(),
  role: UserRoleSchema,
  customRoleId: z.string().uuid().nullable().optional(),
  customRoleName: z.string().nullable().optional(),
  effectivePermissions: z.array(z.string()).optional(),
  status: MemberStatusSchema,
  allBranches: z.boolean().optional(),
  allowedBranchIds: z.array(z.string().uuid()).optional(),
  /** @deprecated Use allBranches and allowedBranchIds */
  branchScope: z.any().optional(),
  user: UserProfileSchema,
  createdAt: z.string(),
});
export type OrganizationMemberDetails = z.infer<typeof OrganizationMemberDetailsSchema>;

export const UpdateMemberStatusRequestSchema = z.object({
  status: MemberStatusSchema.optional(),
  role: UserRoleSchema.optional(),
  customRoleId: z.string().uuid().nullable().optional(),
  allBranches: z.boolean().optional(),
  allowedBranchIds: z.array(z.string().uuid()).optional(),
});
export type UpdateMemberStatusRequest = z.infer<typeof UpdateMemberStatusRequestSchema>;

export const AuditLogListQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
  action: z.string().optional(),
  resourceType: z.string().optional(),
  page: z.coerce.number<number>().int().min(1).default(1),
  limit: z.coerce.number<number>().int().min(1).max(100).default(50),
});
export type AuditLogListQuery = z.input<typeof AuditLogListQuerySchema>;

export const CreateTenantRoleRequestSchema = z.object({
  name: z.string().min(2, 'Role name must be at least 2 characters').max(60),
  slug: z
    .string()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9-]+$/, 'Slug must be lowercase alphanumeric with hyphens')
    .optional(),
  description: z.string().max(300).optional().nullable(),
  baseRole: BaseCustomRoleSchema.default('RECEPTIONIST'),
  permissions: z.array(z.string()).min(1, 'Select at least one permission'),
});
export type CreateTenantRoleRequest = z.input<typeof CreateTenantRoleRequestSchema>;

export const UpdateTenantRoleRequestSchema = z.object({
  name: z.string().min(2, 'Role name must be at least 2 characters').max(60).optional(),
  description: z.string().max(300).optional().nullable(),
  baseRole: BaseCustomRoleSchema.optional(),
  permissions: z.array(z.string()).min(1, 'Select at least one permission').optional(),
});
export type UpdateTenantRoleRequest = z.infer<typeof UpdateTenantRoleRequestSchema>;

export const TenantRoleDetailsSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  name: z.string(),
  slug: z.string(),
  description: z.string().nullable().optional(),
  baseRole: UserRoleSchema,
  permissions: z.array(z.string()),
  memberCount: z.number().int().nonnegative(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type TenantRoleDetails = z.infer<typeof TenantRoleDetailsSchema>;

export const PublicTrialInquiryRequestSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name is required').max(150),
    phone: phoneField(),
    email: z.string().trim().toLowerCase().email('Enter a valid email address').max(254).optional().nullable(),
    branchId: z.string().uuid().optional().nullable(),
    /** When set, this is a free trial booking for that class; otherwise a plain enquiry. */
    sessionInstanceId: z.string().uuid().optional().nullable(),
    notes: z.string().trim().max(1000).optional().nullable(),
    emergencyContactName: z.string().trim().max(150).optional().nullable(),
    emergencyContactPhone: z.string().trim().max(32).optional().nullable(),
    emergencyContactRelation: z.string().trim().max(64).optional().nullable(),
    acceptedTerms: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.sessionInstanceId) return;
    // A trial puts someone on a real class roster, so the studio needs an emergency contact.
    if (!data.emergencyContactName || data.emergencyContactName.length < 2)
      ctx.addIssue({ code: 'custom', path: ['emergencyContactName'], message: 'Emergency contact name is required' });
    const phoneCheck = phoneField('Enter a valid emergency contact phone (8–15 digits)').safeParse(data.emergencyContactPhone ?? '');
    if (!phoneCheck.success)
      ctx.addIssue({ code: 'custom', path: ['emergencyContactPhone'], message: phoneCheck.error.issues[0]?.message ?? 'Enter a valid emergency contact phone' });
    if (!data.emergencyContactRelation || data.emergencyContactRelation.length < 2)
      ctx.addIssue({ code: 'custom', path: ['emergencyContactRelation'], message: 'Emergency contact relation is required' });
    if (data.acceptedTerms !== true)
      ctx.addIssue({ code: 'custom', path: ['acceptedTerms'], message: 'Please confirm you are fit to take part in a yoga class' });
  });
export type PublicTrialInquiryRequest = z.input<typeof PublicTrialInquiryRequestSchema>;

export type PublicTrialInquiryResponse = {
  leadId: string;
  status: string;
  message: string;
  /** Present when a free trial seat was reserved. */
  trial?: {
    bookingId: string;
    className: string;
    startTimestamp: string;
    endTimestamp: string;
    branchName: string;
    address: string;
    instructorName: string;
  };
};

export const PublicStudioInfoSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  slug: z.string(),
  timezone: z.string(),
  branches: z.array(
    z.object({
      id: z.string().uuid(),
      name: z.string(),
      city: z.string(),
      state: z.string(),
      streetAddress: z.string(),
    })
  ),
  upcomingSessions: z.array(
    z.object({
      id: z.string().uuid(),
      classTypeName: z.string(),
      branchId: z.string().uuid(),
      branchName: z.string(),
      roomName: z.string(),
      instructorName: z.string(),
      startTimestamp: z.string(),
      endTimestamp: z.string(),
      capacity: z.number(),
      seatsLeft: z.number().optional(),
    })
  ),
});
export type PublicStudioInfo = z.infer<typeof PublicStudioInfoSchema>;
