'use client';
import { Loader, Toast } from '@yogaos/ui';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, Check, Plus, Search, X } from 'lucide-react';
import { buttonStyle, cardStyle, inputStyle, instituteRequest, secondaryStyle } from '../lib/institute-api';
import { DownloadInvoice } from './download-invoice';
import { FormModal } from './form-modal';
import { RefundRequest, type Refund } from './shop-refund';

type Status = 'PENDING' | 'CONFIRMED' | 'HANDED_OVER' | 'CANCELLED';
export type ShopOrder = {
  id: string; number: string; createdAt: string; status: Status; source: 'COUNTER' | 'STUDENT'; totalMinor: number;
  paymentChoice: 'ONLINE' | 'OFFLINE' | null; onlineTestPaid: boolean; paymentMode: string | null; reference: string | null; cancelReason: string | null; late: boolean;
handedOverAt: string | null; refunds: Refund[];
  lines: { id: string; name: string; sku: string; imageUrl: string | null; quantity: number; totalMinor: number; returned: boolean }[];
  customer: { studentId: string | null; name: string; phone: string | null };
};
type Sellable = { id: string; name: string; priceMinor: number; available: number };
export type ShopOrdersData = { orders: ShopOrder[]; products: Sellable[] };

const MODES = [['CASH', 'Cash'], ['UPI', 'UPI'], ['CARD', 'Card'], ['BANK_TRANSFER', 'Bank transfer']] as const;
const money = (minor: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(minor / 100);
const when = (v: string) => new Date(v).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });
const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Could not complete the action');
const STATUS: Record<Status, [label: string, style: string]> = {
  PENDING: ['Waiting for payment', 'bg-amber-100 text-amber-900'],
  CONFIRMED: ['Paid · ready to collect', 'bg-sky-100 text-sky-900'],
  HANDED_OVER: ['Completed', 'bg-emerald-100 text-emerald-900'],
  CANCELLED: ['Cancelled', 'bg-stone-200 text-stone-700'],
};
/** Statuses staff can move an order to from where it is now. */
function nextStatuses(o: ShopOrder): [Status, string][] {
  if (o.status === 'PENDING') return [['CONFIRMED', 'Paid · ready to collect'], ['HANDED_OVER', 'Completed · items given'], ['CANCELLED', 'Cancelled']];
  if (o.status === 'CONFIRMED') return [['HANDED_OVER', 'Completed · items given'], ['CANCELLED', 'Returned · back to stock']];
  if (o.status === 'HANDED_OVER') return [...(o.source === 'STUDENT' ? [['CONFIRMED', 'Not given yet · ready to collect'] as [Status, string]] : []), ['CANCELLED', 'Returned · back to stock']];
  return [];
}
const asksRefund = (o: ShopOrder) => o.refunds.some((r) => r.status === 'PENDING');
const itemsText = (o: ShopOrder) => o.lines.filter((l) => !l.returned).map((l) => `${l.quantity} × ${l.name}`).join(', ');
const payment = (o: ShopOrder) => o.status === 'PENDING'
  ? (o.paymentChoice === 'ONLINE' ? (o.onlineTestPaid ? 'Paid online (test)' : 'Will pay online, not paid yet') : 'Will pay at the studio')
  : [MODES.find(([v]) => v === o.paymentMode)?.[1], o.reference].filter(Boolean).join(' · ') || 'Not paid';

