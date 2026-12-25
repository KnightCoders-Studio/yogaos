import { z } from 'zod';
import { WebLinkSchema } from './website-url.js';

// ----------------------------------------------------------------------------
// Class Types / Programs
// ----------------------------------------------------------------------------
export const ClassLevelEnum = z.enum(['ALL_LEVELS', 'BEGINNER', 'INTERMEDIATE', 'ADVANCED']);
export type ClassLevelType = z.infer<typeof ClassLevelEnum>;

export const DeliveryModeEnum = z.enum(['OFFLINE', 'ONLINE', 'HYBRID']);
export type DeliveryModeType = z.infer<typeof DeliveryModeEnum>;

export const CreateClassTypeSchema = z.object({
  name: z.string().min(2, 'Class name must be at least 2 characters').max(150),
  description: z.string().max(2000).optional().nullable(),
  category: z.string().min(2).max(64).default('Hatha'),
  level: ClassLevelEnum.default('ALL_LEVELS'),
  defaultDurationMins: z.number().int().min(15).max(360).default(60),
  defaultCapacity: z.number().int().min(1).max(500).default(20),
  deliveryMode: DeliveryModeEnum.default('OFFLINE'),
  dropInPrice: z.coerce.number<number>().min(0).optional().nullable(),
  intensity: z.string().max(64).optional().nullable(),
  isActive: z.boolean().default(true),
});

export type CreateClassTypeRequest = z.input<typeof CreateClassTypeSchema>;

export const UpdateClassTypeSchema = CreateClassTypeSchema.partial().extend({
  category: CreateClassTypeSchema.shape.category.unwrap().optional(),
  level: CreateClassTypeSchema.shape.level.unwrap().optional(),
  defaultDurationMins: CreateClassTypeSchema.shape.defaultDurationMins.unwrap().optional(),
  defaultCapacity: CreateClassTypeSchema.shape.defaultCapacity.unwrap().optional(),
  deliveryMode: CreateClassTypeSchema.shape.deliveryMode.unwrap().optional(),
  isActive: CreateClassTypeSchema.shape.isActive.unwrap().optional(),
});
export type UpdateClassTypeRequest = z.input<typeof UpdateClassTypeSchema>;

export const ClassTypeDetailsSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  name: z.string(),
  description: z.string().nullable(),
  category: z.string(),
  level: ClassLevelEnum,
  defaultDurationMins: z.number(),
  defaultCapacity: z.number(),
  deliveryMode: DeliveryModeEnum.default('OFFLINE'),
  dropInPrice: z.number().nullable().optional(),
  intensity: z.string().nullable(),
  isActive: z.boolean(),
  batchCount: z.number().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type ClassTypeDetails = z.infer<typeof ClassTypeDetailsSchema>;

export const ClassTypeListQuerySchema = z.object({
  search: z.string().optional(),
  category: z.string().optional(),
  level: ClassLevelEnum.optional(),
  isActive: z.coerce.boolean<boolean>().optional(),
  page: z.coerce.number<number>().int().min(1).default(1),
  limit: z.coerce.number<number>().int().min(1).max(100).default(50),
});

export type ClassTypeListQuery = z.input<typeof ClassTypeListQuerySchema>;

// ----------------------------------------------------------------------------
// Batches & Class Groups
// ----------------------------------------------------------------------------
export const BatchScheduleTypeEnum = z.enum(['RECURRING_WEEKLY', 'FIXED_WORKSHOP']);
export type BatchScheduleType = z.infer<typeof BatchScheduleTypeEnum>;

export const BatchCategoryEnum = z.enum(['YTTC', 'PRACTICING', 'THERAPY', 'OTHER']);
export type BatchCategoryType = z.infer<typeof BatchCategoryEnum>;

export const BatchStatusEnum = z.enum(['DRAFT', 'ACTIVE', 'PUBLISHED', 'PAUSED', 'COMPLETED', 'ARCHIVED']);
export type BatchStatusType = z.infer<typeof BatchStatusEnum>;

export const BatchPricingIntervalEnum = z.enum(['MONTHLY', 'THREE_MONTH', 'YEARLY', 'CUSTOM']);
export type BatchPricingIntervalType = z.infer<typeof BatchPricingIntervalEnum>;

export const BatchDiscountTypeEnum = z.enum(['NONE', 'PERCENT', 'FIXED']);
export type BatchDiscountTypeValue = z.infer<typeof BatchDiscountTypeEnum>;

