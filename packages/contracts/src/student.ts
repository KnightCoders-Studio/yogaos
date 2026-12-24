import { z } from 'zod';
import { phoneField } from './common.js';

export const StudentStatusEnum = z.enum(['LEAD', 'TRIAL', 'ACTIVE', 'INACTIVE', 'SUSPENDED']);
export type StudentStatusType = z.infer<typeof StudentStatusEnum>;

export const StudentHealthDisclaimerInputSchema = z.object({
  injurySummary: z.string().max(255).optional().nullable(),
  healthNotes: z.string().max(5000, 'Health notes cannot exceed 5000 characters').min(1, 'Health notes text is required'),
  hasPregnancyAlert: z.boolean().default(false),
  consentSigned: z.boolean().default(true),
});

export type StudentHealthDisclaimerInput = z.infer<typeof StudentHealthDisclaimerInputSchema>;

export const StudentConsentInputSchema = z.object({
  consentType: z.string().min(2).max(100), // LIABILITY_WAIVER, GENERAL_TERMS, etc.
  version: z.string().default('1.0'),
  isAgreed: z.boolean().default(true),
});

export type StudentConsentInput = z.infer<typeof StudentConsentInputSchema>;

export const CreateStudentSchema = z.object({
  homeBranchId: z.string().uuid('Valid home branch ID is required'),
  fullName: z.string().min(2, 'Full name must be at least 2 characters').max(150),
  mobilePhone: phoneField('Enter a valid mobile number (8–15 digits)'),
  email: z.string().email('Invalid email address').optional().nullable(),
  dateOfBirth: z.string().datetime().optional().nullable(),
  gender: z.string().max(32).optional().nullable(),
  emergencyContactName: z.string().min(2, 'Emergency contact name is required').max(150),
  emergencyContactPhone: phoneField('Enter a valid emergency contact phone (8–15 digits)'),
  emergencyContactRelation: z.string().min(2, 'Emergency contact relation is required').max(64),
  status: StudentStatusEnum.optional().default('ACTIVE'),
  billingAddress: z.record(z.string(), z.any()).optional().nullable(),
  billingStateCode: z.string().length(2).optional().nullable(),
  initialConsent: StudentConsentInputSchema.optional(),
  healthDisclaimer: StudentHealthDisclaimerInputSchema.optional(),
});

export type CreateStudentRequest = z.input<typeof CreateStudentSchema>;

export const UpdateStudentSchema = z.object({
  homeBranchId: z.string().uuid().optional(),
  fullName: z.string().min(2).max(150).optional(),
  mobilePhone: phoneField('Enter a valid mobile number (8–15 digits)').optional(),
  email: z.string().email().optional().nullable(),
  dateOfBirth: z.string().datetime().optional().nullable(),
  gender: z.string().max(32).optional().nullable(),
  emergencyContactName: z.string().min(2).max(150).optional(),
  emergencyContactPhone: phoneField('Enter a valid emergency contact phone (8–15 digits)').optional(),
  emergencyContactRelation: z.string().min(2).max(64).optional(),
  status: StudentStatusEnum.optional(),
  billingAddress: z.record(z.string(), z.any()).optional().nullable(),
  billingStateCode: z.string().length(2).optional().nullable(),
});

export type UpdateStudentRequest = z.input<typeof UpdateStudentSchema>;

export const StudentHealthDisclaimerDetailsSchema = z.object({
  id: z.string().uuid(),
  injurySummary: z.string().nullable(),
  healthNotes: z.string(), // Decrypted for authorized roles
  hasPregnancyAlert: z.boolean(),
  consentSigned: z.boolean(),
  consentTimestamp: z.string(),
  updatedAt: z.string(),
});

export type StudentHealthDisclaimerDetails = z.infer<typeof StudentHealthDisclaimerDetailsSchema>;

export const StudentConsentDetailsSchema = z.object({
  id: z.string().uuid(),
  consentType: z.string(),
  version: z.string(),
  isAgreed: z.boolean(),
  agreedAt: z.string(),
  ipAddress: z.string().nullable(),
});

export type StudentConsentDetails = z.infer<typeof StudentConsentDetailsSchema>;

export const StudentActivityDetailsSchema = z.object({
  id: z.string().uuid(),
  activityType: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  performedByName: z.string().optional().nullable(),
  metadata: z.record(z.string(), z.any()).optional().nullable(),
  createdAt: z.string(),
});

export type StudentActivityDetails = z.infer<typeof StudentActivityDetailsSchema>;

export const CreateStudentNoteSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().min(1).max(2000),
});

