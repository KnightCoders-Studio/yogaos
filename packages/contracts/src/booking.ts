import { z } from 'zod';
import { DeliveryModeEnum } from './class.js';

export const AttendanceCompletionStatusEnum = z.enum([
  'IN_PROGRESS',
  'COMPLETED',
  'LEFT_EARLY',
]);
export type AttendanceCompletionStatusType = z.infer<typeof AttendanceCompletionStatusEnum>;

// ----------------------------------------------------------------------------
// Enums
// ----------------------------------------------------------------------------
export const BookingStatusEnum = z.enum([
  'BOOKED',
  'ATTENDED',
  'LATE_CANCEL',
  'NO_SHOW',
  'CANCELLED',
]);
export type BookingStatusType = z.infer<typeof BookingStatusEnum>;

export const BookingSourceEnum = z.enum([
  'FRONT_DESK',
  'ONLINE',
  'ADMIN_OVERRIDE',
]);
export type BookingSourceType = z.infer<typeof BookingSourceEnum>;

export const WaitlistStatusEnum = z.enum([
  'WAITING',
  'PROMOTED',
  'EXPIRED',
  'CANCELLED',
]);
export type WaitlistStatusType = z.infer<typeof WaitlistStatusEnum>;

export const CheckInMethodEnum = z.enum([
  'FRONT_DESK_ROSTER',
  'KIOSK',
  'ONLINE_TOKEN',
  'MANUAL_OVERRIDE',
]);
export type CheckInMethodType = z.infer<typeof CheckInMethodEnum>;

// ----------------------------------------------------------------------------
// Booking Schemas
// ----------------------------------------------------------------------------
export const CreateBookingSchema = z.object({
  sessionInstanceId: z.string().uuid('Valid session ID is required'),
  studentId: z.string().uuid('Valid student ID is required'),
  attendanceMode: z.enum(['OFFLINE', 'ONLINE']).optional(),
  source: BookingSourceEnum.default('FRONT_DESK'),
  notes: z.string().max(500).optional().nullable(),
});

export type CreateBookingRequest = z.input<typeof CreateBookingSchema>;

export const CancelBookingSchema = z.object({
  cancellationReason: z.string().max(255).optional().nullable(),
});

export type CancelBookingRequest = z.input<typeof CancelBookingSchema>;

export const TrackingOutcomeEnum = z.enum([
  'ATTEMPTED',
  'IN_PROGRESS',
  'LEFT_EARLY',
  'MISSED',
  'UPCOMING',
  'CANCELLED',
]);
export type TrackingOutcome = z.infer<typeof TrackingOutcomeEnum>;

export const BookingDetailsSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  sessionInstanceId: z.string().uuid(),
  studentId: z.string().uuid(),
  studentName: z.string(),
  studentPhone: z.string(),
  studentEmail: z.string().nullable().optional(),
  hasHealthCaution: z.boolean(),
  status: BookingStatusEnum,
  source: BookingSourceEnum,
  bookedAt: z.string(),
  cancelledAt: z.string().nullable(),
  cancellationReason: z.string().nullable(),
  notes: z.string().nullable(),
  checkedInAt: z.string().nullable().optional(),
  checkedOutAt: z.string().nullable().optional(),
  attendedMinutes: z.number().int().optional(),
  completionStatus: AttendanceCompletionStatusEnum.nullable().optional(),
  checkedInByUserName: z.string().nullable().optional(),
  checkInMethod: CheckInMethodEnum.nullable().optional(),
  attendanceMode: DeliveryModeEnum.optional(),
  deliveryMode: DeliveryModeEnum.optional(),
  dropInPrice: z.number().nullable().optional(),
  joinToken: z.string().optional(),
  meetingUrl: z.string().nullable().optional(),
  trackingOutcome: TrackingOutcomeEnum.optional(),
  missReason: z.string().nullable().optional(),
  studentCurrentStreak: z.number().int().optional(),
  className: z.string().optional(),
  sessionDate: z.string().optional(),
  sessionStart: z.string().optional(),
  sessionEnd: z.string().optional(),
  roomName: z.string().optional(),
  instructorName: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type BookingDetails = z.infer<typeof BookingDetailsSchema>;

export const BookingListQuerySchema = z.object({
  sessionInstanceId: z.string().uuid().optional(),
  studentId: z.string().uuid().optional(),
  status: BookingStatusEnum.optional(),
  page: z.coerce.number<number>().int().min(1).default(1),
  limit: z.coerce.number<number>().int().min(1).max(100).default(50),
});

export type BookingListQuery = z.input<typeof BookingListQuerySchema>;

// ----------------------------------------------------------------------------
// Waitlist Schemas
// ----------------------------------------------------------------------------
export const JoinWaitlistSchema = z.object({
  sessionInstanceId: z.string().uuid('Valid session ID is required'),
  studentId: z.string().uuid('Valid student ID is required'),
  notes: z.string().max(500).optional().nullable(),
});

export type JoinWaitlistRequest = z.input<typeof JoinWaitlistSchema>;

export const WaitlistEntryDetailsSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  sessionInstanceId: z.string().uuid(),
  studentId: z.string().uuid(),
  studentName: z.string(),
  studentPhone: z.string(),
  priorityRank: z.number().int(),
  status: WaitlistStatusEnum,
  promotedToBookingId: z.string().uuid().nullable(),
  notes: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type WaitlistEntryDetails = z.infer<typeof WaitlistEntryDetailsSchema>;

// ----------------------------------------------------------------------------
// Attendance Schemas
// ----------------------------------------------------------------------------
export const MarkAttendanceSchema = z.object({
  status: z.enum(['ATTENDED', 'NO_SHOW', 'LATE_CANCEL', 'BOOKED']),
  checkInMethod: CheckInMethodEnum.default('FRONT_DESK_ROSTER'),
  attendanceMode: z.enum(['OFFLINE', 'ONLINE']).optional(),
  notes: z.string().max(500).optional().nullable(),
});