export const BatchPricingPackageInputSchema = z.object({
  id: z.string().uuid().optional(),
  label: z.string().trim().min(1, 'Package label must not be empty').max(120).optional().nullable(),
  intervalType: BatchPricingIntervalEnum,
  durationDays: z.coerce.number<number>().int().min(1, 'Duration must be at least 1 day').max(3650).optional(),
  price: z.coerce.number<number>().min(0, 'Price must be non-negative'),
  discountType: BatchDiscountTypeEnum.default('NONE'),
  discountValue: z.coerce.number<number>().min(0, 'Discount value must be non-negative').default(0),
  currency: z.string().trim().min(3).max(8).optional(),
  isActive: z.boolean().default(true),
}).superRefine((val, ctx) => {
  if (val.intervalType === 'CUSTOM' && (!val.durationDays || val.durationDays < 1)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Custom-duration packages require durationDays >= 1',
      path: ['durationDays'],
    });
  }
  if (val.discountType === 'NONE' && val.discountValue > 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Discount value must be 0 when discountType is NONE',
      path: ['discountValue'],
    });
  }
  if (val.discountType === 'PERCENT' && val.discountValue > 100) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Percent discount cannot exceed 100%',
      path: ['discountValue'],
    });
  }
  if (val.discountType === 'FIXED' && val.discountValue > val.price) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Fixed discount cannot exceed package price',
      path: ['discountValue'],
    });
  }
});

export type BatchPricingPackageInput = z.input<typeof BatchPricingPackageInputSchema>;
export type CreateBatchPricingPackageRequest = BatchPricingPackageInput;

export const UpdateBatchPricingPackageSchema = z.object({
  label: z.string().trim().min(1).max(120).optional().nullable(),
  intervalType: BatchPricingIntervalEnum.optional(),
  durationDays: z.coerce.number<number>().int().min(1).max(3650).optional(),
  price: z.coerce.number<number>().min(0).optional(),
  discountType: BatchDiscountTypeEnum.optional(),
  discountValue: z.coerce.number<number>().min(0).optional(),
  currency: z.string().trim().min(3).max(8).optional(),
  isActive: z.boolean().optional(),
});

export type UpdateBatchPricingPackageRequest = z.input<typeof UpdateBatchPricingPackageSchema>;

export const BatchPricingPackageSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  batchId: z.string().uuid(),
  label: z.string().nullable(),
  intervalType: BatchPricingIntervalEnum,
  durationDays: z.number(),
  price: z.number(),
  discountType: BatchDiscountTypeEnum,
  discountValue: z.number(),
  effectivePrice: z.number(),
  currency: z.string(),
  isActive: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type BatchPricingPackageDetails = z.infer<typeof BatchPricingPackageSchema>;

export const SequenceVersionSummarySchema = z.object({
  id: z.string().uuid(),
  versionNumber: z.number(),
  totalEstimatedDurationSecs: z.number(),
  sequence: z.object({ title: z.string() }),
});

export type SequenceVersionSummary = z.infer<typeof SequenceVersionSummarySchema>;

export const BatchWeeklySlotInputSchema = z.object({
  id: z.string().uuid().optional(),
  dayOfWeek: z.coerce.number<number>().int().min(0, 'Weekday must be 0-6').max(6, 'Weekday must be 0-6'),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Start time must be HH:mm (24-hour format)'),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'End time must be HH:mm (24-hour format)'),
  instructorId: z.string().uuid().optional().nullable(),
  inheritDefaultSequence: z.boolean().default(true),
  defaultSequenceVersionId: z.string().uuid().optional().nullable(),
  title: z.string().trim().max(150).optional().nullable(),
  description: z.string().trim().max(2000).optional().nullable(),
  isActive: z.boolean().default(true),
  sortOrder: z.coerce.number<number>().int().min(0).default(0),
}).refine((v) => v.startTime < v.endTime, {
  message: 'Start time must be strictly before end time',
  path: ['endTime'],
});

export type CreateBatchWeeklySlotRequest = z.input<typeof BatchWeeklySlotInputSchema>;

export const UpdateBatchWeeklySlotSchema = z.object({
  dayOfWeek: z.coerce.number<number>().int().min(0).max(6).optional(),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Start time must be HH:mm (24-hour format)').optional(),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'End time must be HH:mm (24-hour format)').optional(),
  instructorId: z.string().uuid().optional().nullable(),
  inheritDefaultSequence: z.boolean().optional(),
  defaultSequenceVersionId: z.string().uuid().optional().nullable(),
  title: z.string().trim().max(150).optional().nullable(),
  description: z.string().trim().max(2000).optional().nullable(),
  isActive: z.boolean().optional(),
  sortOrder: z.coerce.number<number>().int().min(0).optional(),
});

