import { z } from 'zod';
import { phoneField } from './common.js';

export const CreateBranchSchema = z.object({
  name: z.string().min(2, 'Branch name must be at least 2 characters').max(150),
  slug: z.string().min(2).max(100).regex(/^[a-z0-9-]+$/, 'Slug must be URL-safe (lowercase letters, numbers, hyphens)'),
  streetAddress: z.string().trim().min(3, 'Street address is required').max(300, 'Street address is too long'),
  city: z.string().min(2, 'City is required').max(100),
  state: z.string().min(2, 'State is required').max(100),
  stateCode: z.string().regex(/^\d{2}$/, 'State code must be 2 digits (Indian GST state code)'),
  postalCode: z.string().min(3).max(16),
  phone: phoneField(),
  email: z.string().email('Invalid email address'),
  operatingHours: z.record(z.string(), z.any()).optional().nullable(),
  isActive: z.boolean().default(true),
});

export type CreateBranchRequest = z.input<typeof CreateBranchSchema>;

export const UpdateBranchSchema = CreateBranchSchema.partial().extend({
  isActive: CreateBranchSchema.shape.isActive.unwrap().optional(),
});
export type UpdateBranchRequest = z.input<typeof UpdateBranchSchema>;

export const BranchDetailsSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  name: z.string(),
  slug: z.string(),
  streetAddress: z.string(),
  city: z.string(),
  state: z.string(),
  stateCode: z.string(),
  postalCode: z.string(),
  phone: z.string(),
  email: z.string(),
  operatingHours: z.record(z.string(), z.any()).optional().nullable(),
  isActive: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type BranchDetails = z.infer<typeof BranchDetailsSchema>;

export const UpdateOrganizationSettingsSchema = z.object({
  name: z.string().min(2).max(200).optional(),
  legalEntityName: z.string().max(255).optional().nullable(),
  currency: z.string().length(3).optional(),
  timezone: z.string().min(2).max(64).optional(),
  isGstRegistered: z.boolean().optional(),
  gstin: z.string().max(15).optional().nullable(),
  panNumber: z.string().max(10).optional().nullable(),
  billingAddress: z.record(z.string(), z.any()).optional().nullable(),
  settings: z.record(z.string(), z.any()).optional().nullable(),
});

export type UpdateOrganizationSettingsRequest = z.infer<typeof UpdateOrganizationSettingsSchema>;
