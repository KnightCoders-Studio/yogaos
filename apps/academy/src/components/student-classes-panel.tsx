'use client';
import { Loader } from '@yogaos/ui';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarCheck, CheckCircle2, Clock, Gift, MapPin, Receipt, RefreshCw, Repeat, Star, Timer } from 'lucide-react';
import { getApiClient } from '@yogaos/api-client';
import type { EnrollmentFeeRow, StudentClassesView } from '@yogaos/contracts';

/**
 * Student dashboard "Classes & fees": the student's own fee status (paid until, due, overdue),
 * every class the studio runs split into regular (monthly) and fixed-duration, each with its
 * fee plans, and the student's class fee receipts. Students enquire to join or change a plan;
 * the studio records payments.
 */

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const card = 'rounded-2xl border border-stone-200/90 bg-white p-5 shadow-xs dark:border-stone-800 dark:bg-stone-900/95';

function money(n: number, currency = 'INR') {
  try { return new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 0 }).format(n); } catch { return `${currency} ${n}`; }
}
function day(d: string | null) {
  if (!d) return '—';
  return new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}
function planLabel(p: { name: string; intervalType: string; durationDays: number }) {
  const every = p.intervalType === 'MONTHLY' ? '/ month' : p.intervalType === 'THREE_MONTH' ? '/ 3 months' : p.intervalType === 'YEARLY' ? '/ year' : `/ ${p.durationDays} days`;
  return { name: p.name, every };
}
function feeLine(f: EnrollmentFeeRow) {
  if (f.feeStatus === 'NOT_SET') return { tone: 'stone', text: 'No fee recorded yet. Please pay at the studio desk.' };
  if (f.feeStatus === 'COMPLETE') return { tone: 'emerald', text: `Fully paid till the course ends (${day(f.batchEndDate)}).` };
  if (f.feeStatus === 'OVERDUE') return { tone: 'red', text: `Fee overdue by ${-(f.daysLeft ?? 0)} day${f.daysLeft === -1 ? '' : 's'}. Paid until ${day(f.paidUntil)}.` };
  if (f.feeStatus === 'DUE_SOON') return { tone: 'amber', text: f.daysLeft === 0 ? `Renewal due today. Paid until ${day(f.paidUntil)}.` : `Renewal due in ${f.daysLeft} day${f.daysLeft === 1 ? '' : 's'}. Paid until ${day(f.paidUntil)}.` };
  return { tone: 'emerald', text: `Paid until ${day(f.paidUntil)} (${f.daysLeft} days left).` };
}
const TONE: Record<string, string> = {
  red: 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200',
  amber: 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200',
  emerald: 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200',
  stone: 'border-stone-200 bg-stone-50 text-stone-700 dark:border-stone-700 dark:bg-stone-800/60 dark:text-stone-300',
};