export type UpdateBatchWeeklySlotRequest = z.input<typeof UpdateBatchWeeklySlotSchema>;

export const BulkSaveWeeklySlotsSchema = z.object({
  slots: z.array(BatchWeeklySlotInputSchema),
  futureSessionPolicy: z.enum(['SYNC_UNTOUCHED', 'CANCEL_REMOVED']).default('CANCEL_REMOVED'),
});

export type BulkSaveWeeklySlotsRequest = z.input<typeof BulkSaveWeeklySlotsSchema>;

export const BatchWeeklySlotDetailsSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  batchId: z.string().uuid(),
  dayOfWeek: z.number().int().min(0).max(6),
  startTime: z.string(),
  endTime: z.string(),
  instructorId: z.string().uuid().nullable(),
  instructorName: z.string().nullable().optional(),
  inheritsInstructor: z.boolean(),
  effectiveInstructorId: z.string().uuid().nullable(),
  effectiveInstructorName: z.string().nullable().optional(),
  inheritDefaultSequence: z.boolean(),
  defaultSequenceVersionId: z.string().uuid().nullable(),
  defaultSequenceVersion: SequenceVersionSummarySchema.nullable().optional(),
  effectiveSequenceVersion: SequenceVersionSummarySchema.nullable().optional(),
  title: z.string().nullable(),
  description: z.string().nullable(),
  isActive: z.boolean(),
  sortOrder: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type BatchWeeklySlotDetails = z.infer<typeof BatchWeeklySlotDetailsSchema>;

export const CreateBatchSchema = z.object({
  name: z.string().trim().min(2, 'Batch name must be at least 2 characters').max(150),
  description: z.string().max(2000).optional().nullable(),
  branchId: z.string().uuid('Valid Branch ID is required'),
  category: BatchCategoryEnum.default('PRACTICING'),
  customCategoryLabel: z.string().trim().max(100).optional().nullable(),
  deliveryMode: DeliveryModeEnum.default('OFFLINE'),
  startDate: z.string().datetime().optional(), // ISO string; only a YTTC batch may leave it out (it starts today)
  endDate: z.string().datetime().optional().nullable(),
  instructorId: z.string().uuid('Valid Instructor ID is required').optional().nullable(),
  defaultSequenceVersionId: z.string().uuid('Valid Sequence Version ID is required').optional().nullable(),
  status: BatchStatusEnum.default('DRAFT'),
  dropInPrice: z.coerce.number<number>().min(0).optional().nullable(),
  meetingUrl: WebLinkSchema.optional().nullable(),
  pricingPackages: z.array(BatchPricingPackageInputSchema).optional(),
  // Optional legacy fields retained for historical/legacy test compatibility
  classTypeId: z.string().uuid('Valid Class Type ID is required').optional().nullable(),
  roomId: z.string().uuid('Valid Room ID is required').optional().nullable(),
  scheduleType: BatchScheduleTypeEnum.default('RECURRING_WEEKLY'),
  capacity: z.number().int().min(1, 'Capacity must be at least 1').optional().nullable(),
  sessionDurationMins: z.number().int().min(15).max(360).optional(),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).optional(),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Start time must be HH:mm (24-hour format)').optional().nullable(),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'End time must be HH:mm (24-hour format)').optional().nullable(),
});

export type CreateBatchRequest = z.input<typeof CreateBatchSchema>;

/** Create-batch input with cross-field checks (end after start). Use this for parsing requests. */
export const CreateBatchRequestSchema = CreateBatchSchema.superRefine((batch, ctx) => {
  if (!batch.startDate && batch.category !== 'YTTC') {
    ctx.addIssue({ code: 'custom', path: ['startDate'], message: 'Start date is required' });
  }
  if (batch.endDate && batch.startDate && Date.parse(batch.endDate) < Date.parse(batch.startDate)) {
    ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'End date must be on or after the start date' });
  }
  if (batch.startTime && batch.endTime && batch.endTime <= batch.startTime) {
    ctx.addIssue({ code: 'custom', path: ['endTime'], message: 'End time must be after the start time' });
  }
});

