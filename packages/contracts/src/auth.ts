import { z } from 'zod';
import { phoneField } from './common.js';

export const UserRoleSchema = z.enum([
  'OWNER',
  'MANAGER',
  'INSTRUCTOR',
  'RECEPTIONIST',
  'THERAPIST',
  'ACCOUNTANT',
]);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const BaseCustomRoleSchema = z.enum([
  'MANAGER',
  'INSTRUCTOR',
  'RECEPTIONIST',
  'THERAPIST',
  'ACCOUNTANT',
]);
export type BaseCustomRole = z.infer<typeof BaseCustomRoleSchema>;

export const MemberStatusSchema = z.enum(['INVITED', 'ACTIVE', 'SUSPENDED']);
export type MemberStatus = z.infer<typeof MemberStatusSchema>;

export const RegisterRequestSchema = z.object({
  email: z.string().trim().toLowerCase().max(254, 'Email is too long').email('Enter a valid email address'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters long')
    .max(128, 'Password must be at most 128 characters long')
    .regex(/[A-Za-z]/, 'Password must contain at least one letter')
    .regex(/\d/, 'Password must contain at least one number'),
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters long').max(150, 'Full name is too long'),
  phone: z.preprocess((value) => (value === '' || value === null ? undefined : value), phoneField().optional()),
  portal: z.enum(['ACADEMY','MANAGEMENT']).optional(),
  academyJourney: z.enum(['student','training','careers']).optional(),
});
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

export const LoginRequestSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required').max(128),
  portal: z.enum(['ACADEMY','MANAGEMENT']).optional(),
  academyJourney: z.enum(['student','training','careers']).optional(),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const UserProfileSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  fullName: z.string(),
  phone: z.string().nullable().optional(),
  avatarUrl: z.string().nullable().optional(),
  isEmailVerified: z.boolean(),
  isPhoneVerified: z.boolean(),
  isSuperAdmin: z.boolean().optional(),
  canCreateStudio: z.boolean().optional(),
  academyJourney: z.enum(['student','training','careers']).nullable().optional(),
});
export type UserProfile = z.infer<typeof UserProfileSchema>;

export const MembershipSummarySchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  organizationName: z.string(),
  organizationSlug: z.string(),
  role: UserRoleSchema,
  customRoleId: z.string().uuid().nullable().optional(),
  customRoleName: z.string().nullable().optional(),
  effectivePermissions: z.array(z.string()).optional(),
  allBranches: z.boolean().optional(),
  allowedBranchIds: z.array(z.string().uuid()).optional(),
  status: MemberStatusSchema,
});
export type MembershipSummary = z.infer<typeof MembershipSummarySchema>;

export const AuthResponseSchema = z.object({
  user: UserProfileSchema,
  token: z.string(),
  activeTenantId: z.string().uuid().nullable().optional(),
  memberships: z.array(MembershipSummarySchema),
});
export type AuthResponse = z.infer<typeof AuthResponseSchema>;

export const SwitchTenantRequestSchema = z.object({
  tenantId: z.string().uuid(),
});
export type SwitchTenantRequest = z.infer<typeof SwitchTenantRequestSchema>;

export const ForgotPasswordRequestSchema = z.object({
  email: z.string().email(),
  /** Which app the reset link in the email should open. */
  portal: z.enum(['ACADEMY', 'MANAGEMENT']).optional(),
});
export type ForgotPasswordRequest = z.infer<typeof ForgotPasswordRequestSchema>;

export const ResetPasswordRequestSchema = z.object({
  token: z.string().min(16, 'Invalid reset token'),
  newPassword: z.string().min(8, 'Password must be at least 8 characters long'),
});
export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequestSchema>;

export const VerifyLoginChallengeRequestSchema = z.object({
  token: z.string().min(16, 'Invalid login verification token'),
});
export type VerifyLoginChallengeRequest = z.infer<typeof VerifyLoginChallengeRequestSchema>;

