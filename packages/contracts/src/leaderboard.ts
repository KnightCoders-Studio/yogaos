import { z } from 'zod';

/** Discounts (percent) for places 1, 2 and 3 of a batch's monthly leaderboard; 0 = no discount for that place. */
export const LeaderboardPrizesSchema = z.object({
  percents: z.array(z.number().int('Use whole percentages').min(0).max(100)).length(3),
});
export type LeaderboardPrizesRequest = z.infer<typeof LeaderboardPrizesSchema>;

/** A won discount that has not been used yet. */
export interface LeaderboardPrizeView {
  id: string;
  /** Month it was won in, YYYY-MM */
  month: string;
  rank: number;
  percent: number;
}

export interface LeaderboardEntry {
  studentId: string;
  name: string;
  /** Data URL, sent only for the first places. */
  photo: string | null;
  /** null = no class attended in this month. Equal hours and equal late arrivals share a place. */
  rank: number | null;
  minutes: number;
  classes: number;
  isMe: boolean;
}

export interface BatchLeaderboard {
  batchId: string;
  batchName: string;
  /** YTTC batch: hours come from the course's classes, and there is no fee discount. */
  training: boolean;
  month: string;
  /** Percent off the next fee for places 1, 2 and 3. */
  percents: number[];
  entries: LeaderboardEntry[];
}

export interface StudentLeaderboards {
  /** The current month in the studio, YYYY-MM */
  thisMonth: string;
  boards: Array<BatchLeaderboard & { myPrize: LeaderboardPrizeView | null }>;
}

export interface AttendanceStats {
  present: number;
  late: number;
  absent: number;
  excused: number;
  /** Attended share of the classes that count; null before the first one. */
  percent: number | null;
  minutes: number;
}

export interface StudentAttendanceView extends AttendanceStats {
  recent: Array<{ id: string; title: string; date: string | null; status: string; minutes: number }>;
}

/** What students of the same batch may see about each other. Never contact details or payments. */
export interface ClassmateProfile {
  name: string;
  photo: string | null;
  training: boolean;
  joinedAt: string;
  streak: { current: number; best: number };
  attendance: AttendanceStats;
  badges: string[];
  /** Place this month in the batches both students are in. */
  places: Array<{ batchName: string; rank: number | null; of: number; minutes: number }>;
}