export const UpdateBatchSchema = z.object({
  name: z.string().trim().min(2).max(150).optional(),
  description: z.string().max(2000).optional().nullable(),
  branchId: z.string().uuid().optional(),
  category: BatchCategoryEnum.optional(),
  customCategoryLabel: z.string().trim().max(100).optional().nullable(),
  deliveryMode: DeliveryModeEnum.optional(),
  startDate: z.string().datetime().optional(),
  endDate: z.string().datetime().optional().nullable(),
  instructorId: z.string().uuid().optional().nullable(),
  defaultSequenceVersionId: z.string().uuid().optional().nullable(),
  status: BatchStatusEnum.optional(),
  dropInPrice: z.coerce.number<number>().min(0).optional().nullable(),
  meetingUrl: WebLinkSchema.optional().nullable(),
  pricingPackages: z.array(BatchPricingPackageInputSchema).optional(),
  classTypeId: z.string().uuid().optional().nullable(),
  roomId: z.string().uuid().optional().nullable(),
  capacity: z.number().int().min(1).optional().nullable(),
  sessionDurationMins: z.number().int().min(15).max(360).optional(),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).optional(),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional().nullable(),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional().nullable(),
});

export type UpdateBatchRequest = z.input<typeof UpdateBatchSchema>;

export const BatchDetailsSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  classTypeId: z.string().uuid().nullable(),
  classTypeName: z.string().nullable().optional(),
  branchId: z.string().uuid(),
  branchName: z.string().optional(),
  roomId: z.string().uuid().nullable(),
  roomName: z.string().nullable().optional(),
  roomMaxCapacity: z.number().nullable().optional(),
  instructorId: z.string().uuid().nullable(),
  instructorName: z.string().nullable().optional(),
  name: z.string(),
  description: z.string().nullable(),
  category: BatchCategoryEnum,
  customCategoryLabel: z.string().nullable(),
  batchModelVersion: z.number(),
  scheduleType: BatchScheduleTypeEnum,
  status: BatchStatusEnum,
  deliveryMode: DeliveryModeEnum.default('OFFLINE'),
  dropInPrice: z.number().nullable().optional(),
  meetingUrl: z.string().nullable().optional(),
  defaultSequenceVersion: SequenceVersionSummarySchema.nullable().optional(),
  pricingPackages: z.array(BatchPricingPackageSchema).optional(),
  weeklySlots: z.array(BatchWeeklySlotDetailsSchema).optional(),
  startDate: z.string(),
  endDate: z.string().nullable(),
  capacity: z.number().nullable(),
  sessionDurationMins: z.number(),
  daysOfWeek: z.array(z.number()),
  startTime: z.string().nullable(),
  endTime: z.string().nullable(),
  sessionCount: z.number().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type BatchDetails = z.infer<typeof BatchDetailsSchema>;

export const BatchListQuerySchema = z.object({
  search: z.string().optional(),
  branchId: z.string().uuid().optional(),
  classTypeId: z.string().uuid().optional(),
  instructorId: z.string().uuid().optional(),
  category: BatchCategoryEnum.optional(),
  deliveryMode: DeliveryModeEnum.optional(),
  status: BatchStatusEnum.optional(),
  page: z.coerce.number<number>().int().min(1).default(1),
  limit: z.coerce.number<number>().int().min(1).max(100).default(50),
});

export type BatchListQuery = z.input<typeof BatchListQuerySchema>;

// ----------------------------------------------------------------------------
// Sessions & Calendar Scheduling
// ----------------------------------------------------------------------------
export const SessionStatusEnum = z.enum(['SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']);
export type SessionStatusType = z.infer<typeof SessionStatusEnum>;

export const StudentAccessConfigSchema = z.object({
  classTimeAccess: z.boolean(),
  viewSequence: z.boolean(),
  livePresentation: z.boolean(),
}).strict();

export function effectiveStudentAccessConfig(raw: unknown) {
  if (raw == null) return { classTimeAccess: true, viewSequence: true, livePresentation: true };
  const parsed = StudentAccessConfigSchema.safeParse(raw);
  return parsed.success ? parsed.data : { classTimeAccess: false, viewSequence: false, livePresentation: false };
}