// ---------------------------------------------------------------------------
// Unified Sign-In & Cross-Origin Handoff Contracts
// ---------------------------------------------------------------------------

export const AuthAppOriginEnum = z.enum(['MANAGEMENT', 'ACADEMY']);
export type AuthAppOrigin = z.infer<typeof AuthAppOriginEnum>;

export const UnifiedWorkspaceChoiceSchema = z.object({
  choiceId: z.string().min(1),
  app: AuthAppOriginEnum,
  workspaceType: z.enum(['STAFF', 'ACADEMY', 'STUDENT']),
  role: z.string(),
  organizationName: z.string(),
  organizationSlug: z.string(),
  targetPath: z.string(),
  label: z.string(),
});
export type UnifiedWorkspaceChoice = z.infer<typeof UnifiedWorkspaceChoiceSchema>;

export const UnifiedLoginRequestSchema = z.object({
  email: z.string().trim().refine(value => z.string().email().safeParse(value).success || /^\+?[0-9][0-9 ()-]{8,18}$/.test(value) && value.replace(/\D/g, '').length >= 10 && value.replace(/\D/g, '').length <= 15, 'Enter a valid email or registered mobile number'),
  password: z.string().min(1, 'Password is required'),
  currentApp: AuthAppOriginEnum.optional(),
});
export type UnifiedLoginRequest = z.infer<typeof UnifiedLoginRequestSchema>;

export const UnifiedLoginSelectRequestSchema = z.object({
  selectionToken: z.string().trim().min(16, 'Selection token is required'),
  choiceId: z.string().trim().min(1, 'Workspace choice is required'),
  currentApp: AuthAppOriginEnum.optional(),
});
export type UnifiedLoginSelectRequest = z.infer<typeof UnifiedLoginSelectRequestSchema>;

export const ExchangeHandoffRequestSchema = z.object({
  handoffCode: z.string().trim().min(16, 'Handoff code is required'),
  expectedApp: AuthAppOriginEnum,
});
export type ExchangeHandoffRequest = z.infer<typeof ExchangeHandoffRequestSchema>;

export const UnifiedAuthenticatedResultSchema = z.object({
  status: z.literal('AUTHENTICATED'),
  app: AuthAppOriginEnum,
  portal: z.enum(['MANAGEMENT', 'ACADEMY', 'STUDENT_PORTAL']),
  role: z.string(),
  academyJourney: z.enum(['student', 'training', 'careers']).nullable().optional(),
  activeTenantId: z.string().uuid().nullable().optional(),
  targetPath: z.string(),
  requiresHandoff: z.boolean(),
  handoffCode: z.string().optional(),
  token: z.string().optional(),
  user: UserProfileSchema.optional(),
  memberships: z.array(MembershipSummarySchema).optional(),
  student: z.object({
    id: z.string().uuid(),
    fullName: z.string(),
    mobilePhone: z.string(),
    email: z.string().nullable(),
  }).optional(),
  studio: z.object({
    id: z.string().uuid(),
    name: z.string(),
    slug: z.string(),
    timezone: z.string(),
  }).optional(),
});
export type UnifiedAuthenticatedResult = z.infer<typeof UnifiedAuthenticatedResultSchema>;

export const UnifiedSelectionRequiredResultSchema = z.object({
  status: z.literal('SELECTION_REQUIRED'),
  selectionToken: z.string(),
  expiresInSeconds: z.number().int(),
  choices: z.array(UnifiedWorkspaceChoiceSchema),
});
export type UnifiedSelectionRequiredResult = z.infer<typeof UnifiedSelectionRequiredResultSchema>;

export const UnifiedLoginResponseSchema = z.discriminatedUnion('status', [
  UnifiedAuthenticatedResultSchema,
  UnifiedSelectionRequiredResultSchema,
]);
export type UnifiedLoginResponse = z.infer<typeof UnifiedLoginResponseSchema>;
