import { studioInstant, studioLocalDate } from '@yogaos/contracts';

export function parseLocalTimeToUtc(
  year: number,
  month: number,
  day: number,
  time: string,
  timezone = 'Asia/Kolkata',
): Date {
  const date = getUtcSessionDate(year, month, day).toISOString().slice(0, 10);
  const clock = time.padStart(5, '0');
  try {
    return studioInstant(date, clock, timezone);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return studioInstant(date, clock, 'Asia/Kolkata');
  }
}

/** Label for an institute-local day stored as a UTC midnight date. */
export function getUtcSessionDate(dateOrYear: string | number, month?: number, day?: number): Date {
  if (typeof dateOrYear === 'string') return new Date(`${dateOrYear.slice(0, 10)}T00:00:00Z`);
  return new Date(Date.UTC(dateOrYear, (month ?? 1) - 1, day ?? 1));
}

export function studioCalendarDate(timestamp: Date, timezone: string): Date {
  return getUtcSessionDate(studioLocalDate(timestamp, timezone));
}
