'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type { StudentPortalDashboard } from '@yogaos/contracts';
import { CalendarDays, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { instituteRequest, cardStyle, secondaryStyle } from '../lib/institute-api';
import { weekDays, localDay, entriesForDay, calendarStatus, type CalendarMembership } from '../lib/weekly-calendar';

type History = { memberships: CalendarMembership[] };
const dateLabel = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-IN', { ...options, timeZone: 'UTC' });
const dayAndMonth = (day: string) => dateLabel(day, { day: 'numeric', month: 'short' });

const statusColors: Record<string, string> = {
  Booked: 'text-emerald-800 bg-emerald-100 dark:text-emerald-200 dark:bg-emerald-950',
  Attended: 'text-emerald-800 bg-emerald-100 dark:text-emerald-200 dark:bg-emerald-950',
  'Live / booked': 'text-emerald-800 bg-emerald-100 dark:text-emerald-200 dark:bg-emerald-950',
  'Checked in': 'text-emerald-800 bg-emerald-100 dark:text-emerald-200 dark:bg-emerald-950',
  Missed: 'text-rose-900 bg-rose-100 dark:text-rose-200 dark:bg-rose-950',
  'Left early': 'text-amber-900 bg-amber-100 dark:text-amber-200 dark:bg-amber-950',
  Waitlisted: 'text-amber-900 bg-amber-100 dark:text-amber-200 dark:bg-amber-950',
};

function Week({ membership, onOpen, busy, pastWeeks }: {
  membership: CalendarMembership;
  onOpen: (id: string, section: string) => void;
  busy: boolean;
  pastWeeks: number;
}) {
  const [offset, setOffset] = useState(0);
  const now = new Date();
  const timezone = membership.timezone || 'Asia/Kolkata';
  const days = weekDays(now, timezone, offset);
  const today = localDay(now, timezone);
  const time = (value: string) => new Date(value).toLocaleTimeString('en-IN', {
    timeZone: timezone, hour: 'numeric', minute: '2-digit',
  });
  return (
    <article className={`${cardStyle} space-y-4`}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3 className="font-serif text-xl font-semibold">{membership.name}</h3>
          <p className="mt-1 text-sm text-stone-500">{membership.institute} · {membership.batch || 'Studio classes'} · {timezone}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={secondaryStyle} aria-label="Previous week" disabled={offset <= -pastWeeks} onClick={() => setOffset(n => n - 1)}><ChevronLeft size={16} /></button>
          <span aria-live="polite" className="text-sm font-semibold">{dayAndMonth(days[0])} – {dayAndMonth(days[6])}</span>
          <button type="button" className={secondaryStyle} aria-label="Next week" disabled={offset >= 1} onClick={() => setOffset(n => n + 1)}><ChevronRight size={16} /></button>
          {offset !== 0 && <button type="button" className="px-2 text-sm underline" onClick={() => setOffset(0)}>This week</button>}
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-7">
        {days.map(day => {
          const { sessions, planned, moved, restDay } = entriesForDay(membership, day, now);
          return (
            <section key={day} aria-label={dateLabel(day, { weekday: 'long', day: 'numeric', month: 'long' })}
              className={`min-w-0 rounded-xl border p-2.5 lg:min-h-40 ${day === today ? 'border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/30' : 'border-stone-200 dark:border-stone-800'}`}>
              <header aria-current={day === today ? 'date' : undefined} className="mb-2 flex flex-wrap items-baseline gap-x-2 lg:block">
                <p className="text-xs font-semibold text-stone-500">{dateLabel(day, { weekday: 'short' })}{day === today ? ' · Today' : ''}</p>
                <p className="text-base font-bold">{dayAndMonth(day)}</p>
              </header>
              <div className="space-y-2">
                {sessions.map(session => {
                  const status = calendarStatus(session, now);
                  const canOpen = ['Booked', 'Live / booked', 'Booking required', 'Checked in'].includes(status);
                  const booked = status !== 'Booking required';
                  return (
                    <div key={session.id} className="space-y-1 rounded-lg bg-stone-100 p-2 text-xs dark:bg-stone-900">
                      <p className="font-semibold">{session.className}</p>
                      <p>{time(session.start)} – {time(session.end)}</p>
                      <p className="text-stone-600 dark:text-stone-400">{session.instructor} · {session.mode.toLowerCase()}</p>
                      <p><span className={`inline-block rounded px-1.5 py-0.5 font-semibold ${statusColors[status] || 'bg-stone-200 dark:bg-stone-800'}`}>{status}</span></p>
                      {session.cancellationReason && <p className="break-words text-stone-600 dark:text-stone-400">{session.cancellationReason}</p>}
                      {canOpen && (booked && session.joinToken ? (
                        <Link className="inline-block pt-1 font-semibold text-emerald-800 underline dark:text-emerald-300" href={`/join/${encodeURIComponent(session.joinToken)}`}>
                          {status === 'Booked' ? 'View pass' : 'Open class'}
                        </Link>
                      ) : (
                        <button type="button" disabled={busy} className="pt-1 text-left font-semibold text-emerald-800 underline dark:text-emerald-300" onClick={() => onOpen(membership.studentId, booked ? 'classes' : 'book')}>
                          {booked ? 'View booking' : 'Book class'}
                        </button>
                      ))}
                    </div>
                  );
                })}
                {moved.map(session => <p key={session.id} className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-200">{session.className} moved to {dayAndMonth(localDay(session.start, timezone))} at {time(session.start)}.</p>)}
                {planned && <div className="rounded-lg border border-dashed border-amber-500 p-2 text-xs">
                  <p className="font-semibold">{planned.className}</p><p>{planned.startTime}–{planned.endTime}</p>
                  <p className="mt-1 text-amber-900 dark:text-amber-300">Session not published</p>
                </div>}
                {!sessions.length && !moved.length && !planned && (
                  <p className="text-xs text-stone-500">{membership.sessions === undefined ? 'Schedule unavailable' : restDay ? 'Rest day' : 'No class scheduled'}</p>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </article>
  );
}

export function WeeklyMembershipCalendar({ token, onConnect }: {
  token: string;
  onConnect: (token: string, destination: string) => Promise<void>;
}) {
  const [history, setHistory] = useState<History | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(n => n + 1), []);
  useEffect(() => {
    let current = true;
    setError('');
    instituteRequest<History>('/academy/admissions/memberships', token)
      .then(value => { if (current) setHistory(value); })
      .catch(e => { if (current) setError(e instanceof Error ? e.message : 'Could not load schedule'); });
    return () => { current = false; };
  }, [token, revision]);
  useEffect(() => {
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [refresh]);

  async function open(id: string, section: string) {
    setBusy(true);
    setError('');
    try {
      const result = await instituteRequest<{ token: string }>(`/academy/admissions/studios/${id}/portal`, token, null, 'POST');
      await onConnect(result.token, `/portal?section=${section}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to open class workspace');
    } finally {
      setBusy(false);
    }
  }

  const memberships = (history?.memberships ?? []).filter(m => m.canOpen && m.status === 'ACTIVE');
  return (
    <section id="weekly-schedule" className="space-y-4 scroll-mt-28">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-serif text-3xl"><CalendarDays size={24} aria-hidden="true" /> Weekly class schedule</h2>
        <button type="button" className={secondaryStyle} onClick={refresh}><RefreshCw size={15} /> Refresh</button>
      </div>
      {error && <p role="alert" className="rounded-lg border border-red-300 p-3 text-sm">{error}</p>}
      {!history && !error && <p role="status" className={cardStyle}>Loading your timetable…</p>}
      {history && !memberships.length && <div className={cardStyle}>
        <p className="font-semibold">No active membership timetable</p>
        <p className="mt-1 text-sm text-stone-500">Your timetable appears here once your membership is active.</p>
        <Link className={`${secondaryStyle} mt-3`} href="/student#my-memberships">My memberships</Link>
      </div>}
      {memberships.map(membership => <Week key={membership.id} membership={membership} pastWeeks={1} busy={busy} onOpen={(id, section) => void open(id, section)} />)}
    </section>
  );
}

export function BookedWeekCalendar({ dashboard, onOpen }: { dashboard: StudentPortalDashboard; onOpen: () => void }) {
  const membership: CalendarMembership = {
    id: dashboard.student.id, name: 'My class bookings', institute: dashboard.studio.name,
    studentId: dashboard.student.id, status: 'ACTIVE', canOpen: true, startDate: '2000-01-01',
    expiryDate: '2100-01-01', timezone: dashboard.studio.timezone, batch: null,
    sessions: dashboard.allBookings.map(b => ({
      id: b.sessionInstanceId, start: b.startTimestamp, end: b.endTimestamp, className: b.className,
      branch: b.branchName, instructor: b.instructorName, mode: b.deliveryMode || 'OFFLINE',
      status: b.sessionStatus, bookingStatus: b.bookingStatus, completionStatus: b.completionStatus,
      booked: ['BOOKED', 'ATTENDED'].includes(b.bookingStatus), full: false, joinToken: b.joinToken,
    })),
  };
  return <section id="booked-week" className="scroll-mt-28"><Week key={membership.id} membership={membership} pastWeeks={12} busy={false} onOpen={onOpen} /></section>;
}
