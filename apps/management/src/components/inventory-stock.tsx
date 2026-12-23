'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import { buttonStyle, cardStyle, inputStyle, instituteRequest, secondaryStyle } from '../lib/institute-api';
import { FormModal } from './form-modal';

type StockProduct = { id: string; name: string; sku: string; unit: string; onHand: number; costMinor: number | null };
type Movement = { id: string; createdAt: string; productId: string; productName: string; sku: string; unit: string; kind: string; type: string; quantity: number; reason: string; unitCostMinor: number | null; by: string | null };

export const MOVEMENT_LABELS: Record<string, string> = {
  OPENING: 'Opening stock', PURCHASE: 'Received', SALE: 'Sale', RETURN: 'Customer return', KIT: 'YTTC kit', DAMAGE: 'Damaged / lost',
  STUDIO_USE: 'Studio use', SUPPLIER_RETURN: 'Returned to supplier', COUNT: 'Stock count', ADJUSTMENT: 'Adjustment',
};
const ACTIONS = [
  ['RECEIVE', 'Receive new stock'], ['COUNT', 'Stock count (set the real number)'], ['DAMAGE', 'Damaged or lost'], ['STUDIO_USE', 'Used in the studio'], ['SUPPLIER_RETURN', 'Return to supplier'],
] as const;
const money = (minor: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(minor / 100);
const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Could not complete the action');

/** Receive, count or write off stock of one product. */
export function StockForm({ token, tenant, products, item, initialAction, onClose, onSaved }: {
  token: string; tenant: string; products: StockProduct[]; item?: StockProduct; initialAction: string; onClose: () => void; onSaved: (message: string) => void;
}) {
  const [draft, setDraft] = useState({ productId: item?.id ?? '', action: initialAction, quantity: '', cost: '', note: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const product = products.find((p) => p.id === draft.productId);
  const counting = draft.action === 'COUNT', receiving = draft.action === 'RECEIVE', n = Number(draft.quantity);
  const after = !product || draft.quantity === '' || !Number.isFinite(n) ? null : counting ? n : product.onHand + (receiving ? n : -n);

  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const r = await instituteRequest<{ message: string }>('/institute/inventory/adjust', token, tenant, 'POST', {
        productId: draft.productId, action: draft.action, quantity: n, note: draft.note, ...(receiving && draft.cost !== '' ? { unitCostMinor: Math.round(Number(draft.cost) * 100) } : {}),
      });
      onSaved(r.message);
    } catch (e) { setError(errorText(e)); setBusy(false); }
  }
  return <FormModal title="Update stock" subtitle={item ? `${item.name} · ${item.sku}` : undefined} error={error} onClose={onClose}>
    <form onSubmit={submit}>
      <div className="grid gap-3 sm:grid-cols-2">
        {!item && <label className="text-sm sm:col-span-2">Product<select className={`${inputStyle} mt-1`} required value={draft.productId} onChange={(e) => setDraft({ ...draft, productId: e.target.value })}><option value="">Select product</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.sku} · {p.onHand} {p.unit}</option>)}</select></label>}
        <label className="text-sm sm:col-span-2">What happened?<select className={`${inputStyle} mt-1`} value={draft.action} onChange={(e) => setDraft({ ...draft, action: e.target.value })}>{ACTIONS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label className="text-sm">{counting ? 'Counted quantity' : 'Quantity'}<input className={`${inputStyle} mt-1`} type="number" min={counting ? 0 : 1} max="100000" step="1" required value={draft.quantity} onChange={(e) => setDraft({ ...draft, quantity: e.target.value })} /></label>
        {receiving && <label className="text-sm">Cost per unit (₹, optional)<input className={`${inputStyle} mt-1`} type="number" min="0" max="1000000" step="0.01" value={draft.cost} onChange={(e) => setDraft({ ...draft, cost: e.target.value })} /></label>}
        <label className="text-sm sm:col-span-2">Note (optional)<input className={`${inputStyle} mt-1`} maxLength={200} placeholder={receiving ? 'Supplier bill number' : 'Why'} value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} /></label>
      </div>
      {product && <p className="mt-4 rounded-lg bg-stone-50 p-3 text-sm dark:bg-stone-800">On hand now: <strong>{product.onHand} {product.unit}</strong>{after !== null && <> → <strong className={after < 0 ? 'text-rose-700' : 'text-emerald-700'}>{after} {product.unit}</strong></>}{receiving && draft.cost !== '' && <span className="block text-xs text-stone-500">The product&apos;s cost price becomes the average of the old and new stock.</span>}</p>}
      <div className="mt-5 flex justify-end gap-2"><button type="button" className={secondaryStyle} onClick={onClose}>Cancel</button><button type="submit" disabled={busy} className={buttonStyle}>{busy ? 'Saving…' : 'Update stock'}</button></div>
    </form>
  </FormModal>;
}

