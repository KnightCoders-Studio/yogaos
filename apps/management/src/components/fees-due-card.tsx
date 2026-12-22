'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight, MessageCircle, Wallet } from 'lucide-react';
import { getApiClient } from '@yogaos/api-client';
import type { BatchFeesSummary } from '@yogaos/contracts';
import { StatusPill, money, waReminder, whenText } from './batch-fees-tab';

/** Dashboard card: students whose class fee (regular monthly or fixed batch) is overdue or due this week. */
export function FeesDueCard() {
  const [data, setData] = useState<BatchFeesSummary | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { getApiClient().getFeesDue().then(setData).catch((e) => setError(e instanceof Error ? e.message : 'Could not load fees.')); }, []);
  if (error) return null;
  const due = (data?.rows ?? []).filter((r) => r.feeStatus === 'OVERDUE' || r.feeStatus === 'DUE_SOON');
  const currency = data?.currency ?? 'INR';
  return <section className="rounded-2xl border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900 sm:p-5" aria-labelledby="fees-due-title">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"><Wallet className="h-4 w-4" /></span>
        <div>
          <h2 id="fees-due-title" className="text-base font-bold text-stone-900 dark:text-stone-100">Class fees due</h2>
          <p className="text-xs text-stone-500">Regular & fixed batches · overdue or due in {data?.dueSoonDays ?? 7} days</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 text-xs font-semibold">
        <span className="rounded-full bg-red-50 px-3 py-1 text-red-700 dark:bg-red-950/40 dark:text-red-300">{data?.counts.OVERDUE ?? 0} overdue · {money(data?.overdueAmount ?? 0, currency)}</span>
        <span className="rounded-full bg-amber-50 px-3 py-1 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">{data?.counts.DUE_SOON ?? 0} due soon · {money(data?.dueSoonAmount ?? 0, currency)}</span>
        <span className="rounded-full bg-emerald-50 px-3 py-1 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">{money(data?.collectedThisMonth ?? 0, currency)} collected this month</span>
      </div>
    </div>
    {!data ? <div className="mt-4 h-12 animate-pulse rounded-xl bg-stone-100 dark:bg-stone-800" />
      : !due.length ? <p className="mt-4 rounded-xl bg-stone-50 p-4 text-sm text-stone-500 dark:bg-stone-800/50">All class fees are up to date.{data.counts.NOT_SET ? ` ${data.counts.NOT_SET} student${data.counts.NOT_SET === 1 ? ' has' : 's have'} no fee recorded yet.` : ''}</p>
        : <ul className="mt-4 divide-y divide-stone-100 dark:divide-stone-800">
          {due.slice(0, 6).map((r) => <li key={r.enrollmentId} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-stone-900 dark:text-stone-100">{r.studentName} <span className="font-normal text-stone-500">· {r.batchName}</span></p>
              <p className="text-xs text-stone-500">{whenText(r)}{r.packagePrice != null ? ` · ${money(r.packagePrice, r.currency)}` : ''}</p>
            </div>
            <StatusPill status={r.feeStatus} />
            {r.studentPhone && <a href={waReminder(r)} target="_blank" rel="noreferrer" aria-label={`Send WhatsApp reminder to ${r.studentName}`} className="rounded-lg border border-emerald-200 p-2 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-900 dark:text-emerald-300"><MessageCircle className="h-3.5 w-3.5" /></a>}
            <Link href={`/classes/batches/${r.batchId}?tab=fees`} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700">Renew <ArrowRight className="h-3 w-3" /></Link>
          </li>)}
        </ul>}
    {due.length > 6 && <p className="mt-2 text-xs text-stone-500">+{due.length - 6} more. Open a batch&apos;s Fees tab to see everyone.</p>}
  </section>;
}