export const SessionDetailsSchema = z.object({
  studentAccessConfig: StudentAccessConfigSchema.optional(),
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  batchId: z.string().uuid().nullable(),
  batchName: z.string().optional().nullable(),
  sourceWeeklySlotId: z.string().uuid().nullable().optional(),
  recurrenceDate: z.string().nullable().optional(),
  classTypeId: z.string().uuid().nullable(),
  classTypeName: z.string(),
  branchId: z.string().uuid(),
  branchName: z.string(),
  roomId: z.string().uuid().nullable(),
  roomName: z.string(),
  instructorId: z.string().uuid(),
  instructorName: z.string(),
  title: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  attachedSequenceVersionId: z.string().uuid().nullable().optional(),
  attachedSequenceVersion: SequenceVersionSummarySchema.nullable().optional(),
  sessionDate: z.string(), // ISO string YYYY-MM-DD
  startTimestamp: z.string(), // ISO UTC
  endTimestamp: z.string(), // ISO UTC
  capacity: z.number(),
  status: SessionStatusEnum,
  deliveryMode: DeliveryModeEnum.default('OFFLINE'),
  dropInPrice: z.number().nullable().optional(),
  meetingUrl: z.string().nullable().optional(),
  cancellationReason: z.string().nullable(),
  notes: z.string().nullable(),
  isManualOverride: z.boolean().optional(),
  overriddenFields: z.array(z.string()).optional(),
  isMakeup: z.boolean().optional(),
  originalSessionId: z.string().uuid().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type SessionDetails = z.infer<typeof SessionDetailsSchema>;

export const UpdateSessionInstanceSchema = z.object({
  studentAccessConfig: StudentAccessConfigSchema.optional(),
  roomId: z.string().uuid().optional(),
  instructorId: z.string().uuid().optional(),
  startTimestamp: z.string().datetime().optional(),
  endTimestamp: z.string().datetime().optional(),
  capacity: z.number().int().min(1).optional(),
  status: SessionStatusEnum.optional(),
  deliveryMode: DeliveryModeEnum.optional(),
  dropInPrice: z.coerce.number<number>().min(0).optional().nullable(),
  meetingUrl: WebLinkSchema.optional().nullable(),
  notes: z.string().max(1000).optional().nullable(),
  title: z.string().trim().max(150).optional().nullable(),
  description: z.string().trim().max(2000).optional().nullable(),
  attachedSequenceVersionId: z.string().uuid().optional().nullable(),
});

export type UpdateSessionInstanceRequest = z.input<typeof UpdateSessionInstanceSchema>;

export const CreateMakeupSessionSchema = z.object({
  batchId: z.string().uuid('Valid Batch ID is required'),
  originalSessionId: z.string().uuid().optional().nullable(),
  startTimestamp: z.string().datetime('Valid start timestamp UTC is required'),
  endTimestamp: z.string().datetime('Valid end timestamp UTC is required'),
  instructorId: z.string().uuid().optional().nullable(),
  attachedSequenceVersionId: z.string().uuid().optional().nullable(),
  title: z.string().trim().max(150).optional().nullable(),
  description: z.string().trim().max(2000).optional().nullable(),
  deliveryMode: DeliveryModeEnum.optional(),
  meetingUrl: WebLinkSchema.optional().nullable(),
  notes: z.string().max(1000).optional().nullable(),
}).refine((v) => new Date(v.startTimestamp) < new Date(v.endTimestamp), {
  message: 'Start timestamp must be strictly before end timestamp',
  path: ['endTimestamp'],
});

export type CreateMakeupSessionRequest = z.input<typeof CreateMakeupSessionSchema>;

export const CancelSessionInstanceSchema = z.object({
  cancellationReason: z.string().min(2, 'Cancellation reason is required').max(255),
});

export type CancelSessionInstanceRequest = z.input<typeof CancelSessionInstanceSchema>;

export const SessionCalendarQuerySchema = z.object({
  startDate: z.string().datetime('Valid start date UTC is required'),
  endDate: z.string().datetime('Valid end date UTC is required'),
  batchId: z.string().uuid().optional(),
  branchId: z.string().uuid().optional(),
  roomId: z.string().uuid().optional(),
  instructorId: z.string().uuid().optional(),
  classTypeId: z.string().uuid().optional(),
  status: SessionStatusEnum.optional(),
});

export type SessionCalendarQuery = z.infer<typeof SessionCalendarQuerySchema>;

export const GenerateSessionsSchema = z.object({
  batchId: z.string().uuid(),
  upToDate: z.string().datetime(), // generate up to this date
});

export type GenerateSessionsRequest = z.input<typeof GenerateSessionsSchema>;

// Instructor Summary for Dropdowns
export const InstructorSummarySchema = z.object({
  id: z.string().uuid(), // user.id
  fullName: z.string(),
  email: z.string(),
  role: z.string(),
  phone: z.string().nullable().optional(),
  displayName: z.string().nullable().optional(),
  bio: z.string().nullable().optional(),
  certifications: z.array(z.string()).optional(),
  teachingStyles: z.array(z.string()).optional(),
  payModel: z.string().nullable().optional(),
  hourlyRate: z.number().nullable().optional(),
  perSessionRate: z.number().nullable().optional(),
  monthlySalary: z.number().nullable().optional(),
  assignedBatchesCount: z.number().int().optional(),
  upcomingSessionsCount: z.number().int().optional(),
});

export type InstructorSummary = z.infer<typeof InstructorSummarySchema>;

export const UpdateInstructorProfileSchema = z.object({
  displayName: z.string().min(2).max(120),
  bio: z.string().max(1500).optional().nullable(),
  certifications: z.array(z.string().min(1)).default([]),
  teachingStyles: z.array(z.string().min(1)).default([]),
  isActive: z.boolean().default(true),
});

export type UpdateInstructorProfileRequest = z.input<typeof UpdateInstructorProfileSchema>;

export const InstructorProfileDetailsSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  userId: z.string().uuid(),
  displayName: z.string(),
  bio: z.string().nullable(),
  certifications: z.array(z.string()),
  teachingStyles: z.array(z.string()),
  isActive: z.boolean(),
});