export function StudentClassesPanel({ studentToken }: { studentToken: string }) {
  const [data, setData] = useState<StudentClassesView | null>(null);
  const [error, setError] = useState('');
  const [kind, setKind] = useState<'ALL' | 'REGULAR' | 'FIXED'>('ALL');

  const load = useCallback(async () => {
    setError('');
    try { setData(await getApiClient().getStudentClasses(studentToken)); } catch (e) { setError(e instanceof Error ? e.message : 'Could not load classes.'); }
  }, [studentToken]);
  useEffect(() => { void load(); }, [load]);

  const batches = useMemo(() => (data?.batches ?? []).filter((b) => kind === 'ALL' || (kind === 'FIXED' ? Boolean(b.endDate) : !b.endDate)), [data, kind]);
  const regularCount = (data?.batches ?? []).filter((b) => !b.endDate).length;
  const fixedCount = (data?.batches ?? []).length - regularCount;

  if (error) return <div className={card}><p role="alert" className="text-sm text-red-600">{error}</p><button onClick={() => void load()} className="mt-3 text-sm font-semibold text-emerald-700 underline">Try again</button></div>;
  if (!data) return <Loader />;

  return <div className="space-y-8">
    {/* My fees */}
    <section aria-labelledby="my-fees" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 id="my-fees" className="font-serif text-2xl">My class fees</h2>
        <button onClick={() => void load()} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800"><RefreshCw size={13} />Refresh</button>
      </div>
      {!data.myFees.length ? <p className={`${card} text-sm text-stone-600 dark:text-stone-300`}>You&apos;re not in any class batch yet. Pick a class below and send an enquiry, and the studio will add you.</p>
        : <div className="grid gap-3 md:grid-cols-2">{data.myFees.map((f) => {
          const line = feeLine(f);
          return <article key={f.enrollmentId} className={card}>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-semibold">{f.batchName}</h3>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${f.fixedDuration ? 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300' : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'}`}>{f.fixedDuration ? 'Fixed duration' : 'Regular · monthly'}</span>
              {f.enrollmentStatus === 'PAUSED' && <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-semibold text-stone-500 dark:bg-stone-800">Paused</span>}
            </div>
            <p className="mt-1 text-sm text-stone-500">{f.branchName}{f.packageName ? ` · ${f.packageName} · ${money(f.packagePrice ?? 0, f.currency)}` : ''}</p>
            <p className={`mt-3 flex items-start gap-2 rounded-xl border px-3 py-2 text-sm ${TONE[line.tone]}`}>{line.tone === 'red' || line.tone === 'amber' ? <AlertTriangle size={15} className="mt-0.5 shrink-0" /> : <CheckCircle2 size={15} className="mt-0.5 shrink-0" />}{line.text}</p>
            {f.prize && <p className="mt-2 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100"><Gift size={15} className="mt-0.5 shrink-0" aria-hidden="true" />{f.prize.percent}% off your next fee, won on the leaderboard.</p>}
            {f.lastPayment && <p className="mt-2 text-xs text-stone-500">Last paid {money(f.lastPayment.amount, f.currency)} on {new Date(f.lastPayment.paidAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} · {f.lastPayment.paymentMode.replace('_', ' ')}</p>}
          </article>;
        })}</div>}
    </section>

    {/* All classes with plans */}
    <section aria-labelledby="all-classes" className="space-y-4">
      <div>
        <h2 id="all-classes" className="font-serif text-2xl">Classes & fee plans at {data.studioName || 'your studio'}</h2>
        <p className="mt-1 text-sm text-stone-500">Regular classes run every week and you renew each month (or per plan). Fixed-duration classes run for a set period.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {([['ALL', `All (${data.batches.length})`], ['REGULAR', `Regular classes (${regularCount})`], ['FIXED', `Fixed duration (${fixedCount})`]] as const).map(([k, l]) => <button key={k} onClick={() => setKind(k)} aria-pressed={kind === k} className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${kind === k ? 'bg-emerald-700 text-white' : 'bg-stone-100 text-stone-700 hover:bg-stone-200 dark:bg-stone-800 dark:text-stone-300'}`}>{l}</button>)}
      </div>
      {!batches.length ? <p className={`${card} text-sm text-stone-500`}>No {kind === 'FIXED' ? 'fixed-duration' : kind === 'REGULAR' ? 'regular' : ''} classes are open right now.</p>
        : <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{batches.map((b) => {
          const fixed = Boolean(b.endDate);
          const days = [...new Set(b.weeklySlots.map((s) => DAY[s.dayOfWeek]))].join(', ');
          const time = b.weeklySlots[0] ? `${b.weeklySlots[0].startTime}–${b.weeklySlots[0].endTime}` : null;
          return <article key={b.id} className={`${card} flex flex-col`}>
            <div className="flex flex-wrap items-center gap-2">
              <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${fixed ? 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300' : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'}`}>{fixed ? <Timer size={12} /> : <Repeat size={12} />}{fixed ? 'Fixed duration' : 'Regular class'}</span>
              <span className="text-[11px] font-semibold text-stone-500">{b.deliveryMode === 'OFFLINE' ? 'Studio' : b.deliveryMode === 'ONLINE' ? 'Online' : 'Studio + Online'}</span>
              {b.enrolled && <span className="ml-auto rounded-full bg-emerald-700 px-2 py-0.5 text-[11px] font-semibold text-white">You&apos;re enrolled</span>}
            </div>
            <h3 className="mt-3 text-lg font-semibold">{b.name}</h3>
            <ul className="mt-2 space-y-1 text-sm text-stone-600 dark:text-stone-400">
              {b.instructorName && <li className="flex items-center gap-2"><Star size={13} className="text-emerald-600" />With {b.instructorName}</li>}
              {days && <li className="flex items-center gap-2"><CalendarCheck size={13} className="text-emerald-600" />{days}{time ? ` · ${time}` : ''}</li>}
              <li className="flex items-center gap-2"><Clock size={13} className="text-emerald-600" />{b.sessionDurationMins} min · {fixed ? `${day(b.startDate)} to ${day(b.endDate)}` : `Ongoing since ${day(b.startDate)}`}</li>
              <li className="flex items-center gap-2"><MapPin size={13} className="text-emerald-600" />{b.branchName}{b.branchCity ? `, ${b.branchCity}` : ''}</li>
            </ul>
            <div className="mt-3 flex-1 space-y-1.5 rounded-xl bg-stone-50 p-3 dark:bg-stone-800/60">
              {b.pricingPackages.length ? b.pricingPackages.map((p) => {
                const l = planLabel(p);
                return <div key={p.id} className="flex items-baseline justify-between gap-2 text-sm">
                  <span>{l.name}</span>
                  <span className="text-right font-semibold text-emerald-800 dark:text-emerald-300">{p.effectivePrice < p.price && <s className="mr-1 text-xs font-normal text-stone-400">{money(p.price, p.currency)}</s>}{money(p.effectivePrice, p.currency)} <span className="text-xs font-normal text-stone-500">{fixed && p.intervalType === 'CUSTOM' ? '' : l.every}</span></span>
                </div>;
              }) : b.dropInPrice != null ? <div className="flex justify-between text-sm"><span>Drop-in class</span><span className="font-semibold">{money(b.dropInPrice, b.currency)}</span></div>
                : <p className="text-sm text-stone-500">Ask the studio for fees.</p>}
            </div>
            {!b.enrolled && data.studioSlug && <Link href={`/site/${data.studioSlug}/classes/${b.id}#join`} className="mt-4 inline-flex items-center justify-center rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800">Join & pay</Link>}
          </article>;
        })}</div>}
    </section>

    {/* Receipts */}
    {data.myPayments.length > 0 && <section aria-labelledby="fee-receipts" className="space-y-3">
      <h2 id="fee-receipts" className="font-serif text-2xl">Class fee receipts</h2>
      <ul className={`${card} divide-y divide-stone-100 p-0 dark:divide-stone-800`}>
        {data.myPayments.map((p) => <li key={p.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
          <Receipt size={16} className="text-emerald-600" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{money(p.amount, p.currency)} · {p.batchName}</p>
            <p className="text-xs text-stone-500">{p.periodStart ? `${day(p.periodStart)} – ${day(p.periodEnd)}` : 'Class fee'} · {p.paymentMode.replace('_', ' ')}</p>
          </div>
          <div className="text-right text-xs text-stone-500">{new Date(p.paidAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}<br />{p.receiptNumber}</div>
        </li>)}
      </ul>
    </section>}
  </div>;
}