export type MarkAttendanceRequest = z.input<typeof MarkAttendanceSchema>;

export const CheckOutAttendanceSchema = z.object({
  notes: z.string().max(500).optional().nullable(),
});
export type CheckOutAttendanceRequest = z.input<typeof CheckOutAttendanceSchema>;

export const AttendanceRecordDetailsSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  bookingId: z.string().uuid(),
  status: BookingStatusEnum,
  attendanceMode: DeliveryModeEnum.optional(),
  checkedInAt: z.string(),
  checkedOutAt: z.string().nullable().optional(),
  attendedMinutes: z.number().int().optional(),
  completionStatus: AttendanceCompletionStatusEnum.optional(),
  checkedInByUserId: z.string().uuid(),
  checkedInByUserName: z.string(),
  checkInMethod: CheckInMethodEnum,
  notes: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type AttendanceRecordDetails = z.infer<typeof AttendanceRecordDetailsSchema>;

// ----------------------------------------------------------------------------
// Session Roster Schema
// ----------------------------------------------------------------------------
export const SessionRosterSchema = z.object({
  sessionId: z.string().uuid(),
  timezone: z.string().optional(),
  className: z.string(),
  batchName: z.string().nullable(),
  branchName: z.string(),
  roomName: z.string(),
  instructorName: z.string(),
  sessionDate: z.string(),
  startTimestamp: z.string(),
  endTimestamp: z.string(),
  capacity: z.number().int(),
  bookedCount: z.number().int(),
  availableCapacity: z.number().int(),
  attendedCount: z.number().int(),
  waitlistCount: z.number().int(),
  status: z.string(),
  deliveryMode: DeliveryModeEnum.optional(),
  dropInPrice: z.number().nullable().optional(),
  meetingUrl: z.string().nullable().optional(),
  liveRoomUrl: z.string().nullable().optional(),
  trackingSummary: z
    .object({
      totalBooked: z.number().int(),
      attemptedCount: z.number().int(),
      inProgressCount: z.number().int().optional(),
      leftEarlyCount: z.number().int().optional(),
      pendingCount: z.number().int(),
      missedCount: z.number().int(),
    })
    .optional(),
  bookings: z.array(BookingDetailsSchema),
  waitlist: z.array(WaitlistEntryDetailsSchema),
});

export type SessionRoster = z.infer<typeof SessionRosterSchema>;

export type OnlineClassAccess = {
  serverUrl: string;
  token: string;
  endsAt: string;
  serverTime: string;
};

// ----------------------------------------------------------------------------
// Public Student Magic Join Token Schemas
// ----------------------------------------------------------------------------
export const PublicJoinConductorStepSchema = z.object({
  stepOrder: z.number().int(),
  asanaName: z.string().nullable(),
  sanskritName: z.string().nullable(),
  durationSeconds: z.number().int(),
  restIntervalSeconds: z.number().int(),
  isBilateral: z.boolean(),
  cues: z.string().nullable(),
  teacherNotes: z.string().nullable(),
  transitionNotes: z.string().nullable(),
  contentMode: z.string(),
  referenceImageUrl: z.string().nullable(),
  demoVideoUrl: z.string().nullable(),
  voiceAudioUrl: z.string().nullable(),
});

export type PublicJoinConductorStep = z.infer<typeof PublicJoinConductorStepSchema>;

export const PublicJoinInfoSchema = z.object({
  bookingId: z.string().uuid(),
  joinToken: z.string(),
  bookingStatus: BookingStatusEnum,
  attendanceMode: DeliveryModeEnum,
  onlineClassOpen: z.boolean().optional(),
  checkedInAt: z.string().nullable(),
  checkedOutAt: z.string().nullable(),
  attendedMinutes: z.number().int(),
  completionStatus: AttendanceCompletionStatusEnum.nullable(),
  checkInMethod: CheckInMethodEnum.nullable(),
  elapsedMinutes: z.number().int(),
  totalSessionMinutes: z.number().int(),
  sessionProgressPercent: z.number().int(),
  student: z.object({
    fullName: z.string(),
    hasHealthCaution: z.boolean(),
  }),
  studio: z.object({
    name: z.string(),
    slug: z.string(),
    timezone: z.string(),
  }),
  session: z.object({
    id: z.string().uuid(),
    className: z.string(),
    branchName: z.string(),
    roomName: z.string(),
    instructorName: z.string(),
    sessionDate: z.string(),
    startTimestamp: z.string(),
    endTimestamp: z.string(),
    status: z.string(),
    deliveryMode: DeliveryModeEnum,
    dropInPrice: z.number().nullable(),
    meetingUrl: z.string().nullable(),
    liveRoomUrl: z.string().nullable(),
  }),
  conductor: z
    .object({
      status: z.string(),
      sequenceTitle: z.string(),
      currentStepIndex: z.number().int(),
      currentPhase: z.string(),
      totalSteps: z.number().int(),
      completedStepsCount: z.number().int(),
      addedTimeSeconds: z.number().int(),
      actualStartedAt: z.string().nullable(),
      lastHeartbeatAt: z.string().nullable(),
      currentStep: PublicJoinConductorStepSchema.nullable(),
      steps: z.array(
        z.object({
          stepOrder: z.number().int(),
          asanaName: z.string().nullable(),
          durationSeconds: z.number().int(),
          isBilateral: z.boolean(),
        })
      ),
    })
    .nullable(),
});

export type PublicJoinInfo = z.infer<typeof PublicJoinInfoSchema>;