export type InstructorProfileDetails = z.infer<typeof InstructorProfileDetailsSchema>;

export const InstructorBatchSummarySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  category: BatchCategoryEnum,
  customCategoryLabel: z.string().nullable(),
  deliveryMode: DeliveryModeEnum,
  status: BatchStatusEnum,
  branchId: z.string().uuid(),
  branchName: z.string(),
  isDefaultTeacher: z.boolean(),
  hasSubstituteSessions: z.boolean(),
  upcomingSessionCount: z.number().int(),
  defaultSequenceVersion: SequenceVersionSummarySchema.nullable(),
});

export type InstructorBatchSummary = z.infer<typeof InstructorBatchSummarySchema>;

export const InstructorHubSessionSchema = SessionDetailsSchema.extend({
  isSubstitute: z.boolean().optional(),
  conductorV2SessionId: z.string().uuid().nullable().optional(),
  actions: z.object({
    canStart: z.boolean(),
    canComplete: z.boolean(),
    canLaunchSequence: z.boolean(),
    canJoinLive: z.boolean(),
    canTakeAttendance: z.boolean(),
  }).optional(),
});

export type InstructorHubSession = z.infer<typeof InstructorHubSessionSchema>;

export const InstructorHubResponseSchema = z.object({
  profile: InstructorProfileDetailsSchema.nullable(),
  myBatches: z.array(InstructorBatchSummarySchema).optional(),
  todaySessions: z.array(InstructorHubSessionSchema).optional(),
  upcomingSessions: z.array(InstructorHubSessionSchema),
  recentCompletedSessions: z.array(InstructorHubSessionSchema),
  stats: z.object({
    upcomingCount: z.number(),
    completedCount: z.number(),
    totalTeachingHours: z.number(),
    todayCount: z.number().optional(),
    batchCount: z.number().optional(),
  }),
});

export type InstructorHubResponse = z.infer<typeof InstructorHubResponseSchema>;

// ----------------------------------------------------------------------------
// V2 Prompt 3: Batch Enrollment & Session-Based Attendance
// ----------------------------------------------------------------------------

export const BatchEnrollmentStatusEnum = z.enum(['ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED']);
export type BatchEnrollmentStatusType = z.infer<typeof BatchEnrollmentStatusEnum>;

export const SessionAttendanceStatusEnum = z.enum(['PRESENT', 'ABSENT', 'LATE', 'EXCUSED']);
export type SessionAttendanceStatusType = z.infer<typeof SessionAttendanceStatusEnum>;

export const SessionAttendanceSourceEnum = z.enum(['ROSTER', 'ADMIN_CORRECTION', 'LEGACY_MIGRATION', 'FACE']);
export type SessionAttendanceSourceType = z.infer<typeof SessionAttendanceSourceEnum>;

export const CreateBatchEnrollmentSchema = z.object({
  studentId: z.string().uuid('Valid student ID is required'),
  pricingPackageId: z.string().uuid().optional().nullable(),
  enrolledAt: z.string().datetime().optional(),
  startDate: z.string().datetime().optional().nullable(),
  endDate: z.string().datetime().optional().nullable(),
  notes: z.string().trim().max(1500).optional().nullable(),
}).refine(
  (v) => !v.startDate || !v.endDate || new Date(v.startDate) <= new Date(v.endDate),
  { message: 'Enrollment start date cannot be after end date', path: ['endDate'] }
);

export type CreateBatchEnrollmentRequest = z.input<typeof CreateBatchEnrollmentSchema>;

