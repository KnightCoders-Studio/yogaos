'use client';
import { Loader, Toast } from '@yogaos/ui';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarClock, CheckCircle2, Gift, History, IndianRupee, MessageCircle, RefreshCw, Search, Wallet } from 'lucide-react';
import { getApiClient } from '@yogaos/api-client';
import type { BatchDetails, BatchFeesSummary, EnrollmentFeeRow, EnrollmentFeeStatus, EnrollmentPaymentRow } from '@yogaos/contracts';
import { DownloadInvoice } from './download-invoice';
import { FormModal } from './form-modal';

/**
 * Fees tab of a batch. Regular classes: each student pays per plan (monthly, 3 months, ...)
 * and renews; "paid until" moves forward on every payment. Fixed-duration batches: a
 * student is complete once paid up to the batch end date.
 */

const STATUS_META: Record<EnrollmentFeeStatus, { label: string; cls: string }> = {
  OVERDUE: { label: 'Overdue', cls: 'bg-red-50 text-red-700 ring-red-200 dark:bg-red-950/40 dark:text-red-300 dark:ring-red-900' },
  DUE_SOON: { label: 'Due soon', cls: 'bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900' },
  PAID: { label: 'Paid', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900' },
  COMPLETE: { label: 'Fully paid', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900' },
  NOT_SET: { label: 'No payment yet', cls: 'bg-stone-100 text-stone-600 ring-stone-200 dark:bg-stone-800 dark:text-stone-300 dark:ring-stone-700' },
};
const MODES = [['CASH', 'Cash'], ['UPI', 'UPI'], ['CARD', 'Card'], ['BANK_TRANSFER', 'Bank transfer']] as const;
const FILTERS: Array<['ALL' | EnrollmentFeeStatus, string]> = [['ALL', 'All'], ['OVERDUE', 'Overdue'], ['DUE_SOON', 'Due soon'], ['NOT_SET', 'No payment yet'], ['PAID', 'Paid']];

export function money(n: number, currency = 'INR') {
  try { return new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 0 }).format(n); } catch { return `${currency} ${n}`; }
}
export function dayLabel(day: string | null) {
  if (!day) return '—';
  return new Date(`${day}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}
function addDays(day: string, n: number) {
  return new Date(new Date(`${day}T00:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);
}
export function whenText(r: EnrollmentFeeRow) {
  if (r.daysLeft == null) return 'No fee recorded';
  if (r.feeStatus === 'COMPLETE') return 'Paid till batch end';
  if (r.daysLeft < 0) return `Overdue by ${-r.daysLeft} day${r.daysLeft === -1 ? '' : 's'}`;
  if (r.daysLeft === 0) return 'Due today';
  return `${r.daysLeft} day${r.daysLeft === 1 ? '' : 's'} left`;
}
export function waReminder(r: EnrollmentFeeRow, studio?: string) {
  let d = r.studentPhone.replace(/\D/g, '');
  if (d.length === 10) d = `91${d}`;
  const amount = r.packagePrice != null ? ` of ${money(r.packagePrice, r.currency)}` : '';
  const text = r.feeStatus === 'OVERDUE'
    ? `Namaste ${r.studentName.split(' ')[0]}, your fee${amount} for ${r.batchName} was due on ${dayLabel(r.paidUntil ? addDays(r.paidUntil, 1) : null)}. Please renew to continue your classes. Thank you!${studio ? ` – ${studio}` : ''}`
    : `Namaste ${r.studentName.split(' ')[0]}, a gentle reminder that your fee${amount} for ${r.batchName} is due on ${dayLabel(r.paidUntil ? addDays(r.paidUntil, 1) : null)}. Thank you!${studio ? ` – ${studio}` : ''}`;
  return `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
}
export function StatusPill({ status }: { status: EnrollmentFeeStatus }) {
  const m = STATUS_META[status];
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${m.cls}`}>{m.label}</span>;
}

