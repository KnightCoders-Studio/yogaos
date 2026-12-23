/** Attendance by camera opens this long before a class starts. */
export const ARRIVAL_LEAD_MINUTES = 30;

/** What the camera did for one class. TOO_LATE and ALREADY change nothing. */
export type CameraMark = { title: string; startsAt: string; outcome: 'MARKED' | 'ALREADY' | 'TOO_LATE'; status: string | null };

/**
 * The class a person standing at the door has come for: the one running now, else the next one within `lead`.
 * After half of a class it is left to the teacher, so arriving early for the following class never counts as
 * attending the one that is ending. `tooLate` tells the caller that the class is past its half.
 */
export function classForArrival<T extends { start: number; end: number }>(classes: T[], now: number, lead: number): { item: T; tooLate: boolean } | null {
  const open = classes.filter((c) => c.end > now && c.start - lead <= now).sort((a, b) => a.start - b.start);
  const inTime = (c: T) => now <= c.start + (c.end - c.start) / 2;
  const running = open.filter((c) => c.start <= now);
  const item = running.filter(inTime).at(-1) ?? open.find((c) => c.start > now);
  if (item) return { item, tooLate: false };
  const late = running.at(-1);
  return late ? { item: late, tooLate: true } : null;
}

/** A camera may start this much after its window opens, or pause this long, and still count as running. */
export const CAMERA_GAP_MS = 10 * 60_000;
/** Was the camera of this branch running from 10 minutes before the class until its end? */
export type CameraCoverage = (branchId: string, start: Date, end: Date, teacherIds: (string | null | undefined)[]) => boolean;
