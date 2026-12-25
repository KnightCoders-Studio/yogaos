'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { PhoneCall } from 'lucide-react';
import type { AbsentStudent } from '@yogaos/contracts';
import { getApiClient } from '@yogaos/api-client';

/** Students who stopped coming and nobody called yet; hides when there are none. */
export function AbsentStudentsCard() {
  const [rows, setRows] = useState<AbsentStudent[]>([]);
  useEffect(() => { getApiClient().getAbsenceFollowUps().then((d) => setRows(d.students.filter((s) => s.state === 'CALL'))).catch(() => setRows([])); }, []);
  if (!rows.length) return null;
  return <Link href="/follow-ups" className="flex flex-wrap items-center gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 transition hover:shadow-sm dark:border-rose-900 dark:bg-rose-950/30">
    <span className="grid h-10 w-10 place-items-center rounded-xl bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-300"><PhoneCall className="h-5 w-5" aria-hidden="true" /></span>
    <span className="min-w-0 flex-1">
      <span className="block font-semibold text-stone-900 dark:text-stone-100">{rows.length} absent student{rows.length === 1 ? '' : 's'} to call</span>
      <span className="block break-words text-xs text-stone-600 dark:text-stone-400">{rows.slice(0, 3).map((s) => `${s.name} (${s.missed} days)`).join(', ')}{rows.length > 3 && ` and ${rows.length - 3} more`}</span>
    </span>
    <span className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white">Open list</span>
  </Link>;
}