export const UpdateBatchEnrollmentSchema = z.object({
  pricingPackageId: z.string().uuid().optional().nullable(),
  startDate: z.string().datetime().optional().nullable(),
  endDate: z.string().datetime().optional().nullable(),
  notes: z.string().trim().max(1500).optional().nullable(),
}).refine(
  (v) => !v.startDate || !v.endDate || new Date(v.startDate) <= new Date(v.endDate),
  { message: 'Enrollment start date cannot be after end date', path: ['endDate'] }
);

export type UpdateBatchEnrollmentRequest = z.input<typeof UpdateBatchEnrollmentSchema>;

export const TransitionBatchEnrollmentSchema = z.object({
  status: BatchEnrollmentStatusEnum,
  reason: z.string().trim().max(500).optional().nullable(),
});

export type TransitionBatchEnrollmentRequest = z.input<typeof TransitionBatchEnrollmentSchema>;

// ---------------------------------------------------------------------------
// Batch fees: regular (monthly) classes and fixed-duration batches.
// An enrollment's endDate is "paid until". Recording a fee payment extends it
// by the plan's duration and creates a PaymentTransaction (shows in Finance).
// ---------------------------------------------------------------------------

export const EnrollmentFeeStatusEnum = z.enum(['PAID', 'DUE_SOON', 'OVERDUE', 'NOT_SET', 'COMPLETE']);
export type EnrollmentFeeStatus = z.infer<typeof EnrollmentFeeStatusEnum>;

