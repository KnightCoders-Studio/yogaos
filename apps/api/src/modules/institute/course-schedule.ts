/**
 * The syllabus is the timetable of a YTTC batch: it has course days, and this gives every day its date.
 * One course day is held per calendar day from the batch start, Sundays are rest. The dates follow the attendance,
 * so when a day is not held everything after it moves by itself.
 */
export const shiftDay = (key: string, days: number) => { const d = new Date(`${key}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
export const isSunday = (key: string) => new Date(`${key}T00:00:00Z`).getUTCDay() === 0;

type Taken = { lessonId: string; dayNumber: number; attendedOn: string };

/** The course day a batch is on today: the day already marked today, else the day after the last one marked. */
export function courseDayToday(lessonDays: number[], taken: Pick<Taken, 'dayNumber' | 'attendedOn'>[], today: string): { before: number; day: number | undefined; marked: boolean } {
  const last = (f: (on: string) => boolean) => Math.max(0, ...taken.filter((t) => f(t.attendedOn)).map((t) => t.dayNumber));
  const before = last((on) => on < today), marked = last((on) => on === today);
  // A lower day marked today is a missed class that was made up, not today's class.
  if (marked > before) return { before, day: marked, marked: true };
  const next = lessonDays.filter((d) => d > before);
  return { before, day: next.length ? Math.min(...next) : undefined, marked: false };
}

export type LessonDate = { date: string | null; state: 'HELD' | 'PLANNED' | 'NOT_HELD' };

/** The date of every lesson. NOT_HELD: the course moved on without this class, so it has no date. */
export function lessonDates(lessons: { id: string; dayNumber: number }[], taken: Taken[], start: string | null, today: string): Map<string, LessonDate> {
  const held = new Map<string, string>();
  for (const t of taken) if (!held.has(t.lessonId) || t.attendedOn < held.get(t.lessonId)!) held.set(t.lessonId, t.attendedOn);
  const { before, day, marked } = courseDayToday(lessons.map((l) => l.dayNumber), taken, today);
  const dates = new Map<number, string>();
  let next = !marked && start && start > today ? start : today;
  for (const d of [...new Set(lessons.map((l) => l.dayNumber))].filter((n) => day !== undefined && n >= day).sort((a, b) => a - b)) {
    if (isSunday(next) && !(marked && d === day)) next = shiftDay(next, 1);
    dates.set(d, next);
    next = shiftDay(next, 1);
  }
  return new Map(lessons.map((l): [string, LessonDate] => {
    const on = held.get(l.id);
    if (on) return [l.id, { date: on, state: 'HELD' }];
    return [l.id, l.dayNumber > before ? { date: dates.get(l.dayNumber) ?? null, state: 'PLANNED' } : { date: null, state: 'NOT_HELD' }];
  }));
}
