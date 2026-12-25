import { CalendarCheck } from 'lucide-react';
import type { AttendanceStats, StudentAttendanceView } from '@yogaos/contracts';
import { cardStyle } from '../lib/institute-api';

/** 95 → "1 h 35 min" */
export function timeText(minutes: number) {
  const h = Math.floor(minutes / 60), m = Math.round(minutes % 60);
  return [h && `${h} h`, (m || !h) && `${m} min`].filter(Boolean).join(' ');
}
const STATUS: Record<string, { label: string; style: string }> = {
  PRESENT: { label: 'Present', style: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200' },
  LATE: { label: 'Late', style: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200' },
  ABSENT: { label: 'Absent', style: 'bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-200' },
  EXCUSED: { label: 'Excused', style: 'bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300' },
};
const dateText = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

/** Attendance in percent, hours and marks; the latest classes only on the student's own profile. */
export function AttendanceCard({ stats, recent, className = cardStyle }: { stats: AttendanceStats; recent?: StudentAttendanceView['recent']; className?: string }) {
  return <section aria-label="Attendance" className={className}>
    <div className="flex items-center gap-4">
      <span className="inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"><CalendarCheck size={26} aria-hidden="true" /></span>
      <div><p className="text-2xl font-bold leading-tight text-stone-900 dark:text-stone-100">{stats.percent === null ? 'No classes yet' : `${stats.percent}% attendance`}</p><p className="text-sm text-stone-500 dark:text-stone-400">{timeText(stats.minutes)} of class attended</p></div>
    </div>
    {stats.percent !== null && <div role="progressbar" aria-label="Attendance" aria-valuemin={0} aria-valuemax={100} aria-valuenow={stats.percent} className="mt-4 h-2 overflow-hidden rounded-full bg-stone-100 dark:bg-stone-800"><div className="h-full rounded-full bg-emerald-600" style={{ width: `${stats.percent}%` }} /></div>}
    <dl className="mt-4 grid grid-cols-3 gap-2 text-center">{([['Present', stats.present], ['Late', stats.late], ['Absent', stats.absent]] as const).map(([label, n]) => <div key={label} className="rounded-xl bg-stone-50 px-1 py-2.5 dark:bg-stone-800/60"><dd className="text-lg font-bold">{n}</dd><dt className="text-xs text-stone-500 dark:text-stone-400">{label}</dt></div>)}</dl>
    {!!recent?.length && <>
      <h3 className="mt-5 text-sm font-semibold">Latest classes</h3>
      <ul className="mt-1 divide-y divide-stone-100 dark:divide-stone-800">{recent.map((c) => <li key={c.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
        <div className="min-w-0"><p className="truncate font-medium">{c.title}</p><p className="text-xs text-stone-500 dark:text-stone-400">{c.date ? dateText(c.date) : ''}{c.minutes > 0 ? ` · ${timeText(c.minutes)}` : ''}</p></div>
        <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS[c.status]?.style ?? STATUS.EXCUSED!.style}`}>{STATUS[c.status]?.label ?? c.status}</span>
      </li>)}</ul>
    </>}
  </section>;
}