export type CreateStudentNoteRequest = z.infer<typeof CreateStudentNoteSchema>;

export const StudentLoginAccessStatusEnum = z.enum([
  'NOT_ACTIVATED',
  'ACTIVATION_PENDING',
  'ACTIVE',
]);
export type StudentLoginAccessStatus = z.infer<typeof StudentLoginAccessStatusEnum>;

export const OwnerStudentPasswordSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('manual'), password: z.string().regex(/^[0-9]{8}$/, 'Password must contain exactly 8 digits') }).strict(),
  z.object({ mode: z.literal('generate') }).strict(),
]);
export type OwnerStudentPasswordInput = z.infer<typeof OwnerStudentPasswordSchema>;

export const OwnerStudentPasswordResultSchema = z.object({
  loginId: z.string(),
  configured: z.literal(true),
  generatedPassword: z.string().optional(),
});
export type OwnerStudentPasswordResult = z.infer<typeof OwnerStudentPasswordResultSchema>;

export const StudentLoginAccessSummarySchema = z.object({
  loginId: z.string().optional(),
  passwordConfigured: z.boolean().optional(),
  ownerPasswordManaged: z.boolean().optional(),
  canManagePassword: z.boolean().optional(),
  studentId: z.string().uuid(),
  fullName: z.string(),
  mobilePhone: z.string(),
  email: z.string().nullable(),
  status: StudentLoginAccessStatusEnum,
  hasPortalPin: z.boolean(),
  hasAcademyAccount: z.boolean(),
  pendingActivationExpiresAt: z.string().nullable(),
  pendingActivationPurpose: z.enum(['ACTIVATE', 'PIN_RESET']).nullable(),
  lastDeliveryStatus: z.string().nullable(),
});
export type StudentLoginAccessSummary = z.infer<typeof StudentLoginAccessSummarySchema>;

export const StudentActivationActionResponseSchema = z.object({
  status: StudentLoginAccessStatusEnum,
  purpose: z.enum(['ACTIVATE', 'PIN_RESET']),
  deliveryStatus: z.enum(['DELIVERY_NOT_CONFIGURED', 'LOCAL_DEBUG_ISSUED', 'SENT']),
  expiresAt: z.string(),
  message: z.string(),
  devActivationToken: z.string().optional(),
  devActivationPath: z.string().optional(),
});
export type StudentActivationActionResponse = z.infer<
  typeof StudentActivationActionResponseSchema
>;

export const CompleteStudentActivationSchema = z.object({
  token: z.string().trim().min(16, 'Activation token is required').max(200),
  pinOrPassword: z
    .string()
    .trim()
    .min(4, 'PIN or password must be at least 4 characters')
    .max(64, 'PIN or password must be at most 64 characters'),
});
export type CompleteStudentActivationInput = z.infer<typeof CompleteStudentActivationSchema>;

export const StudentEmailLoginSchema = z.object({
  email: z.string().trim().email('Valid email address is required'),
  password: z.string().min(1, 'Password is required'),
  studioSlug: z.string().trim().min(1).optional(),
});
export type StudentEmailLoginInput = z.infer<typeof StudentEmailLoginSchema>;

export const ProvisionLocalTestStudentLoginSchema = z.object({
  email: z.string().trim().email('Valid email address is required').optional(),
});
export type ProvisionLocalTestStudentLoginInput = z.infer<
  typeof ProvisionLocalTestStudentLoginSchema
>;

export const StudentSummarySchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  homeBranchId: z.string().uuid(),
  homeBranchName: z.string().optional(),
  fullName: z.string(),
  mobilePhone: z.string(),
  email: z.string().nullable(),
  status: StudentStatusEnum,
  hasHealthAlert: z.boolean().optional(),
  cautionBadge: z.string().optional(), // Non-clinical caution badge for front desk
  enrollmentStatus: z.enum(['ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED', 'NONE']).optional(),
  activeBatchNames: z.array(z.string()).optional(),
  isYttcTrainee: z.boolean().optional(),
  loginAccessStatus: StudentLoginAccessStatusEnum.optional(),
  hasPortalPin: z.boolean().optional(),
  hasAcademyAccount: z.boolean().optional(),
  attendanceSummary: z.object({
    present: z.number().int(),
    absent: z.number().int(),
    late: z.number().int(),
    excused: z.number().int(),
    totalMarked: z.number().int(),
  }).optional(),
  createdAt: z.string(),
});

export type StudentSummary = z.infer<typeof StudentSummarySchema>;

