import { z } from 'zod';

export const ReminderCategorySchema = z.enum([
  'GENERAL',
  'CLASS',
  'FEE',
  'LEAD',
  'REGISTRATION',
  'FOLLOW_UP',
  'TASK',
  'PERSONAL',
]);
export type ReminderCategory = z.infer<typeof ReminderCategorySchema>;

export const ReminderPrioritySchema = z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']);
export type ReminderPriority = z.infer<typeof ReminderPrioritySchema>;

export const ReminderStatusSchema = z.enum([
  'SCHEDULED',
  'DUE',
  'ACKNOWLEDGED',
  'SNOOZED',
  'COMPLETED',
  'CANCELLED',
]);
export type ReminderStatus = z.infer<typeof ReminderStatusSchema>;

export const ReminderVisibilitySchema = z.enum(['PRIVATE', 'TEAM']);
export const ReminderRecurrenceSchema = z.enum(['NONE', 'DAILY', 'WEEKLY', 'MONTHLY']);
export const ReminderActionSchema = z.enum(['ACKNOWLEDGE', 'SNOOZE', 'COMPLETE', 'CANCEL']);

export const CreateReminderSchema = z.object({
  title: z.string().trim().min(2, 'Title must be at least 2 characters').max(160),
  description: z.string().trim().max(1000).optional().nullable(),
  category: ReminderCategorySchema.default('GENERAL'),
  priority: ReminderPrioritySchema.default('MEDIUM'),
  visibility: ReminderVisibilitySchema.default('PRIVATE'),
  dueAt: z.string().min(1, 'Due date/time is required'),
  advanceMinutes: z.array(z.number().int().min(0).max(10080)).max(5).default([15]),
  recurrenceRule: ReminderRecurrenceSchema.default('NONE'),
  recipientActorType: z.enum(['STAFF', 'STUDENT']).optional(),
  recipientActorId: z.string().uuid().optional(),
  recipientName: z.string().trim().max(120).optional().nullable(),
  sourceModule: z.string().trim().max(60).optional().nullable(),
  sourceEntityId: z.string().trim().max(100).optional().nullable(),
});
export type CreateReminderInput = z.input<typeof CreateReminderSchema>;

export const UpdateReminderSchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().max(1000).optional().nullable(),
  category: ReminderCategorySchema.optional(),
  priority: ReminderPrioritySchema.optional(),
  visibility: ReminderVisibilitySchema.optional(),
  dueAt: z.string().optional(),
  advanceMinutes: z.array(z.number().int().min(0).max(10080)).max(5).optional(),
  recurrenceRule: ReminderRecurrenceSchema.optional(),
});
export type UpdateReminderInput = z.input<typeof UpdateReminderSchema>;

export const ReminderActionRequestSchema = z.object({
  action: ReminderActionSchema,
  snoozeMinutes: z.number().int().min(5).max(10080).default(15),
  note: z.string().trim().max(300).optional().nullable(),
});

export const CreateReminderTemplateSchema = z.object({
  name: z.string().trim().min(2).max(80),
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(1000).optional().nullable(),
  category: ReminderCategorySchema.default('GENERAL'),
  priority: ReminderPrioritySchema.default('MEDIUM'),
  advanceMinutes: z.array(z.number().int().min(0).max(10080)).max(5).default([15]),
  recurrenceRule: ReminderRecurrenceSchema.default('NONE'),
});

export interface ReminderDeliveryLogItem {
  id: string;
  eventType: string;
  channel: string;
  status: string;
  note: string | null;
  createdAt: string;
}

export interface ReminderItem {
  id: string;
  tenantId: string;
  title: string;
  description: string | null;
  category: ReminderCategory;
  priority: ReminderPriority;
  status: ReminderStatus;
  effectiveStatus: ReminderStatus | 'OVERDUE';
  visibility: 'PRIVATE' | 'TEAM';
  createdByActorType: 'STAFF' | 'STUDENT';
  createdByActorId: string;
  recipientActorType: 'STAFF' | 'STUDENT';
  recipientActorId: string;
  recipientName: string | null;
  dueAt: string;
  snoozedUntil: string | null;
  advanceMinutes: number[];
  recurrenceRule: string | null;
  sourceModule: string | null;
  sourceEntityId: string | null;
  acknowledgedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  logs?: ReminderDeliveryLogItem[];
}

export interface ReminderDueSummary {
  dueCount: number;
  overdueCount: number;
  upcomingTodayCount: number;
  items: ReminderItem[];
}

export interface ReminderTemplateItem {
  id: string;
  name: string;
  title: string;
  description: string | null;
  category: ReminderCategory;
  priority: ReminderPriority;
  advanceMinutes: number[];
  recurrenceRule: string | null;
}
