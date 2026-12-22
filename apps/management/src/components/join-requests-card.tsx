'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight, ClipboardCheck } from 'lucide-react';
import { getApiClient } from '@yogaos/api-client';
import type { OwnerRegistrationSummary } from '@yogaos/contracts';

function money(n: number, currency = 'INR') {
  try { return new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 0 }).format(n); } catch { return `${currency} ${n}`; }
}

/** Dashboard card: students who asked to join a class from the website and are waiting for the owner. */
export function JoinRequestsCard() {
  const [rows, setRows] = useState<OwnerRegistrationSummary[] | null>(null);
  useEffect(() => {
    getApiClient().listOwnerWebsiteRegistrations()
      .then((all) => setRows(all.filter((r) => r.registrationStatus === 'PENDING_APPROVAL')))
      .catch(() => setRows([]));
  }, []);
  if (!rows || rows.length === 0) return null;
  return <section className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 dark:border-amber-900 dark:bg-amber-950/20 sm:p-5" aria-labelledby="join-requests-title">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"><ClipboardCheck className="h-4 w-4" /></span>
        <div>
          <h2 id="join-requests-title" className="text-base font-bold text-stone-900 dark:text-stone-100">{rows.length} class join request{rows.length === 1 ? '' : 's'} waiting</h2>
          <p className="text-xs text-stone-600 dark:text-stone-400">Confirm the payment to enroll the student</p>
        </div>
      </div>
      <Link href="/website/registrations" className="inline-flex items-center gap-1 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800">Review & confirm <ArrowRight className="h-4 w-4" /></Link>
    </div>
    <ul className="mt-3 divide-y divide-amber-100 dark:divide-amber-900/50">
      {rows.slice(0, 5).map((r) => <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
        <span><strong className="text-stone-900 dark:text-stone-100">{r.student.fullName}</strong> <span className="text-stone-500">· {r.batch.name}{r.package ? ` · ${r.package.name}` : ''}</span></span>
        <span className="text-xs font-semibold text-stone-700 dark:text-stone-300">{money(r.expectedAmount, r.currency)} · {r.paymentChoice === 'OFFLINE' ? 'Pay at studio' : r.paymentChoice === 'ONLINE' ? (r.payment?.status === 'COMPLETED' ? 'Paid online' : 'Online') : 'Free'}</span>
      </li>)}
    </ul>
  </section>;
}
