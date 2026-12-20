import { describe, expect, it } from 'vitest';
import {
  CreateClassRecordingSchema,
  CreatePracticeLogSchema,
  LocationCheckInSchema,
  UpdateBranchLocationSettingsSchema,
} from '@yogaos/contracts';
import {
  computePracticeStreaks,
  evaluateEligibleRewards,
  haversineDistanceMeters,
} from '../src/modules/engagement/engagement.utils.js';

describe('Phase 7 — Student Experience & Engagement', () => {
  it('computes Haversine distance accurately for GPS attendance', () => {
    // Same point = 0m
    expect(haversineDistanceMeters(12.9716, 77.5946, 12.9716, 77.5946)).toBe(0);
    // ~111m north
    const dist = haversineDistanceMeters(12.9716, 77.5946, 12.9726, 77.5946);
    expect(dist).toBeGreaterThan(95);
    expect(dist).toBeLessThan(125);
  });

  it('computes current and best practice streaks deterministically', () => {
    const streaks = computePracticeStreaks(
      ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-20'],
      '2026-12-20'
    );
    expect(streaks.currentStreakDays).toBe(3);
    expect(streaks.bestStreakDays).toBe(3);

    const broken = computePracticeStreaks(['2026-12-10', '2026-12-11'], '2026-12-20');
    expect(broken.currentStreakDays).toBe(0);
    expect(broken.bestStreakDays).toBe(2);
  });

  it('evaluates deterministic idempotent reward milestones without duplicates', () => {
    const awards = evaluateEligibleRewards({
      attendedCount: 12,
      bestStreakDays: 8,
      attendanceMilestones: [1, 5, 10, 25, 10],
      streakMilestones: [3, 7, 14, 7],
    });
    expect(awards.map((a) => a.badgeCode)).toEqual([
      'ATTENDANCE_1',
      'ATTENDANCE_5',
      'ATTENDANCE_10',
      'STREAK_3',
      'STREAK_7',
    ]);
  });

  it('validates recording, practice log, and branch GPS schemas', () => {
    expect(
      CreateClassRecordingSchema.safeParse({
        sessionInstanceId: '11111111-1111-4111-8111-111111111111',
        title: 'Morning Hatha Recording',
        consentAcknowledged: true,
      }).success
    ).toBe(true);

    expect(
      CreatePracticeLogSchema.safeParse({
        practiceDate: '2026-12-20',
        durationMinutes: 45,
        title: 'Surya Namaskar Practice',
      }).success
    ).toBe(true);

    expect(
      UpdateBranchLocationSettingsSchema.safeParse({
        locationAttendanceEnabled: false,
        attendanceRadiusMeters: 150,
      }).success
    ).toBe(true);

    expect(
      LocationCheckInSchema.safeParse({
        latitude: 12.9716,
        longitude: 77.5946,
        accuracyMeters: 25,
      }).success
    ).toBe(true);
  });
});