export const StudentDetailsSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  homeBranchId: z.string().uuid(),
  homeBranchName: z.string().optional(),
  fullName: z.string(),
  mobilePhone: z.string(),
  email: z.string().nullable(),
  dateOfBirth: z.string().nullable(),
  gender: z.string().nullable(),
  emergencyContactName: z.string(),
  emergencyContactPhone: z.string(),
  emergencyContactRelation: z.string(),
  status: StudentStatusEnum,
  isYttcTrainee: z.boolean().optional(),
  billingAddress: z.record(z.string(), z.any()).optional().nullable(),
  billingStateCode: z.string().nullable(),
  hasHealthAlert: z.boolean().optional(),
  cautionBadge: z.string().optional(),
  healthDisclaimer: StudentHealthDisclaimerDetailsSchema.optional().nullable(), // Null for RECEPTIONIST / omitted for ACCOUNTANT
  consents: z.array(StudentConsentDetailsSchema).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type StudentDetails = z.infer<typeof StudentDetailsSchema>;

export const StudentListQuerySchema = z.object({
  search: z.string().optional(),
  branchId: z.string().uuid().optional(),
  status: StudentStatusEnum.optional(),
  page: z.coerce.number<number>().int().min(1).default(1),
  limit: z.coerce.number<number>().int().min(1).max(100).default(20),
});

export type StudentListQuery = z.input<typeof StudentListQuerySchema>;

// ----------------------------------------------------------------------------
// Student Portal Auth & Attendance/Streak Tracking Schemas
// ----------------------------------------------------------------------------
export const StudentTrackingOutcomeEnum = z.enum([
  'ATTEMPTED',
  'IN_PROGRESS',
  'LEFT_EARLY',
  'MISSED',
  'UPCOMING',
  'CANCELLED',
]);
export type StudentTrackingOutcome = z.infer<typeof StudentTrackingOutcomeEnum>;

export const StudentTrackingSummarySchema = z.object({
  currentStreak: z.number().int(),
  bestStreak: z.number().int(),
  attendedCount: z.number().int(),
  inProgressCount: z.number().int().optional(),
  leftEarlyCount: z.number().int().optional(),
  missedCount: z.number().int(),
  upcomingCount: z.number().int(),
  cancelledCount: z.number().int(),
  totalScheduledCount: z.number().int(),
  attendanceRate: z.number().int(),
});

export type StudentTrackingSummary = z.infer<typeof StudentTrackingSummarySchema>;

export const StudentTrackedBookingSchema = z.object({
  bookingId: z.string().uuid(),
  sessionInstanceId: z.string().uuid(),
  joinToken: z.string(),
  className: z.string(),
  branchName: z.string(),
  roomName: z.string(),
  instructorName: z.string(),
  sessionDate: z.string(),
  startTimestamp: z.string(),
  endTimestamp: z.string(),
  sessionStatus: z.string(),
  bookingStatus: z.string(),
  deliveryMode: z.enum(['OFFLINE', 'ONLINE', 'HYBRID']).optional(),
  attendanceMode: z.enum(['OFFLINE', 'ONLINE', 'HYBRID']).optional(),
  dropInPrice: z.number().nullable().optional(),
  trackingOutcome: StudentTrackingOutcomeEnum,
  missReason: z.string().nullable(),
  isLiveNow: z.boolean(),
  checkedInAt: z.string().nullable(),
  checkedOutAt: z.string().nullable().optional(),
  attendedMinutes: z.number().int().optional(),
  completionStatus: z.string().nullable().optional(),
  checkInMethod: z.string().nullable(),
  meetingUrl: z.string().nullable(),
  liveRoomUrl: z.string().nullable().optional(),
});

export type StudentTrackedBooking = z.infer<typeof StudentTrackedBookingSchema>;

export const StudentTrackingResponseSchema = z.object({
  studentId: z.string().uuid(),
  studentName: z.string(),
  tracking: StudentTrackingSummarySchema,
  records: z.array(StudentTrackedBookingSchema),
});

export type StudentTrackingResponse = z.infer<typeof StudentTrackingResponseSchema>;

export const StudentRequestOtpSchema = z.object({
  mobilePhone: phoneField('Enter a valid mobile number (8–15 digits)'),
  studioSlug: z.string().optional(),
});
export type StudentRequestOtpInput = z.input<typeof StudentRequestOtpSchema>;

export const StudentVerifyOtpSchema = z.object({
  mobilePhone: phoneField('Enter a valid mobile number (8–15 digits)'),
  otp: z.string().min(4, 'OTP code is required').max(10),
  studioSlug: z.string().optional(),
});
export type StudentVerifyOtpInput = z.input<typeof StudentVerifyOtpSchema>;