/** Student orders and counter sales. `onChange` lets the page refresh stock numbers after a sale. */
export function ShopOrders({ token, tenant, onChange }: { token: string; tenant: string; onChange?: () => void }) {
  const [data, setData] = useState<ShopOrdersData | null>(null);
  const [filter, setFilter] = useState<'OPEN' | 'DONE'>('OPEN');
  const [confirming, setConfirming] = useState<ShopOrder | null>(null);
  const [selling, setSelling] = useState(false);
  const [students, setStudents] = useState<{ id: string; label: string }[]>([]);
  const [draft, setDraft] = useState({ paymentMode: 'UPI', reference: '', handOver: false, code: '' });
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<Record<string, string>>({});
  const [sale, setSale] = useState({ studentId: '', customerName: '', paymentMode: 'CASH', reference: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async (quiet = false) => {
    try { setData(await instituteRequest<ShopOrdersData>('/institute/shop/orders', token, tenant)); } catch (e) { if (!quiet) setError(errorText(e)); }
  }, [token, tenant]);
  useEffect(() => { void load(); }, [load]);
  // New student orders appear without reloading the page.
  useEffect(() => { const timer = setInterval(() => { if (document.visibilityState === 'visible') void load(true); }, 30_000); return () => clearInterval(timer); }, [load]);
  useEffect(() => { if (selling && !students.length) instituteRequest<{ id: string; label: string }[]>('/institute/orders/options/studentId', token, tenant).then(setStudents).catch(() => {}); }, [selling, students.length, token, tenant]);

  async function run(path: string, body?: unknown): Promise<boolean> {
    setBusy(true); setError(''); setNotice('');
    let done = false;
    try {
      const r = await instituteRequest<{ message: string }>(`/institute/shop/${path}`, token, tenant, 'POST', body ?? {});
      setNotice(r.message); setConfirming(null); setSelling(false); done = true; await load(); onChange?.();
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
    return done;
  }
  const cancel = (o: ShopOrder) => {
    const sold = o.status !== 'PENDING';
    if (window.confirm(sold ? `Cancel ${o.number} and put ${itemsText(o)} back in stock? Give ${money(o.totalMinor)} back to ${o.customer.name} yourself.` : `Cancel ${o.number} of ${o.customer.name}?`)) void run(`orders/${o.id}/cancel`, { reason: sold ? 'Returned to studio' : 'Cancelled by studio' });
  };
  const pay = (o: ShopOrder, handOver: boolean) => { setConfirming(o); setDraft({ paymentMode: o.paymentChoice === 'ONLINE' ? 'UPI' : 'CASH', reference: '', handOver, code: '' }); setError(''); setNotice(''); };
  /** Every status change goes through the step that also keeps payment and stock right. */
  const changeStatus = (o: ShopOrder, next: Status) => {
    if (next === 'CANCELLED') cancel(o);
    else if (o.status === 'PENDING' || next === 'HANDED_OVER') pay(o, next === 'HANDED_OVER');
    else void run(`orders/${o.id}/reopen`);
  };
  const returnLine = (o: ShopOrder, l: ShopOrder['lines'][number]) => {
    if (window.confirm(`Return ${l.quantity} × ${l.name} to stock? Give ${money(l.totalMinor)} back to ${o.customer.name} yourself.`)) void run(`orders/${o.id}/cancel`, { lineId: l.id, reason: 'Returned to studio' });
  };
  const openSale = () => { setCart({}); setSale({ studentId: '', customerName: '', paymentMode: 'CASH', reference: '' }); setSelling(true); setError(''); };
  const submitSale = (e: FormEvent) => { e.preventDefault(); void run('counter-sales', { ...sale, items: Object.entries(cart).map(([productId, q]) => ({ productId, quantity: Number(q) })) }); };

  const open = data?.orders.filter((o) => o.status === 'PENDING' || o.status === 'CONFIRMED' || asksRefund(o)) ?? [];
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const rows = (filter === 'OPEN' ? open : data?.orders.filter((o) => !open.includes(o)) ?? []).filter((o) => { const text = `${o.number} ${o.customer.name} ${o.customer.phone ?? ''} ${o.lines.map((l) => `${l.name} ${l.sku}`).join(' ')}`.toLowerCase(); return words.every((w) => text.includes(w)); });
  const refunds = open.filter(asksRefund).length;
  const late = open.filter((o) => o.late).length;
  const chosen = data?.products.filter((p) => cart[p.id] !== undefined) ?? [];
  const saleTotal = chosen.reduce((sum, p) => sum + p.priceMinor * (Number(cart[p.id]) || 0), 0);
  const modeSelect = (value: string, change: (v: string) => void) => <label className="text-sm">How did they pay?<select className={`${inputStyle} mt-1`} value={value} onChange={(e) => change(e.target.value)}>{MODES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>;

  return <section className={cardStyle}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h3 className="text-lg font-bold">Orders &amp; sales</h3><p className="text-sm text-stone-500">When a student collects an order, ask for the 6-digit code from their dashboard and complete the order. Stock goes down once you confirm the payment.</p></div>
      <button className={buttonStyle} onClick={openSale}><Plus size={15} /> Counter sale</button>
    </div>
    {late > 0 && <p className="mt-4 flex items-center gap-2 rounded-lg bg-amber-50 p-3 text-sm font-medium text-amber-900"><AlertTriangle size={16} className="shrink-0" aria-hidden /> {late} {late === 1 ? 'order has' : 'orders have'} waited more than 48 hours. Its stock is on hold: confirm the payment or cancel.</p>}
    {refunds > 0 && <p className="mt-4 flex items-center gap-2 rounded-lg bg-amber-50 p-3 text-sm font-medium text-amber-900"><AlertTriangle size={16} className="shrink-0" aria-hidden /> {refunds} {refunds === 1 ? 'student is' : 'students are'} waiting for an answer about a refund.</p>}
    {error && !confirming && !selling && <Toast variant="error">{error}</Toast>}
    {notice && <Toast variant="success" onClose={() => setNotice('')}>{notice}</Toast>}
    <div className="mt-4 flex flex-wrap gap-2"><button className={filter === 'OPEN' ? buttonStyle : secondaryStyle} aria-pressed={filter === 'OPEN'} onClick={() => setFilter('OPEN')}>To do ({open.length})</button><button className={filter === 'DONE' ? buttonStyle : secondaryStyle} aria-pressed={filter === 'DONE'} onClick={() => setFilter('DONE')}>Finished</button><div className="relative min-w-0 flex-1 basis-56"><Search size={16} className="absolute left-3 top-3 text-stone-400" aria-hidden /><input aria-label="Search orders" className={`${inputStyle} pl-9`} placeholder="Order number, customer or product" value={search} onChange={(e) => setSearch(e.target.value)} /></div></div>
    {!data ? !error && <Loader /> : !rows.length ? <p className="py-8 text-center text-stone-500">{words.length ? 'No matching orders.' : filter === 'OPEN' ? 'No orders waiting.' : 'No finished orders yet.'}</p>
      : <ul className="mt-4 space-y-3">{rows.map((o) => <li key={o.id} className="flex flex-col gap-3 rounded-xl border border-stone-200 p-4 sm:flex-row sm:items-center dark:border-stone-700">
        <div className="min-w-0 flex-1 text-sm">
          <p className="flex flex-wrap items-center gap-2"><strong>{o.number}</strong><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS[o.status][1]}`}>{STATUS[o.status][0]}</span>{o.late && <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-800">Over 48 hours</span>}</p>
          <ul className="mt-2 space-y-1.5">{o.lines.map((l) => <li key={l.id} className={`flex items-center gap-2 ${l.returned ? 'text-stone-400' : ''}`}>{l.imageUrl && <img src={l.imageUrl} alt="" className="h-9 w-9 shrink-0 rounded-lg object-cover" />}<span className="min-w-0"><span className={l.returned ? 'line-through' : 'font-medium'}>{l.quantity} × {l.name}</span> · {money(l.totalMinor)}<span className="block font-mono text-xs text-stone-500">{l.sku}</span></span>{l.returned ? <span className="text-xs">Returned</span> : o.lines.filter((x) => !x.returned).length > 1 && (o.status === 'CONFIRMED' || o.status === 'HANDED_OVER') && !asksRefund(o) && <button type="button" disabled={busy} className="ml-1 text-xs font-semibold text-rose-700 underline" onClick={() => returnLine(o, l)}>Return this</button>}</li>)}</ul>
          <p className="mt-2">{o.customer.name}{o.customer.phone ? ` · ${o.customer.phone}` : ''} · <strong>{money(o.totalMinor)}</strong></p>
          <p className="mt-0.5 text-xs text-stone-500">{o.source === 'COUNTER' ? 'Counter sale' : 'Student order'} · {when(o.createdAt)} · {o.status === 'CANCELLED' ? o.cancelReason : payment(o)}{o.status === 'HANDED_OVER' && o.source === 'STUDENT' && o.handedOverAt ? ` · Given on ${when(o.handedOverAt)}` : ''}</p>
          {o.refunds.map((r) => <RefundRequest key={r.id} refund={r} items={o.lines.filter((l) => r.lineIds.includes(l.id)).map((l) => `${l.quantity} × ${l.name}`).join(', ')} customer={o.customer.name} token={token} tenant={tenant} busy={busy} error={error} run={run} />)}
        </div>
        <div className="flex flex-wrap gap-2">
          {o.paymentMode && <DownloadInvoice path={`/institute/shop/orders/${o.id}/invoice`} number={o.number} />}
          {!asksRefund(o) && <>
          {(o.status === 'PENDING' || o.status === 'CONFIRMED') && <button disabled={busy} className={buttonStyle} onClick={() => changeStatus(o, 'HANDED_OVER')}><Check size={15} aria-hidden /> Complete order</button>}
          {o.status !== 'CANCELLED' && <select aria-label={`Change status of ${o.number}`} disabled={busy} className={`${inputStyle} !w-auto`} value="" onChange={(e) => changeStatus(o, e.target.value as Status)}><option value="">Change status…</option>{nextStatuses(o).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>}
          </>}
        </div>
      </li>)}</ul>}

    {confirming && <FormModal eyebrow={confirming.number} title={draft.handOver ? 'Complete order' : 'Confirm payment'} subtitle={`${confirming.customer.name} · ${itemsText(confirming)} · ${money(confirming.totalMinor)}`} error={error} onClose={() => setConfirming(null)}>
      <form onSubmit={(e) => { e.preventDefault(); void run(`orders/${confirming.id}/${confirming.status === 'PENDING' ? 'confirm' : 'hand-over'}`, draft); }}>
        {confirming.status === 'PENDING' && confirming.paymentChoice === 'ONLINE' && <p className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Online payment is in test mode, so no real money was collected. Confirm only after you received {money(confirming.totalMinor)}.</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          {confirming.status === 'PENDING' && <>
            {modeSelect(draft.paymentMode, (paymentMode) => setDraft({ ...draft, paymentMode }))}
            <label className="text-sm">Payment reference (optional)<input className={`${inputStyle} mt-1`} maxLength={64} value={draft.reference} onChange={(e) => setDraft({ ...draft, reference: e.target.value })} /></label>
            <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={draft.handOver} onChange={(e) => setDraft({ ...draft, handOver: e.target.checked })} /> The student is collecting the items now</label>
          </>}
          {draft.handOver && <label className="text-sm sm:col-span-2">6-digit code from the student<input className={`${inputStyle} mt-1 !text-center font-mono !text-2xl tracking-[0.4em]`} required inputMode="numeric" autoComplete="off" pattern="[0-9]{6}" maxLength={6} placeholder="••••••" title="6 digits" value={draft.code} onChange={(e) => setDraft({ ...draft, code: e.target.value.replace(/\D/g, '').slice(0, 6) })} /><span className="mt-1 block text-xs text-stone-500">Give the items first, then ask for the code. The student finds it under Shop → My orders.</span></label>}
          {confirming.status === 'PENDING' && <p className="text-xs text-stone-500 sm:col-span-2">These items leave your stock when you save. {draft.handOver ? 'The student sees the order as received.' : 'The student sees that the order is ready to collect.'}</p>}
        </div>
        <div className="mt-5 flex justify-end gap-2"><button type="button" className={secondaryStyle} onClick={() => setConfirming(null)}>Back</button><button type="submit" disabled={busy} className={buttonStyle}>{busy ? 'Saving…' : confirming.status === 'CONFIRMED' ? 'Complete order' : draft.handOver ? `Received ${money(confirming.totalMinor)} · Complete` : `Confirm ${money(confirming.totalMinor)}`}</button></div>
      </form>
    </FormModal>}

    {selling && <FormModal title="Counter sale" subtitle="The customer pays and takes the items now." error={error} onClose={() => setSelling(false)}>
      <form onSubmit={submitSale}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm sm:col-span-2">Add products<select className={`${inputStyle} mt-1`} value="" onChange={(e) => { if (e.target.value) setCart({ ...cart, [e.target.value]: '1' }); }}><option value="">Select a product to add</option>{data?.products.filter((p) => cart[p.id] === undefined).map((p) => <option key={p.id} value={p.id} disabled={!p.available}>{p.name} · {money(p.priceMinor)} · {p.available ? `${p.available} left` : 'out of stock'}</option>)}</select></label>
          {chosen.length > 0 && <ul className="divide-y divide-stone-200 rounded-xl border border-stone-200 sm:col-span-2 dark:divide-stone-800 dark:border-stone-700">{chosen.map((p) => <li key={p.id} className="flex items-center gap-3 px-3 py-2 text-sm"><span className="min-w-0 flex-1">{p.name}<span className="block text-xs text-stone-500">{money(p.priceMinor)} · {p.available} left</span></span><input aria-label={`Quantity of ${p.name}`} className={`${inputStyle} !w-20`} type="number" min="1" max={p.available} step="1" required value={cart[p.id]} onChange={(e) => setCart({ ...cart, [p.id]: e.target.value })} /><button type="button" aria-label={`Remove ${p.name}`} className="rounded-lg p-2 text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800" onClick={() => { const { [p.id]: _gone, ...rest } = cart; setCart(rest); }}><X size={16} /></button></li>)}</ul>}
          {modeSelect(sale.paymentMode, (paymentMode) => setSale({ ...sale, paymentMode }))}
          <label className="text-sm">Student (optional)<select className={`${inputStyle} mt-1`} value={sale.studentId} onChange={(e) => setSale({ ...sale, studentId: e.target.value })}><option value="">Not a student</option>{students.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
          {!sale.studentId && <label className="text-sm">Customer name (optional)<input className={`${inputStyle} mt-1`} maxLength={120} value={sale.customerName} onChange={(e) => setSale({ ...sale, customerName: e.target.value })} /></label>}
          <label className="text-sm">Payment reference (optional)<input className={`${inputStyle} mt-1`} maxLength={64} value={sale.reference} onChange={(e) => setSale({ ...sale, reference: e.target.value })} /></label>
        </div>
        <div className="mt-5 flex items-center justify-between gap-2"><strong className="text-lg">{chosen.length ? money(saleTotal) : ''}</strong><span className="flex gap-2"><button type="button" className={secondaryStyle} onClick={() => setSelling(false)}>Back</button><button type="submit" disabled={busy || !chosen.length} className={buttonStyle}>{busy ? 'Saving…' : 'Save sale'}</button></span></div>
      </form>
    </FormModal>}
  </section>;
}