export const RecordEnrollmentPaymentSchema = z.object({
  /** Plan being paid for. Defaults to the enrollment's current plan. */
  pricingPackageId: z.string().uuid().optional().nullable(),
  /** Defaults to the plan's price. */
  amount: z.number().positive().max(10_000_000).optional(),
  paymentMode: z.enum(['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'ONLINE']),
  utrReference: z.string().trim().max(120).optional().nullable(),
  /** First day this payment covers (YYYY-MM-DD). Defaults to the day after "paid until". */
  periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  /** Leaderboard discount used for this fee. `amount` already has it taken off; without an amount it is taken off the plan's price. */
  prizeId: z.string().uuid().optional().nullable(),
  idempotencyKey: z.string().min(8).max(100),
});
export type RecordEnrollmentPaymentRequest = z.input<typeof RecordEnrollmentPaymentSchema>;

export interface EnrollmentFeeRow {
  enrollmentId: string;
  enrollmentStatus: string;
  studentId: string;
  studentName: string;
  studentPhone: string;
  batchId: string;
  batchName: string;
  branchName: string;
  /** True when the batch runs for a fixed period (has an end date). */
  fixedDuration: boolean;
  batchEndDate: string | null;
  pricingPackageId: string | null;
  packageName: string | null;
  packagePrice: number | null;
  packageDurationDays: number | null;
  currency: string;
  /** Last day covered by payments (YYYY-MM-DD), or null when nothing is recorded. */
  paidUntil: string | null;
  /** Days from today to paidUntil; negative when overdue. */
  daysLeft: number | null;
  feeStatus: EnrollmentFeeStatus;
  lastPayment: { amount: number; paidAt: string; paymentMode: string; receiptNumber: string | null } | null;
  totalPaid: number;
  /** Best leaderboard discount this student has not used yet. */
  prize: import('./leaderboard.js').LeaderboardPrizeView | null;
}

export interface EnrollmentPaymentRow {
  id: string;
  receiptNumber: string | null;
  amount: number;
  currency: string;
  paymentMode: string;
  utrReference: string | null;
  paidAt: string;
  periodStart: string | null;
  periodEnd: string | null;
  notes: string | null;
}

export interface BatchFeesSummary {
  today: string;
  dueSoonDays: number;
  counts: Record<EnrollmentFeeStatus, number>;
  overdueAmount: number;
  dueSoonAmount: number;
  collectedThisMonth: number;
  currency: string;
  rows: EnrollmentFeeRow[];
}

export const BatchEnrollmentListQuerySchema = z.object({
  status: BatchEnrollmentStatusEnum.optional(),
  search: z.string().trim().max(120).optional(),
  page: z.coerce.number<number>().int().min(1).default(1),
  limit: z.coerce.number<number>().int().min(1).max(100).default(50),
});

export type BatchEnrollmentListQuery = z.input<typeof BatchEnrollmentListQuerySchema>;

export const BatchEnrollmentDetailsSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  branchId: z.string().uuid(),
  branchName: z.string(),
  batchId: z.string().uuid(),
  batchName: z.string(),
  studentId: z.string().uuid(),
  studentName: z.string(),
  studentPhone: z.string(),
  studentEmail: z.string().nullable(),
  hasHealthAlert: z.boolean(),
  pricingPackageId: z.string().uuid().nullable(),
  pricingPackage: z.object({
    id: z.string().uuid(),
    label: z.string(),
    intervalType: BatchPricingIntervalEnum,
    durationDays: z.number().int(),
    effectivePrice: z.number(),
    currency: z.string(),
  }).nullable(),
  status: BatchEnrollmentStatusEnum,
  enrolledAt: z.string(),
  startDate: z.string().nullable(),
  endDate: z.string().nullable(),
  pausedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  cancelledAt: z.string().nullable(),
  cancellationReason: z.string().nullable(),
  notes: z.string().nullable(),
  createdByUserId: z.string().uuid().nullable(),
  legacySourceType: z.string().nullable(),
  legacySourceId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type BatchEnrollmentDetails = z.infer<typeof BatchEnrollmentDetailsSchema>;

export const MarkSessionAttendanceSchema = z.object({
  status: SessionAttendanceStatusEnum,
  notes: z.string().trim().max(1000).optional().nullable(),
});

export type MarkSessionAttendanceRequest = z.input<typeof MarkSessionAttendanceSchema>;

export const BulkMarkSessionAttendanceSchema = z.object({
  records: z.array(
    z.object({
      studentId: z.string().uuid(),
      status: SessionAttendanceStatusEnum,
      notes: z.string().trim().max(1000).optional().nullable(),
    })
  ).min(1, 'Provide at least one student attendance entry'),
});

export type BulkMarkSessionAttendanceRequest = z.input<typeof BulkMarkSessionAttendanceSchema>;

export const SessionAttendanceRecordSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  sessionInstanceId: z.string().uuid(),
  batchEnrollmentId: z.string().uuid().nullable(),
  studentId: z.string().uuid(),
  studentName: z.string(),
  studentPhone: z.string(),
  status: SessionAttendanceStatusEnum,
  source: SessionAttendanceSourceEnum,
  recordedAt: z.string(),
  recordedByUserId: z.string().uuid().nullable(),
  recordedByName: z.string().nullable(),
  notes: z.string().nullable(),
  sessionDate: z.string().optional(),
  sessionTitle: z.string().nullable().optional(),
  batchId: z.string().uuid().nullable().optional(),
  batchName: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type SessionAttendanceRecordDetails = z.infer<typeof SessionAttendanceRecordSchema>;

const OnlineClassTimeSchema = z.object({ joinedAt: z.string(), lastSeenAt: z.string(), seconds: z.number(), joins: z.number().int(), classSeconds: z.number() });

export const SessionAttendanceRosterItemSchema = z.object({
  enrollmentId: z.string().uuid().nullable(),
  enrollmentStatus: BatchEnrollmentStatusEnum.nullable(),
  studentId: z.string().uuid(),
  studentName: z.string(),
  studentPhone: z.string(),
  studentEmail: z.string().nullable(),
  hasHealthAlert: z.boolean(),
  attendance: SessionAttendanceRecordSchema.nullable(),
  online: OnlineClassTimeSchema.nullable().optional(),
});

export type SessionAttendanceRosterItem = z.infer<typeof SessionAttendanceRosterItemSchema>;

export const SessionAttendanceRosterResponseSchema = z.object({
  session: SessionDetailsSchema,
  eligibleStudents: z.array(SessionAttendanceRosterItemSchema),
  summary: z.object({
    totalEligible: z.number().int(),
    present: z.number().int(),
    absent: z.number().int(),
    late: z.number().int(),
    excused: z.number().int(),
    unmarked: z.number().int(),
  }),
  /** Teachers in the video room of an online class. */
  staffOnline: z.array(OnlineClassTimeSchema.extend({ name: z.string() })).optional(),
});

export type SessionAttendanceRosterResponse = z.infer<typeof SessionAttendanceRosterResponseSchema>;

export const BatchAttendanceSummarySchema = z.object({
  batchId: z.string().uuid(),
  activeEnrollments: z.number().int(),
  totalEnrollments: z.number().int(),
  totalSessions: z.number().int(),
  completedSessions: z.number().int(),
  attendanceCounts: z.object({
    present: z.number().int(),
    absent: z.number().int(),
    late: z.number().int(),
    excused: z.number().int(),
    totalMarked: z.number().int(),
  }),
});

export type BatchAttendanceSummary = z.infer<typeof BatchAttendanceSummarySchema>;