export const StudentPortalBookSchema = z.object({
  sessionInstanceId: z.string().uuid('Valid session ID is required'),
  attendanceMode: z.enum(['OFFLINE', 'ONLINE']).optional(),
});
export type StudentPortalBookInput = z.input<typeof StudentPortalBookSchema>;

export const StudentPinLoginSchema = z.object({
  mobilePhone: phoneField('Enter a valid mobile number (8–15 digits)'),
  pinOrPassword: z.string().min(4, 'PIN or password is required').max(64),
  studioSlug: z.string().optional(),
});
export type StudentPinLoginInput = z.input<typeof StudentPinLoginSchema>;

export const SetStudentPinSchema = z.object({
  pinOrPassword: z.string().min(4, 'Minimum 4 characters required').max(64),
});
export type SetStudentPinInput = z.input<typeof SetStudentPinSchema>;

export const StudentPortalDashboardSchema = z.object({
  academyJourney: z.enum(['student','training','careers']).optional(),
  student: z.object({
    id: z.string().uuid(),
    fullName: z.string(),
    mobilePhone: z.string(),
    email: z.string().nullable(),
    status: z.string(),
    homeBranchName: z.string(),
    hasHealthAlert: z.boolean(),
    hasPortalPin: z.boolean().optional(),
  }),
  studio: z.object({
    id: z.string().uuid(),
    name: z.string(),
    slug: z.string(),
    timezone: z.string(),
  }),
  tracking: StudentTrackingSummarySchema,
  upcomingBookings: z.array(StudentTrackedBookingSchema),
  attemptedBookings: z.array(StudentTrackedBookingSchema),
  missedBookings: z.array(StudentTrackedBookingSchema),
  allBookings: z.array(StudentTrackedBookingSchema),
  availableSessions: z.array(
    z.object({
      id: z.string().uuid(),
      batchId: z.string().uuid().nullable().optional(),
      className: z.string(),
      branchName: z.string(),
      roomName: z.string(),
      instructorName: z.string(),
      startTimestamp: z.string(),
      endTimestamp: z.string(),
      capacity: z.number().int(),
      bookedCount: z.number().int(),
      alreadyBooked: z.boolean(),
      includedInCourse: z.boolean().optional(),
      availableAttendanceModes: z.array(z.enum(['OFFLINE', 'ONLINE'])).optional(),
      deliveryMode: z.enum(['OFFLINE', 'ONLINE', 'HYBRID']).optional(),
      dropInPrice: z.number().nullable().optional(),
      meetingUrl: z.string().nullable(),
    })
  ),
  feesSummary: z
    .object({
      totalBilled: z.number(),
      totalPaid: z.number(),
      pendingDue: z.number(),
      invoices: z.array(
        z.object({
          id: z.string().uuid(),
          invoiceNumber: z.string(),
          issueDate: z.string(),
          dueDate: z.string().nullable(),
          totalAmount: z.number(),
          amountPaid: z.number(),
          balanceDue: z.number(),
          status: z.string(),
          razorpayTestAvailable: z.boolean().optional(),
        })
      ),
      payments: z.array(
        z.object({
          id: z.string().uuid(),
          receiptNumber: z.string(),
          amount: z.number(),
          paymentMode: z.string(),
          paidAt: z.string(),
          utrReference: z.string().nullable(),
        })
      ),
    })
    .optional(),
});

export type StudentPortalDashboard = z.infer<typeof StudentPortalDashboardSchema>;

// ----------------------------------------------------------------------------
// Phase 5B: V2 Enrollment-Based Student Dashboard (no health/guardian leaks)
// ----------------------------------------------------------------------------

export const StudentV2WeeklySlotSchema = z.object({
  id: z.string().uuid(),
  dayOfWeek: z.number().int().min(0).max(6),
  startTime: z.string(),
  endTime: z.string(),
  title: z.string().nullable(),
  description: z.string().nullable(),
  instructorName: z.string().nullable(),
  isActive: z.boolean(),
});

export const StudentV2EnrollmentSchema = z.object({
  id: z.string().uuid(),
  batchId: z.string().uuid(),
  batchName: z.string(),
  batchDescription: z.string().nullable(),
  category: z.string(),
  customCategoryLabel: z.string().nullable(),
  deliveryMode: z.enum(['OFFLINE', 'ONLINE', 'HYBRID']),
  branchName: z.string(),
  defaultTeacherName: z.string().nullable(),
  status: z.enum(['ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED']),
  enrolledAt: z.string(),
  startDate: z.string().nullable(),
  endDate: z.string().nullable(),
  pricingPackageLabel: z.string().nullable(),
  weeklySlots: z.array(StudentV2WeeklySlotSchema),
});

