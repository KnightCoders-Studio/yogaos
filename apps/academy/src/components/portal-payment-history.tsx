'use client';

import { useEffect, useState } from 'react';
import { getApiClient } from '@yogaos/api-client';
import { cardStyle, instituteRequest, secondaryStyle } from '../lib/institute-api';

type Invoice = { id: string; invoiceNumber: string; issueDate: string; totalAmount: number; amountPaid: number; balanceDue: number; status: string };
type Payment = { id: string; invoiceNumber: string | null; receiptNumber: string; amount: number; refundedAmount: number; paymentMode: string; paidAt: string };
type History = { invoices: Invoice[]; payments: Payment[]; hasMoreInvoices: boolean; hasMorePayments: boolean };
const money = (n: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(n);
const date = (v: string) => new Date(v).toLocaleDateString('en-IN');
const words = (v: string) => v === 'UPI' ? v : v.toLowerCase().replaceAll('_', ' ').replace(/^./, (x) => x.toUpperCase());

/** Invoices and payments of a student who signs in with the login their studio gave them. */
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

  const download = async (invoice: Invoice) => {
    setBusy(invoice.id); setError('');
    try {
      const res = await fetch(`${getApiClient().getBaseUrl()}/public/student-portal/invoices/${invoice.id}/pdf`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
      if (!res.ok) throw new Error('The PDF could not be downloaded. Try again.');
      const url = URL.createObjectURL(await res.blob()), a = document.createElement('a');
      a.href = url; a.download = `invoice-${invoice.invoiceNumber.replace(/[^A-Za-z0-9._-]/g, '-')}.pdf`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { setError(e instanceof Error ? e.message : 'The PDF could not be downloaded. Try again.'); } finally { setBusy(''); }
  };

  return <section id="payment-history" className="scroll-mt-28 space-y-4">
    <h2 className="font-serif text-2xl">Payments &amp; receipts</h2>
    {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    {!data ? !error && <p role="status" className="text-sm text-stone-500">Loading payments…</p> : <>
      {!data.invoices.length && !data.payments.length && <p className={cardStyle}>No invoices or payments yet.</p>}
      {data.invoices.length > 0 && <div className="grid gap-3 lg:grid-cols-2">{data.invoices.map((i) => <article key={i.id} className={cardStyle}>
        <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-semibold">{i.invoiceNumber}</h3><p className="text-sm text-stone-500">{date(i.issueDate)}</p></div><span className="rounded-full bg-stone-100 px-3 py-1 text-xs dark:bg-stone-800">{words(i.status)}</span></div>
        <div className="my-3 grid grid-cols-3 gap-3 text-sm">{([['Total', i.totalAmount], ['Paid', i.amountPaid], ['Due', i.balanceDue]] as const).map(([label, v]) => <div key={label}><p className="text-xs text-stone-500">{label}</p><strong>{money(v)}</strong></div>)}</div>
        <button type="button" className={secondaryStyle} disabled={busy === i.id} onClick={() => void download(i)}>{busy === i.id ? 'Preparing PDF…' : 'Download invoice PDF'}</button>
      </article>)}</div>}
      {data.payments.length > 0 && <div className={cardStyle}><h3 className="mb-2 font-semibold">Payments received</h3><ul className="divide-y divide-stone-200 text-sm dark:divide-stone-800">{data.payments.map((p) => <li key={p.id} className="flex flex-wrap justify-between gap-2 py-2"><span>{p.receiptNumber} · {words(p.paymentMode)} · {date(p.paidAt)}{p.invoiceNumber ? ` · ${p.invoiceNumber}` : ''}</span><span className="font-medium">{money(p.amount)}{p.refundedAmount > 0 ? ` (refunded ${money(p.refundedAmount)})` : ''}</span></li>)}</ul></div>}
      {(page > 1 || data.hasMoreInvoices || data.hasMorePayments) && <div className="flex gap-2"><button type="button" className={secondaryStyle} disabled={page === 1} onClick={() => setPage(page - 1)}>Newer</button><button type="button" className={secondaryStyle} disabled={!data.hasMoreInvoices && !data.hasMorePayments} onClick={() => setPage(page + 1)}>Older</button></div>}
    </>}
  </section>;
}