export function StockLedger({ token, tenant, products, onRecord }: { token: string; tenant: string; products: StockProduct[]; onRecord: () => void }) {
  const [rows, setRows] = useState<Movement[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(1);
  const [type, setType] = useState('');
  const [productId, setProductId] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    instituteRequest<{ movements: Movement[]; hasMore: boolean }>(`/institute/inventory/movements?${new URLSearchParams({ page: String(page), type, productId })}`, token, tenant)
      .then((r) => { if (alive) { setRows(r.movements); setHasMore(r.hasMore); setError(''); } })
      .catch((e) => { if (alive) setError(errorText(e)); });
    return () => { alive = false; };
  }, [token, tenant, page, type, productId]);

  return <section className={cardStyle}>
    <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-lg font-bold">Stock ledger</h3><p className="text-sm text-stone-500">Every unit that came in or went out, and who recorded it. Entries cannot be edited.</p></div><button className={buttonStyle} onClick={onRecord}><Plus size={15} /> Update stock</button></div>
    <div className="mt-4 grid gap-2 sm:grid-cols-2">
      <select aria-label="Product" className={inputStyle} value={productId} onChange={(e) => { setProductId(e.target.value); setPage(1); }}><option value="">All products</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.sku}</option>)}</select>
      <select aria-label="Type" className={inputStyle} value={type} onChange={(e) => { setType(e.target.value); setPage(1); }}><option value="">All types</option>{Object.entries(MOVEMENT_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
    </div>
    {error && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    {!rows ? <p className="py-8 text-center text-stone-500">{error ? '' : 'Loading movements…'}</p> : !rows.length ? <p className="py-8 text-center text-stone-500">No stock movements here.</p>
      : <ul className="mt-4 divide-y divide-stone-200 text-sm dark:divide-stone-800">{rows.map((m) => <li key={m.id} className="flex items-center justify-between gap-3 py-3">
        <div className="min-w-0"><p><strong>{m.productName}</strong> <span className="font-mono text-xs text-stone-500">{m.sku}</span></p><p className="text-xs text-stone-500">{new Date(m.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })} · {m.reason}{m.unitCostMinor !== null ? ` · ${money(m.unitCostMinor)} each` : ''}{m.by ? ` · ${m.by}` : ''}</p></div>
        <div className="shrink-0 text-right"><strong className={m.kind === 'IN' ? 'text-emerald-700' : 'text-amber-700'}>{m.kind === 'IN' ? '+' : '−'}{m.quantity} {m.unit}</strong><span className="block text-xs text-stone-500">{MOVEMENT_LABELS[m.type] ?? m.type}</span></div>
      </li>)}</ul>}
    {(page > 1 || hasMore) && <div className="mt-4 flex justify-end gap-2"><button className={secondaryStyle} disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button><button className={secondaryStyle} disabled={!hasMore} onClick={() => setPage(page + 1)}>Next</button></div>}
  </section>;
}
