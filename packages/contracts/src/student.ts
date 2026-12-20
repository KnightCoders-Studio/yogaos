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

export const StudentTokenLoginSchema = z.object({
  joinToken: z.string().min(4, 'Join token is required'),
});
export type StudentTokenLoginInput = z.input<typeof StudentTokenLoginSchema>;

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

export const StudentRequestPlanSchema = z.object({
  membershipPlanId: z.string().uuid('Valid plan ID is required'),
});
export type StudentRequestPlanInput = z.input<typeof StudentRequestPlanSchema>;

export const StudentBuyPlanSchema = z.object({
  membershipPlanId: z.string().uuid('Valid plan ID is required'),
  paymentMode: z.enum(['UPI', 'CARD', 'BANK_TRANSFER', 'ONLINE', 'CASH']).default('UPI'),
  payNow: z.boolean().default(true),
  utrReference: z.string().max(100).optional(),
});
export type StudentBuyPlanInput = z.input<typeof StudentBuyPlanSchema>;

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
  availablePlans: z
    .array(
      z.object({
        id: z.string().uuid(),
        name: z.string(),
        description: z.string().nullable(),
        planType: z.string(),
        price: z.number(),
        taxRatePercent: z.number(),
        validityDays: z.number().int(),
        creditCount: z.number().int().nullable(),
        attendanceMode: z.enum(['OFFLINE', 'ONLINE']).nullable().optional(),
        batchId: z.string().uuid().nullable().optional(),
        batchName: z.string().nullable().optional(),
        batchScheduleLabel: z.string().nullable().optional(),
        autoEnrollClasses: z.boolean().optional(),
        yogaStyle: z.string().nullable().optional(),
        imageUrl: z.string().nullable().optional(),
        includedYogaTopics: z.array(z.string()).optional(),
        classTypeName: z.string().nullable().optional(),
        courseLevel: z.string().nullable().optional(),
        instructorName: z.string().nullable().optional(),
      })
    )
    .optional(),
  memberships: z.array(
    z.object({
      id: z.string().uuid(),
      planName: z.string(),
      planType: z.string(),
      attendanceMode: z.enum(['OFFLINE', 'ONLINE']).nullable().optional(),
      status: z.string(),
      startDate: z.string(),
      expiryDate: z.string(),
      remainingCredits: z.number().int().nullable(),
      totalCredits: z.number().int().nullable(),
      batchId: z.string().uuid().nullable().optional(),
      batchName: z.string().nullable().optional(),
      autoEnrollClasses: z.boolean().optional(),
    })
  ),
  wallet: z
    .object({
      totalAvailableCredits: z.number().int(),
      hasUnlimitedPass: z.boolean(),
      totalAllocatedCredits: z.number().int(),
      totalUsedCredits: z.number().int(),
      activePassCount: z.number().int(),
      nextExpiryDate: z.string().nullable(),
      ledger: z.array(
        z.object({
          id: z.string().uuid(),
          entryType: z.string(),
          creditsDelta: z.number().int(),
          balanceAfter: z.number().int(),
          reason: z.string().nullable(),
          planName: z.string(),
          createdAt: z.string(),
        })
      ),
    })
    .optional(),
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