export function BatchFeesTab({ batch, canRecord }: { batch: BatchDetails; canRecord: boolean }) {
  const [data, setData] = useState<BatchFeesSummary | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'ALL' | EnrollmentFeeStatus>('ALL');
  const [search, setSearch] = useState('');
  const [renewing, setRenewing] = useState<EnrollmentFeeRow | null>(null);
  const [history, setHistory] = useState<EnrollmentFeeRow | null>(null);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setData(await getApiClient().getBatchFees(batch.id)); } catch (e) { setError(e instanceof Error ? e.message : 'Could not load fees.'); } finally { setLoading(false); }
  }, [batch.id]);
  useEffect(() => { void load(); }, [load]);

  const rows = useMemo(() => (data?.rows ?? []).filter((r) =>
    (filter === 'ALL' || r.feeStatus === filter || (filter === 'PAID' && r.feeStatus === 'COMPLETE'))
    && (!search.trim() || `${r.studentName} ${r.studentPhone}`.toLowerCase().includes(search.trim().toLowerCase()))), [data, filter, search]);
  const currency = data?.currency ?? 'INR';
  const fixed = Boolean(batch.endDate);
  const activePackages = (batch.pricingPackages ?? []).filter((p) => p.isActive);

  return <div className="space-y-5">
    <div className={`flex flex-wrap items-start gap-3 rounded-2xl border p-4 text-sm ${fixed ? 'border-sky-200 bg-sky-50/60 text-sky-900 dark:border-sky-900 dark:bg-sky-950/20 dark:text-sky-200' : 'border-emerald-200 bg-emerald-50/60 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/20 dark:text-emerald-200'}`}>
      <CalendarClock className="mt-0.5 h-4 w-4 shrink-0" />
      <p className="flex-1">{fixed
        ? <><b>Fixed duration</b> batch, ends {dayLabel(batch.endDate!.slice(0, 10))}. Record each student&apos;s fee; they show as fully paid once paid till the end.</>
        : <><b>Regular class</b> with no end date. Students pay per plan (e.g. monthly). Each payment moves their &quot;paid until&quot; date forward, and they show as due a week before it ends.</>}</p>
      <button onClick={() => void load()} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold hover:bg-white/60 dark:hover:bg-white/5"><RefreshCw className="h-3.5 w-3.5" />Refresh</button>
    </div>

    {notice && <Toast variant="success" onClose={() => setNotice('')}>{notice}</Toast>}

    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      {[
        { label: 'Overdue', value: data?.counts.OVERDUE ?? 0, sub: money(data?.overdueAmount ?? 0, currency), Icon: AlertTriangle, tone: 'text-red-600 bg-red-50 dark:bg-red-950/40' , f: 'OVERDUE' as const },
        { label: `Due in ${data?.dueSoonDays ?? 7} days`, value: data?.counts.DUE_SOON ?? 0, sub: money(data?.dueSoonAmount ?? 0, currency), Icon: CalendarClock, tone: 'text-amber-600 bg-amber-50 dark:bg-amber-950/40', f: 'DUE_SOON' as const },
        { label: 'Paid', value: (data?.counts.PAID ?? 0) + (data?.counts.COMPLETE ?? 0), sub: 'up to date', Icon: CheckCircle2, tone: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40', f: 'PAID' as const },
        { label: 'No payment yet', value: data?.counts.NOT_SET ?? 0, sub: 'record first fee', Icon: Wallet, tone: 'text-stone-600 bg-stone-100 dark:bg-stone-800', f: 'NOT_SET' as const },
        { label: 'Collected this month', value: money(data?.collectedThisMonth ?? 0, currency), sub: 'class fees', Icon: IndianRupee, tone: 'text-emerald-700 bg-emerald-50 dark:bg-emerald-950/40', f: 'ALL' as const },
      ].map((c) => <button key={c.label} onClick={() => setFilter(c.f)} className={`rounded-2xl border bg-white p-4 text-left transition hover:shadow-sm dark:bg-stone-900 ${filter === c.f && c.f !== 'ALL' ? 'border-emerald-400 ring-2 ring-emerald-500/20' : 'border-stone-200 dark:border-stone-800'} ${c.f === 'ALL' ? 'col-span-2 lg:col-span-1' : ''}`}>
        <span className={`inline-flex h-8 w-8 items-center justify-center rounded-lg ${c.tone}`}><c.Icon className="h-4 w-4" /></span>
        <p className="mt-3 text-2xl font-bold text-stone-900 dark:text-stone-100">{c.value}</p>
        <p className="text-xs font-medium text-stone-500">{c.label} · {c.sub}</p>
      </button>)}
    </div>

    <div className="flex flex-wrap items-center gap-2">
      {FILTERS.map(([f, label]) => <button key={f} onClick={() => setFilter(f)} className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${filter === f ? 'bg-emerald-600 text-white' : 'bg-stone-100 text-stone-700 hover:bg-stone-200 dark:bg-stone-800 dark:text-stone-300'}`}>{label}{f !== 'ALL' && data ? ` (${f === 'PAID' ? data.counts.PAID + data.counts.COMPLETE : data.counts[f]})` : ''}</button>)}
      <label className="relative ml-auto w-full sm:w-64">
        <span className="sr-only">Search students</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name or phone" className="w-full rounded-xl border border-stone-200 bg-white py-2 pl-9 pr-3 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 dark:border-stone-700 dark:bg-stone-900" />
      </label>
    </div>

    {error ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">{error}</p>
      : loading && !data ? <Loader />
        : !data?.rows.length ? <div className="rounded-2xl border border-dashed border-stone-300 p-10 text-center text-sm text-stone-500 dark:border-stone-700">No active students in this batch yet. Add students from the Students tab, then record their fees here.</div>
          : !rows.length ? <p className="rounded-xl border border-dashed p-6 text-center text-sm text-stone-500 dark:border-stone-700">No students match this filter.</p>
            : <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900">
              <ul className="divide-y divide-stone-100 dark:divide-stone-800">
                {rows.map((r) => <li key={r.enrollmentId} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-stone-900 dark:text-stone-100">{r.studentName}</p>
                      <StatusPill status={r.feeStatus} />
                      {r.enrollmentStatus === 'PAUSED' && <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-semibold text-stone-500 dark:bg-stone-800">Paused</span>}
                      {r.prize && <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-200"><Gift className="h-3 w-3" aria-hidden />{r.prize.percent}% leaderboard discount</span>}
                    </div>
                    <p className="mt-0.5 text-xs text-stone-500">{r.studentPhone} · {r.packageName ? `${r.packageName} · ${money(r.packagePrice ?? 0, r.currency)}` : 'No plan chosen'}</p>
                  </div>
                  <div className="text-sm sm:w-44">
                    <p className={`font-semibold ${r.feeStatus === 'OVERDUE' ? 'text-red-600 dark:text-red-400' : r.feeStatus === 'DUE_SOON' ? 'text-amber-600 dark:text-amber-400' : 'text-stone-800 dark:text-stone-200'}`}>{whenText(r)}</p>
                    <p className="text-xs text-stone-500">{r.paidUntil ? `Paid until ${dayLabel(r.paidUntil)}` : 'Not paid yet'}</p>
                  </div>
                  <div className="text-xs text-stone-500 sm:w-36">{r.lastPayment ? <>Last: {money(r.lastPayment.amount, r.currency)}<br />{new Date(r.lastPayment.paidAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} · {r.lastPayment.paymentMode.replace('_', ' ')}</> : 'No payments'}</div>
                  <div className="flex flex-wrap gap-2">
                    {canRecord && r.feeStatus !== 'COMPLETE' && <button onClick={() => setRenewing(r)} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700"><Wallet className="h-3.5 w-3.5" />{r.paidUntil ? 'Renew / Mark paid' : 'Record fee'}</button>}
                    {(r.feeStatus === 'OVERDUE' || r.feeStatus === 'DUE_SOON') && r.studentPhone && <a href={waReminder(r)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 dark:border-emerald-900 dark:text-emerald-300 dark:hover:bg-emerald-950/30"><MessageCircle className="h-3.5 w-3.5" />Remind</a>}
                    <button onClick={() => setHistory(r)} aria-label={`Payment history for ${r.studentName}`} className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 px-3 py-2 text-xs font-semibold text-stone-600 hover:bg-stone-50 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800"><History className="h-3.5 w-3.5" />History</button>
                  </div>
                </li>)}
              </ul>
            </div>}

    {renewing && <RecordFeeModal row={renewing} packages={activePackages} today={data?.today ?? new Date().toISOString().slice(0, 10)} batchEnd={batch.endDate ? batch.endDate.slice(0, 10) : null} onClose={() => setRenewing(null)} onSaved={(msg) => { setRenewing(null); setNotice(msg); void load(); }} />}
    {history && <PaymentHistoryModal row={history} onClose={() => setHistory(null)} />}
  </div>;
}

export function RecordFeeModal({ row, packages, today, batchEnd, onClose, onSaved }: {
  row: EnrollmentFeeRow;
  packages: NonNullable<BatchDetails['pricingPackages']>;
  today: string;
  batchEnd: string | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const initialPkg = packages.find((p) => p.id === row.pricingPackageId) ?? packages[0] ?? null;
  const [pkgId, setPkgId] = useState(initialPkg?.id ?? '');
  const pkg = packages.find((p) => p.id === pkgId) ?? null;
  const [usePrize, setUsePrize] = useState(!!row.prize);
  const toPay = (price: number, discounted = usePrize) => String(discounted && row.prize ? Math.round(price * (100 - row.prize.percent)) / 100 : price);
  const [amount, setAmount] = useState(() => { const price = initialPkg?.effectivePrice ?? row.packagePrice; return price == null ? '' : toPay(price); });
  const [mode, setMode] = useState<(typeof MODES)[number][0]>('CASH');
  const continueFrom = row.paidUntil ? addDays(row.paidUntil, 1) : today;
  const longOverdue = row.daysLeft != null && row.daysLeft < -15;
  const [start, setStart] = useState(continueFrom);
  const [utr, setUtr] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [key] = useState(() => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `fee-${Date.now()}-${Math.random().toString(36).slice(2)}`));

  let end = pkg ? addDays(start, Math.max(1, pkg.durationDays) - 1) : null;
  if (end && batchEnd && end > batchEnd) end = batchEnd;

  async function save() {
    if (!pkg) { setError('Choose a fee plan. Add plans in the Pricing tab first.'); return; }
    const amt = Number(amount);
    if (!(amt > 0)) { setError('Enter the amount received.'); return; }
    setBusy(true); setError('');
    try {
      const res = await getApiClient().recordEnrollmentPayment(row.enrollmentId, {
        pricingPackageId: pkg.id,
        amount: amt,
        paymentMode: mode,
        utrReference: utr.trim() || null,
        periodStart: start !== continueFrom || !row.paidUntil ? start : null,
        notes: notes.trim() || null,
        prizeId: usePrize ? row.prize?.id : null,
        idempotencyKey: key,
      });
      onSaved(`${money(amt, row.currency)} recorded for ${row.studentName}. Paid until ${dayLabel(res.fee.paidUntil)}. Receipt ${res.payment.receiptNumber ?? ''}`.trim());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not record the fee.');
    } finally { setBusy(false); }
  }

  const input = 'w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100';
  return <FormModal title={row.paidUntil ? 'Renew / mark fee paid' : 'Record first fee'} subtitle={`${row.studentName} · ${row.batchName}`} onClose={onClose} error={error} size="sm">
    <div className="space-y-4">
      <div>
        <label htmlFor="fee-plan" className="mb-1 block text-sm font-medium">Fee plan</label>
        {packages.length ? <select id="fee-plan" className={input} value={pkgId} onChange={(e) => { setPkgId(e.target.value); const p = packages.find((x) => x.id === e.target.value); if (p) setAmount(toPay(p.effectivePrice)); }}>
          {packages.map((p) => <option key={p.id} value={p.id}>{(p.label || p.intervalType.replace('_', ' ').toLowerCase())} · {p.durationDays} days · {money(p.effectivePrice, p.currency)}</option>)}
        </select> : <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">This batch has no active fee plans. Add one in the Pricing tab (e.g. Monthly · 30 days).</p>}
      </div>
      {row.prize && <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
        <input type="checkbox" className="mt-0.5 h-4 w-4 accent-emerald-700" checked={usePrize} onChange={(e) => { setUsePrize(e.target.checked); if (pkg) setAmount(toPay(pkg.effectivePrice, e.target.checked)); }} />
        <span><b>Take {row.prize.percent}% off</b> · won on the leaderboard (place {row.prize.rank}, {new Date(`${row.prize.month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })})</span>
      </label>}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="fee-amount" className="mb-1 block text-sm font-medium">Amount received</label>
          <input id="fee-amount" className={input} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>
        <div>
          <label htmlFor="fee-start" className="mb-1 block text-sm font-medium">Covers from</label>
          <input id="fee-start" type="date" className={input} value={start} onChange={(e) => setStart(e.target.value || continueFrom)} />
        </div>
      </div>
      <div className="rounded-xl bg-emerald-50 px-3 py-2.5 text-xs text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">
        {end ? <>Covers <b>{dayLabel(start)}</b> to <b>{dayLabel(end)}</b>. New &quot;paid until&quot;: <b>{dayLabel(end)}</b>.</> : 'Pick a plan to see the period.'}
        {longOverdue && start === continueFrom && <span className="mt-1 block text-amber-700 dark:text-amber-300">Overdue for a while. If the student took a break, set &quot;Covers from&quot; to today instead. <button type="button" className="font-semibold underline" onClick={() => setStart(today)}>Use today</button></span>}
      </div>
      <fieldset>
        <legend className="mb-1 text-sm font-medium">Paid by</legend>
        <div className="flex flex-wrap gap-2">{MODES.map(([v, l]) => <button type="button" key={v} onClick={() => setMode(v)} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ring-1 transition ${mode === v ? 'bg-emerald-600 text-white ring-emerald-600' : 'ring-stone-200 hover:bg-stone-50 dark:ring-stone-700 dark:hover:bg-stone-800'}`}>{l}</button>)}</div>
      </fieldset>
      {(mode === 'UPI' || mode === 'BANK_TRANSFER' || mode === 'CARD') && <div>
        <label htmlFor="fee-utr" className="mb-1 block text-sm font-medium">Reference / UTR <span className="font-normal text-stone-400">(optional)</span></label>
        <input id="fee-utr" className={input} value={utr} onChange={(e) => setUtr(e.target.value)} />
      </div>}
      <div>
        <label htmlFor="fee-notes" className="mb-1 block text-sm font-medium">Note <span className="font-normal text-stone-400">(optional)</span></label>
        <input id="fee-notes" className={input} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. paid by parent" />
      </div>
      <div className="flex justify-end gap-2 pt-1">
        <button type="button" onClick={onClose} className="rounded-xl border border-stone-200 px-4 py-2 text-sm font-medium hover:bg-stone-50 dark:border-stone-700 dark:hover:bg-stone-800">Cancel</button>
        <button type="button" disabled={busy || !pkg} onClick={() => void save()} className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">{busy ? 'Saving…' : 'Save payment'}</button>
      </div>
    </div>
  </FormModal>;
}

export function PaymentHistoryModal({ row, onClose }: { row: EnrollmentFeeRow; onClose: () => void }) {
  const [items, setItems] = useState<EnrollmentPaymentRow[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { getApiClient().listEnrollmentPayments(row.enrollmentId).then(setItems).catch((e) => setError(e instanceof Error ? e.message : 'Could not load payments.')); }, [row.enrollmentId]);
  return <FormModal title="Fee history" subtitle={`${row.studentName} · ${row.batchName}`} onClose={onClose} error={error} size="sm">
    {!items ? <Loader label="Loading…" /> : !items.length ? <p className="text-sm text-stone-500">No fees recorded yet.</p> : <ul className="divide-y divide-stone-100 dark:divide-stone-800">
      {items.map((p) => <li key={p.id} className="flex items-start justify-between gap-3 py-3 text-sm">
        <div>
          <p className="font-semibold">{money(p.amount, p.currency)} <span className="text-xs font-normal text-stone-500">· {p.paymentMode.replace('_', ' ')}</span></p>
          <p className="text-xs text-stone-500">{p.periodStart ? `${dayLabel(p.periodStart)} – ${dayLabel(p.periodEnd)}` : 'No period'}{p.utrReference ? ` · Ref ${p.utrReference}` : ''}</p>
        </div>
        <div className="text-right text-xs text-stone-500">{new Date(p.paidAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}<br />{p.receiptNumber}<div className="mt-2"><DownloadInvoice path={`/billing/payments/${p.id}/pdf`} number={p.receiptNumber ?? p.id.slice(0, 8)} /></div></div>
      </li>)}
    </ul>}
  </FormModal>;
}
