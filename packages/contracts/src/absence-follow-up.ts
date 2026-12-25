import { z } from 'zod';

/** A student who missed this many class days in a row, without coming once, is put on the call list. */
export const ABSENT_DAYS_TO_CALL = 3;

export const ABSENCE_REASONS = {
  NO_ANSWER: 'Did not answer',
  ILL: 'Not well',
  TRAVEL: 'Travelling',
  BUSY: 'Busy with work or family',
  TIMING: 'Class time does not suit',
  FEES: 'Fees',
  NOT_HAPPY: 'Not happy with the class',
  LEAVING: 'Does not want to continue',
  OTHER: 'Other',
} as const;
export type AbsenceReason = keyof typeof ABSENCE_REASONS;

export const LogAbsenceCallSchema = z.object({
  reason: z.enum(Object.keys(ABSENCE_REASONS) as [AbsenceReason, ...AbsenceReason[]], 'Choose why the student is not coming'),
  note: z.string().trim().max(500, 'Keep the note under 500 letters').optional(),
  /** YYYY-MM-DD */
  callAgainOn: z.iso.date('Choose a valid date').optional(),
});
export type LogAbsenceCallRequest = z.infer<typeof LogAbsenceCallSchema>;

export interface AbsenceCall {
  id: string;
  reason: AbsenceReason;
  note: string | null;
  by: string | null;
  at: string;
  callAgainOn: string | null;
}

export interface AbsentStudent {
  studentId: string;
  name: string;
  phone: string;
  branchName: string;
  trainee: boolean;
  /** Batches or courses of the missed classes. */
  batches: string[];
  /** Class days missed in a row; two classes on one day count once. */
  missed: number;
  firstMissed: string;
  lastMissed: string;
  /** null = has not come in the last weeks that are looked at. */
  lastCame: string | null;
  /** CALL = somebody should call now; WAITING = called already, or the date to call again is still ahead. */
  state: 'CALL' | 'WAITING';
  /** Calls made since the student last came, newest first. */
  calls: AbsenceCall[];
}

export interface AbsenceFollowUps {
  /** Today in the studio's time zone, YYYY-MM-DD */
  today: string;
  students: AbsentStudent[];
  /** Students who were called and then came to a class again. */
  cameBack: { studentId: string; name: string; cameOn: string; call: AbsenceCall }[];
}
