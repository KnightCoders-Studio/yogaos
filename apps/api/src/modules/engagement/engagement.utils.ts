/**
 * Pure deterministic Phase 7 helpers for distance calculation,
 * practice streak computation, and idempotent reward eligibility.
 */

export function haversineDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6_371_000; // Earth radius in meters
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

function shiftDateKey(key: string, deltaDays: number): string {
  const ts = Date.parse(`${key}T00:00:00Z`) + deltaDays * 86_400_000;
  return new Date(ts).toISOString().slice(0, 10);
}

export function computePracticeStreaks(
  dateKeys: string[],
  todayKey: string
): { currentStreakDays: number; bestStreakDays: number } {
  const unique = Array.from(
    new Set(dateKeys.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= todayKey))
  ).sort();
  if (unique.length === 0) return { currentStreakDays: 0, bestStreakDays: 0 };

  let best = 0;
  let run = 0;
  let prev = '';
  for (const d of unique) {
    run = prev && shiftDateKey(prev, 1) === d ? run + 1 : 1;
    if (run > best) best = run;
    prev = d;
  }

  const set = new Set(unique);
  let current = 0;
  let cursor = set.has(todayKey) ? todayKey : shiftDateKey(todayKey, -1);
  while (set.has(cursor)) {
    current++;
    cursor = shiftDateKey(cursor, -1);
  }
  return { currentStreakDays: current, bestStreakDays: best };
}

export interface EligibleRewardSpec {
  badgeCode: string;
  badgeTitle: string;
  description: string;
  category: 'ATTENDANCE' | 'STREAK';
  metricValue: number;
}

export function evaluateEligibleRewards(params: {
  attendedCount: number;
  bestStreakDays: number;
  attendanceMilestones: number[];
  streakMilestones: number[];
}): EligibleRewardSpec[] {
  const awards: EligibleRewardSpec[] = [];

  for (const target of [...new Set(params.attendanceMilestones)].sort((a, b) => a - b)) {
    if (params.attendedCount >= target) {
      awards.push({
        badgeCode: `ATTENDANCE_${target}`,
        badgeTitle:
          target === 1 ? 'First Class Attended' : `${target} Classes Completed`,
        description:
          target === 1
            ? 'Showed up and completed your first studio class.'
            : `Completed ${target} verified yoga classes.`,
        category: 'ATTENDANCE',
        metricValue: target,
      });
    }
  }

  for (const target of [...new Set(params.streakMilestones)].sort((a, b) => a - b)) {
    if (params.bestStreakDays >= target) {
      awards.push({
        badgeCode: `STREAK_${target}`,
        badgeTitle: `${target}-Day Practice Streak`,
        description: `Maintained a consistent ${target}-day yoga practice streak.`,
        category: 'STREAK',
        metricValue: target,
      });
    }
  }

  return awards;
}

export function isLiveKitEgressConfigured(): boolean {
  return Boolean(
    process.env.LIVEKIT_EGRESS_ENABLED === 'true' &&
      process.env.LIVEKIT_URL &&
      process.env.LIVEKIT_API_KEY &&
      process.env.LIVEKIT_API_SECRET
  );
}
