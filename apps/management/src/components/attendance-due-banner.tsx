'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ClipboardCheck } from 'lucide-react';
import { getApiClient } from '@yogaos/api-client';

/** Shortcut to the Attendance page, with how many recent classes still need ticking. */
export function AttendanceDueBanner() {
  const [counts, setCounts] = useState<{ today: number; pending: number } | null>(null);
  useEffect(() => {
    getApiClient().getMyAttendanceClasses(7)
      .then((rows) => setCounts({
        today: rows.filter((r) => r.isToday).length,
        pending: rows.filter((r) => r.unmarked > 0 && new Date(r.startTimestamp) <= new Date()).length,
      }))
      .catch(() => setCounts(null));
  }, []);
  if (!counts) return null;
  const due = counts.pending > 0;
  return (
    <Link
      href="/instructor/attendance"
      className={`flex flex-wrap items-center gap-3 rounded-2xl border p-4 transition hover:shadow-sm ${due ? 'border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/30' : 'border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/30'}`}
    >
      <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${due ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-700'}`}>
        <ClipboardCheck className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-stone-900 dark:text-stone-100">
          {due ? `Take attendance · ${counts.pending} class${counts.pending === 1 ? '' : 'es'} to mark` : 'Attendance is up to date'}
        </p>
        <p className="text-xs text-stone-600 dark:text-stone-400">{counts.today} class{counts.today === 1 ? '' : 'es'} today · tick Present / Absent for your batches</p>
      </div>
      <span className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white">Open attendance</span>
    </Link>
  );
}