export const StudentV2SessionSchema = z.object({
  id: z.string().uuid(),
  batchId: z.string().uuid(),
  batchName: z.string(),
  branchName: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  instructorName: z.string(),
  sessionDate: z.string(),
  startTimestamp: z.string(),
  endTimestamp: z.string(),
  deliveryMode: z.enum(['OFFLINE', 'ONLINE', 'HYBRID']),
  status: z.enum(['SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']),
  isMakeup: z.boolean(),
  cancellationReason: z.string().nullable(),
  sequenceTitle: z.string().nullable(),
  canJoinLive: z.boolean(),
  joinWindowState: z.enum(['NOT_APPLICABLE', 'UPCOMING', 'OPEN', 'ENDED', 'CANCELLED']),
  canViewLivePresentation: z.boolean().optional(),
  studentAccess: z.object({ classTimeAccess: z.boolean(), viewSequence: z.boolean(), livePresentation: z.boolean() }),
  /** Attendance once the class is over: attended, missed, excused, or not marked yet by the teacher. */
  attendanceStatus: z.enum(['ATTENDED', 'MISSED', 'EXCUSED', 'NOT_MARKED']).nullable().optional(),
});

export const StudentV2AttendanceItemSchema = z.object({
  id: z.string().uuid(),
  sessionInstanceId: z.string().uuid(),
  batchId: z.string().uuid().nullable(),
  batchName: z.string().nullable(),
  sessionDate: z.string(),
  sessionTitle: z.string(),
  status: z.enum(['PRESENT', 'ABSENT', 'LATE', 'EXCUSED']),
  recordedAt: z.string(),
  notes: z.string().nullable(),
});

export const UpdateStudentSelfProfileSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name is required').max(120).optional(),
    mobilePhone: z.string().trim().min(6, 'Valid mobile number is required').max(25).optional(),
    email: z.string().trim().email('Valid email address is required').nullable().optional(),
    dateOfBirth: z.string().nullable().optional(),
    gender: z.string().trim().max(40).nullable().optional(),
    billingAddress: z.record(z.string(), z.any()).nullable().optional(),
    emergencyContactName: z.string().trim().min(2, 'Emergency contact name is required').max(120).optional(),
    emergencyContactPhone: z.string().trim().min(6, 'Emergency contact phone is required').max(25).optional(),
    emergencyContactRelation: z.string().trim().min(1, 'Emergency contact relation is required').max(60).optional(),
  })
  .strict();

/** Name, photo (data URL) and studio of the signed-in student. */
export interface StudentSelfProfile {
  fullName: string;
  email: string | null;
  mobilePhone: string;
  joinedAt: string;
  studioName: string;
  branchName: string;
  timezone: string;
  photo: string | null;
}

export type UpdateStudentSelfProfileInput = z.infer<typeof UpdateStudentSelfProfileSchema>;

export const StudentV2DashboardSchema = z.object({
  student: z.object({
    id: z.string().uuid(),
    fullName: z.string(),
    mobilePhone: z.string(),
    email: z.string().nullable(),
    homeBranchName: z.string(),
    dateOfBirth: z.string().nullable().optional(),
    gender: z.string().nullable().optional(),
    status: StudentStatusEnum.optional(),
    joinedAt: z.string().optional(),
    billingAddress: z.record(z.string(), z.any()).nullable().optional(),
    billingStateCode: z.string().nullable().optional(),
    emergencyContactName: z.string().optional(),
    emergencyContactPhone: z.string().optional(),
    emergencyContactRelation: z.string().optional(),
  }),
  studio: z.object({
    id: z.string().uuid(),
    name: z.string(),
    slug: z.string(),
    timezone: z.string(),
  }),
  enrollments: z.array(StudentV2EnrollmentSchema),
  upcomingSessions: z.array(StudentV2SessionSchema),
  /** Finished classes from the last month, newest first. */
  pastSessions: z.array(StudentV2SessionSchema).optional(),
  nextClass: StudentV2SessionSchema.nullable(),
  attendanceHistory: z.array(StudentV2AttendanceItemSchema),
  attendanceSummary: z.object({
    present: z.number().int(),
    absent: z.number().int(),
    late: z.number().int(),
    excused: z.number().int(),
    totalMarked: z.number().int(),
  }),
});

export type StudentV2Dashboard = z.infer<typeof StudentV2DashboardSchema>;
