import { z } from 'zod';

// ---- 7A: Class Recordings ----
export const ClassRecordingStatusSchema = z.enum(['PROCESSING', 'READY', 'FAILED', 'DELETED']);
export const ClassRecordingVisibilitySchema = z.enum(['ENROLLED_STUDENTS', 'TEACHERS_ONLY', 'PRIVATE']);

export const CreateClassRecordingSchema = z.object({
  sessionInstanceId: z.string().uuid(),
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(1000).optional().or(z.literal('')),
  mediaUrl: z.string().trim().url().max(2048).optional().or(z.literal('')),
  durationSeconds: z.number().int().min(1).max(36000).optional(),
  visibility: ClassRecordingVisibilitySchema.default('ENROLLED_STUDENTS'),
  consentAcknowledged: z.boolean(),
  expiresAt: z.string().datetime().optional().or(z.literal('')),
});
export type CreateClassRecordingRequest = z.infer<typeof CreateClassRecordingSchema>;

export const UpdateClassRecordingSchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().max(1000).optional().or(z.literal('')),
  mediaUrl: z.string().trim().url().max(2048).optional().or(z.literal('')),
  durationSeconds: z.number().int().min(1).max(36000).optional(),
  status: ClassRecordingStatusSchema.optional(),
  visibility: ClassRecordingVisibilitySchema.optional(),
  expiresAt: z.string().datetime().nullable().optional(),
  failureReason: z.string().trim().max(500).optional().or(z.literal('')),
});
export type UpdateClassRecordingRequest = z.infer<typeof UpdateClassRecordingSchema>;

export interface ClassRecordingView {
  id: string;
  sessionInstanceId: string;
  sessionTitle: string;
  batchId: string | null;
  batchName: string | null;
  instructorName: string | null;
  title: string;
  description: string | null;
  durationSeconds: number | null;
  mediaUrl: string | null;
  status: 'PROCESSING' | 'READY' | 'FAILED' | 'DELETED';
  visibility: 'ENROLLED_STUDENTS' | 'TEACHERS_ONLY' | 'PRIVATE';
  consentAcknowledged: boolean;
  expiresAt: string | null;
  isExpired: boolean;
  failureReason: string | null;
  createdAt: string;
  providerConfigured: boolean;
}

// ---- 7B: Student Practice Tracking ----
export const CreatePracticeLogSchema = z.object({
  practiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
  durationMinutes: z.number().int().min(1).max(600),
  practiceType: z
    .enum(['SELF_PRACTICE', 'SEQUENCE_REPLAY', 'PRANAYAMA', 'MEDITATION', 'STRENGTH', 'MOBILITY'])
    .default('SELF_PRACTICE'),
  title: z.string().trim().min(2).max(160),
  notes: z.string().trim().max(1000).optional().or(z.literal('')),
  sequenceId: z.string().uuid().optional().or(z.literal('')),
});
export type CreatePracticeLogRequest = z.infer<typeof CreatePracticeLogSchema>;

export interface StudentPracticeSummary {
  weeklyMinutes: number;
  monthlyMinutes: number;
  weeklyCount: number;
  monthlyCount: number;
  completedClassesCount: number;
  selfPracticeCount: number;
  currentStreakDays: number;
  bestStreakDays: number;
  entries: Array<{
    id: string;
    source: 'SELF_PRACTICE' | 'CLASS_ATTENDANCE';
    practiceDate: string;
    durationMinutes: number;
    practiceType: string;
    title: string;
    notes: string | null;
    createdAt: string;
  }>;
}

// ---- 7C: Location-Assisted Attendance ----
export const UpdateBranchLocationSettingsSchema = z.object({
  locationAttendanceEnabled: z.boolean(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  attendanceRadiusMeters: z.number().int().min(25).max(5000).optional(),
  maxAccuracyMeters: z.number().int().min(10).max(2000).optional(),
});
export type UpdateBranchLocationSettingsRequest = z.infer<typeof UpdateBranchLocationSettingsSchema>;

export const LocationCheckInSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracyMeters: z.number().min(0).max(50000),
});
export type LocationCheckInRequest = z.infer<typeof LocationCheckInSchema>;

export const ResolveLocationExceptionSchema = z.object({
  decision: z.enum(['MARK_PRESENT', 'MARK_ABSENT']),
  reviewNote: z.string().trim().max(400).optional().or(z.literal('')),
});
export type ResolveLocationExceptionRequest = z.infer<typeof ResolveLocationExceptionSchema>;

export interface LocationCheckInResult {
  outcome:
    | 'VERIFIED_PRESENT'
    | 'OUTSIDE_RADIUS'
    | 'LOW_ACCURACY'
    | 'OUTSIDE_WINDOW'
    | 'DUPLICATE_IGNORED'
    | 'NOT_ENABLED';
  distanceMeters: number | null;
  accuracyMeters: number | null;
  attendanceMarked: boolean;
  message: string;
}

export interface LocationExceptionView {
  id: string;
  sessionInstanceId: string;
  sessionTitle: string;
  studentId: string;
  studentName: string;
  branchName: string;
  distanceMeters: number | null;
  accuracyMeters: number | null;
  outcome: string;
  isException: boolean;
  reviewNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

// ---- 7D: Rewards & Engagement ----
export const EngagementSettingsSchema = z.object({
  rewardsEnabled: z.boolean().default(true),
  recordingsEnabled: z.boolean().default(true),
  selfPracticeEnabled: z.boolean().default(true),
  locationRetentionDays: z.number().int().min(1).max(365).default(30),
  attendanceMilestones: z.array(z.number().int().min(1).max(1000)).default([1, 5, 10, 25, 50]),
  streakMilestones: z.array(z.number().int().min(1).max(365)).default([3, 7, 14, 30]),
});
export type EngagementSettings = z.infer<typeof EngagementSettingsSchema>;

export interface StudentRewardBadgeView {
  id: string;
  badgeCode: string;
  badgeTitle: string;
  description: string;
  category: string;
  metricValue: number;
  awardedAt: string;
}

export interface StudentEngagementBundle {
  settings: EngagementSettings;
  recordings: ClassRecordingView[];
  practice: StudentPracticeSummary;
  rewards: StudentRewardBadgeView[];
  egressConfigured: boolean;
}
