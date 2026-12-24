'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { downloadInvoicePdf } from '@yogaos/api-client';
import type { PaymentView } from './portal-payment-history';
import { instituteRequest, cardStyle, secondaryStyle } from '../lib/institute-api';

type Payment = { id: string; receiptNumber: string | null; amount: number; refundedAmount: number; currency: string; paymentMode: string; paidAt: string };
type Invoice = { id: string; invoiceNumber: string; status: string; issueDate: string; currency: string; totalAmount: number; amountPaid: number; balanceDue: number; institute: string; title: string; admissionStatus: string | null; payments: Payment[] };
const money = (amount: number, currency: string) => new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(amount);
const date = (value: string) => new Date(value).toLocaleDateString('en-IN');

export function AcademyPaymentHistory({ token, view = 'all' }: { token: string; view?: PaymentView }) {
  const [rows, setRows] = useState<Invoice[] | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(n => n + 1), []);

  useEffect(() => { window.addEventListener('focus', refresh); return () => window.removeEventListener('focus', refresh); }, [refresh]);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    instituteRequest<Invoice[]>('/academy/admissions/payments', token)
      .then(data => { if (active) setRows(data); })
      .catch(e => { if (active) { setRows(null); setError(e instanceof Error ? e.message : 'Unable to load payments'); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token, revision]);

  const download = async (invoice: Invoice) => {
    try {
      setDownloadingId(invoice.id);
      setError('');
      await downloadInvoicePdf(`/academy/admissions/payments/${invoice.id}/pdf`, token, invoice.invoiceNumber);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not download invoice PDF');
    } finally {
      setDownloadingId(null);
    }
  };

  // Receipts: only the invoices something was paid on, without the amounts still to pay.
  const shown = rows && (view === 'receipts' ? rows.filter(r => r.payments.length) : rows);

  return <section id="payment-history" className="space-y-4 scroll-mt-28">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h2 className="font-serif text-2xl">{view === 'invoices' ? 'Payments' : view === 'receipts' ? 'Receipts' : 'Payments & receipts'}</h2><p className="text-sm text-stone-500">Your latest 100 linked invoices and recorded payments, including payments awaiting enrollment confirmation.</p></div>
      <button className={secondaryStyle} onClick={refresh} disabled={loading}>{loading ? 'Refreshing…' : 'Refresh payments'}</button>
    </div>
    {error && <p role="alert" className="text-red-600">{error}</p>}
    {loading ? <p role="status">Loading payment history…</p> : shown?.length ? shown.map(invoice => <article key={invoice.id} className={cardStyle}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h3 className="font-semibold">{invoice.title}</h3><p className="text-sm text-stone-500">{invoice.institute} · {invoice.invoiceNumber} · {date(invoice.issueDate)}</p></div>
        <span className="rounded-full bg-stone-100 px-3 py-1 text-xs text-stone-900">{invoice.status.replaceAll('_', ' ')}</span>
      </div>
      {view === 'receipts' ? <div className="h-3" /> : <div className="my-4 grid grid-cols-1 gap-3 text-sm min-[360px]:grid-cols-2 sm:grid-cols-3">
        {([['Invoice total', invoice.totalAmount], ['Paid', invoice.amountPaid], ['Balance due', invoice.balanceDue]] as const).map(([label, value]) => <div key={label}><p className="text-xs text-stone-500">{label}</p><strong>{money(value, invoice.currency)}</strong></div>)}
      </div>}
      {invoice.admissionStatus && <p className="mb-3 text-sm">Admission: {invoice.admissionStatus.replaceAll('_', ' ')}{invoice.status === 'PAID' && invoice.admissionStatus === 'APPROVED' ? ' · Payment received. Institute confirmation pending.' : ''}</p>}
      <button className={secondaryStyle} onClick={() => download(invoice)} disabled={downloadingId === invoice.id}>{downloadingId === invoice.id ? 'Preparing PDF…' : 'Download invoice PDF'}</button>
      {view !== 'invoices' && invoice.payments.length > 0 && <div className="mt-4 space-y-2 border-t pt-3"><h4 className="text-xs font-semibold uppercase text-stone-500">Transactions</h4>{invoice.payments.map(payment => <div key={payment.id} className="flex flex-wrap justify-between gap-2 text-sm"><span>{payment.receiptNumber || 'Receipt pending'} · {payment.paymentMode.replaceAll('_', ' ')} · {date(payment.paidAt)}</span><span>{money(payment.amount, payment.currency)}{payment.refundedAmount > 0 ? ` (refunded ${money(payment.refundedAmount, payment.currency)})` : ''}</span></div>)}</div>}
    </article>) : !error && view === 'receipts' ? <div className={cardStyle}>No receipts yet. A receipt shows here for each payment the studio has received.</div> : !error && <div className={cardStyle}>No linked invoices yet. If the studio collected a fee against a separate invoice, ask the institute to link it to your admission. Do not pay again. <Link href="/applications" className="underline">View applications</Link></div>}
  </section>;
}
