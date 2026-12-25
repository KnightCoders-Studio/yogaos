'use client';
import { Loader } from '@yogaos/ui';

import { useEffect, useState } from 'react';
import { CalendarDays, Download, FileText, GraduationCap, ReceiptText, ShoppingBag } from 'lucide-react';
import { downloadInvoicePdf } from '@yogaos/api-client';
import { cardStyle, instituteRequest, secondaryStyle } from '../lib/institute-api';

type Bill = {
  kind: 'invoice' | 'fee' | 'shop'; id: string; number: string; title: string; detail: string; imageUrl: string | null; date: string;
  total: number; paid: number; due: number; refunded: number; status: string; hasInvoice: boolean;
  payments: { receiptNumber: string | null; paymentMode: string; paidAt: string; amount: number }[];
};
type History = { bills: Bill[]; hasMore: boolean };
const money = (n: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: n % 1 ? 2 : 0 }).format(n);
const date = (v: string) => new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const words = (v: string) => v === 'UPI' ? v : v.toLowerCase().replaceAll('_', ' ').replace(/^./, (x) => x.toUpperCase());
const GOOD = 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200', WAIT = 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200', OFF = 'bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300';
const STATUS: Record<string, [label: string, style: string]> = {
  PAID: ['Paid', GOOD], PARTIALLY_PAID: ['Partly paid', WAIT], ISSUED: ['Not paid', WAIT], DRAFT: ['Not paid', WAIT],
  VOID: ['Cancelled', OFF], CREDITED: ['Refunded', OFF], REFUNDED: ['Refunded', OFF], PARTIALLY_REFUNDED: ['Partly refunded', OFF],
};
const ICON = { invoice: GraduationCap, fee: CalendarDays, shop: ShoppingBag };

function BillCard({ bill, busy, onDownload }: { bill: Bill; busy: boolean; onDownload: () => void }) {
  const Icon = ICON[bill.kind], [label, style] = STATUS[bill.status] ?? [words(bill.status), OFF];
  return <article className={`${cardStyle} flex flex-col !p-4 sm:!p-5`}>
    <div className="flex items-start gap-3">
      {bill.imageUrl ? <img src={bill.imageUrl} alt="" className="h-14 w-14 shrink-0 rounded-xl border border-stone-200 object-cover dark:border-stone-700" /> : <span className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"><Icon size={24} aria-hidden="true" /></span>}
      <div className="min-w-0 flex-1"><h3 className="break-words font-semibold leading-snug">{bill.title}</h3><p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">{bill.kind === 'fee' ? bill.detail : `${bill.detail} · ${date(bill.date)}`}</p></div>
    </div>
    <dl className="mt-4 flex items-end justify-between gap-3">
      <div><dt className="text-xs text-stone-500 dark:text-stone-400">Total</dt><dd className="flex flex-wrap items-center gap-2 text-xl font-bold tabular-nums">{money(bill.total)}<span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${style}`}>{label}</span></dd></div>
      {(bill.due > 0 || bill.refunded > 0) && <div className="flex gap-4 text-right">
        {bill.paid > 0 && <div><dt className="text-xs text-stone-500 dark:text-stone-400">Paid</dt><dd className="font-semibold tabular-nums">{money(bill.paid)}</dd></div>}
        {bill.refunded > 0 && <div><dt className="text-xs text-stone-500 dark:text-stone-400">Refunded</dt><dd className="font-semibold tabular-nums">{money(bill.refunded)}</dd></div>}
        {bill.due > 0 && <div><dt className="text-xs text-stone-500 dark:text-stone-400">Due</dt><dd className="font-semibold tabular-nums text-amber-800 dark:text-amber-300">{money(bill.due)}</dd></div>}
      </div>}
    </dl>
    <div className="mb-4 mt-3 space-y-1 border-t border-stone-100 pt-3 text-xs text-stone-500 dark:border-stone-800 dark:text-stone-400">
      <p className="flex items-center gap-1.5"><FileText size={13} aria-hidden="true" className="shrink-0" /><span className="min-w-0 break-all">{bill.number}</span></p>
      {bill.payments.map((p, i) => <p key={i} className="flex items-center gap-1.5"><ReceiptText size={13} aria-hidden="true" className="shrink-0" /><span className="min-w-0 flex-1">{words(p.paymentMode)} · {date(p.paidAt)}{p.receiptNumber && p.receiptNumber !== bill.number ? ` · ${p.receiptNumber}` : ''}</span>{bill.payments.length > 1 && <span className="font-medium tabular-nums">{money(p.amount)}</span>}</p>)}
    </div>
    {bill.hasInvoice ? <button type="button" className={`${secondaryStyle} mt-auto w-full`} aria-label={`Download invoice ${bill.number}`} disabled={busy} onClick={onDownload}><Download size={16} aria-hidden="true" />{busy ? 'Preparing invoice…' : 'Download invoice'}</button>
      : <p className="mt-auto text-xs text-stone-500 dark:text-stone-400">The invoice is ready once the studio confirms your payment.</p>}
  </article>;
}

/** Invoices, class fees and shop orders of a student who signs in with the login their studio gave them. */
export function PortalPaymentHistory({ token }: { token: string }) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<History | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  useEffect(() => {
    let alive = true;
    setError('');
    instituteRequest<History>(`/public/student-portal/billing-history?page=${page}`, token)
      .then((d) => { if (alive) setData(d); })
      .catch((e) => { if (alive) setError(e instanceof Error ? e.message : 'Payments could not be loaded.'); });
    return () => { alive = false; };
  }, [token, page]);

  const download = async (bill: Bill) => {
    setBusy(bill.id); setError('');
    try { await downloadInvoicePdf(`/public/student-portal/bills/${bill.kind}/${bill.id}/pdf`, token, bill.number); }
    catch (e) { setError(e instanceof Error ? e.message : 'The invoice could not be downloaded. Try again.'); } finally { setBusy(''); }
  };

  return <section id="payment-history" className="scroll-mt-28 space-y-4">
    <h2 className="font-serif text-2xl">Payments &amp; invoices</h2>
    {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
    {!data ? !error && <Loader label="Loading payments…" /> : <>
      {data.bills.length ? <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{data.bills.map((b) => <BillCard key={`${b.kind}-${b.id}`} bill={b} busy={busy === b.id} onDownload={() => void download(b)} />)}</div> : <p className={cardStyle}>No invoices or payments yet.</p>}
      {(page > 1 || data.hasMore) && <div className="flex gap-2"><button type="button" className={secondaryStyle} disabled={page === 1} onClick={() => setPage(page - 1)}>Newer</button><button type="button" className={secondaryStyle} disabled={!data.hasMore} onClick={() => setPage(page + 1)}>Older</button></div>}
    </>}
  </section>;
}
