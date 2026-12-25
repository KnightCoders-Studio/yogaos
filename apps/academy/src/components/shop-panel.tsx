'use client';
import { downloadInvoicePdf } from '@yogaos/api-client';
import { Loader, Toast } from '@yogaos/ui';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Download, Minus, Plus, Search, ShoppingBag, ShoppingCart, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { buttonStyle, cardStyle, inputStyle, instituteRequest, secondaryStyle } from '../lib/institute-api';
import { RefundForm, RefundNote, refundText, type Refund } from './shop-refund';

type Product = { id: string; name: string; description: string | null; imageUrl: string | null; priceMinor: number; category: string; available: number };
type Order = {
  id: string; number: string; createdAt: string; totalMinor: number; status: 'PENDING' | 'CONFIRMED' | 'HANDED_OVER' | 'CANCELLED';
  paymentChoice: 'ONLINE' | 'OFFLINE' | null; onlineTestPaid: boolean; cancelReason: string | null; paidAt: string | null; handedOverAt: string | null;
  pickupCode: string | null; refunds: Refund[]; canAskRefund: boolean;
  lines: { id: string; productName: string; imageUrl: string | null; quantity: number; totalMinor: number; returned: boolean }[];
};
type ShopData = { studentId: string; products: Product[]; orders: Order[] };
type Choice = 'ONLINE' | 'OFFLINE';
type Cart = Record<string, number>;
type Sort = 'NEW' | 'LOW' | 'HIGH' | 'NAME';
const MAX_UNITS = 20;
const inr = (minor: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: minor % 100 ? 2 : 0 }).format(minor / 100);
const day = (v: string) => new Date(v).toLocaleDateString('en-IN', { dateStyle: 'medium' });
const moment = (v: string) => new Date(v).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });
const itemsText = (o: Order) => o.lines.filter((l) => !l.returned).map((l) => `${l.quantity} × ${l.productName}`).join(', ');
const maxOf = (p: Product) => Math.min(p.available, MAX_UNITS);
const HEAD = 'text-sm font-semibold uppercase tracking-wide text-stone-900 dark:text-stone-100';
/** Received orders and answered refunds are announced for a week, or until the student closes the message on this device. */
const SEEN_KEY = 'yogaos_shop_received_seen';
const ANNOUNCE_DAYS = 7;
function seenOrders(): string[] {
  try { const raw = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]'); return Array.isArray(raw) ? raw.filter((x) => typeof x === 'string') : []; } catch { return []; }
}
/** The cart stays on this device, separately for every student who signs in here. */
const cartKey = (studentId: string) => `yogaos_shop_cart_${studentId}`;
function savedCart(studentId: string): Cart {
  try {
    const raw = JSON.parse(localStorage.getItem(cartKey(studentId)) ?? '{}');
    return Object.fromEntries(Object.entries(raw).filter(([, q]) => Number.isSafeInteger(q) && (q as number) > 0)) as Cart;
  } catch { return {}; }
}

function orderState(o: Order): [text: string, style: string] {
  if (o.refunds.some((r) => r.status === 'PENDING')) return ['Refund requested', 'bg-amber-100 text-amber-900'];
  if (o.status === 'CANCELLED' && o.refunds.some((r) => r.status === 'APPROVED')) return ['Refunded', 'bg-emerald-100 text-emerald-900'];
  if (o.status === 'CONFIRMED') return ['Ready to collect at the studio', 'bg-sky-100 text-sky-900'];
  if (o.status === 'HANDED_OVER') return ['Received', 'bg-emerald-100 text-emerald-900'];
  if (o.status === 'CANCELLED') return ['Cancelled', 'bg-stone-200 text-stone-700'];
  return [o.paymentChoice === 'OFFLINE' ? 'Pay at the studio' : o.onlineTestPaid ? 'Waiting for the studio to confirm' : 'Payment pending', 'bg-amber-100 text-amber-900'];
}

/** The student reads this code out at the studio; it proves that the items were received. */
function PickupCode({ code }: { code: string }) {
  return <div className="mt-3 max-w-sm rounded-xl border border-dashed border-emerald-400 bg-emerald-50 p-3 dark:border-emerald-700 dark:bg-emerald-950/40">
    <p className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">Your collection code (OTP)</p>
    <p className="font-mono text-2xl font-bold tracking-[0.3em] text-emerald-800 dark:text-emerald-200" aria-label={code.split('').join(' ')}>{code}</p>
    <p className="text-xs text-emerald-900/80 dark:text-emerald-200/80">Tell it to the studio only when the items are in your hands.</p>
  </div>;
}

/** Where an order is: ordered, paid, received. */
function OrderSteps({ order }: { order: Order }) {
  const done = order.status === 'HANDED_OVER' ? 3 : order.status === 'CONFIRMED' ? 2 : 1;
  return <ol className="mt-3 flex max-w-sm" aria-label="Order progress">{['Ordered', 'Paid', 'Received'].map((step, i) => <li key={step} className="flex-1 text-xs">
    <span className="flex items-center"><span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full ${i < done ? 'bg-emerald-600 text-white' : 'border border-stone-300 text-stone-400 dark:border-stone-600'}`}>{i < done ? <Check size={13} aria-hidden /> : i + 1}</span>{i < 2 && <span className={`h-0.5 flex-1 ${i + 1 < done ? 'bg-emerald-600' : 'bg-stone-200 dark:bg-stone-700'}`} />}</span>
    <span className={`mt-1 block ${i < done ? 'font-semibold text-emerald-700 dark:text-emerald-300' : 'text-stone-500'}`}>{step}<span className="sr-only">{i < done ? ' (done)' : ' (not yet)'}</span></span>
  </li>)}</ol>;
}

function Stepper({ name, value, max, onChange }: { name: string; value: number; max: number; onChange: (n: number) => void }) {
  const style = 'grid h-9 w-9 place-items-center rounded-lg border border-stone-300 hover:bg-stone-100 disabled:opacity-40 dark:border-stone-700 dark:hover:bg-stone-800';
  return <div className="flex items-center justify-between gap-2" role="group" aria-label={`Quantity of ${name}`}>
    <button type="button" aria-label={value === 1 ? `Remove ${name}` : 'One less'} onClick={() => onChange(value - 1)} className={style}>{value === 1 ? <Trash2 size={14} /> : <Minus size={14} />}</button>
    <strong aria-live="polite" className="min-w-6 text-center tabular-nums">{value}</strong>
    <button type="button" aria-label="One more" disabled={value >= max} onClick={() => onChange(value + 1)} className={style}><Plus size={14} /></button>
  </div>;
}

/** Studio shop for signed-in students and YTTC trainees: browse, fill a cart, pay online or at the studio, collect there. */
export function ShopPanel({ token }: { token: string }) {
  const [data, setData] = useState<ShopData | null>(null);
  const [cart, setCart] = useState<Cart>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  /** Highest price to show, in rupees; null shows every price. */
  const [maxPrice, setMaxPrice] = useState<number | null>(null);
  const [view, setView] = useState<'SHOP' | 'ORDERS'>('SHOP');
  const [inStock, setInStock] = useState(false);
  const [sort, setSort] = useState<Sort>('NEW');
  const [choice, setChoice] = useState<Choice>('OFFLINE');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [refunding, setRefunding] = useState<Order | null>(null);
  const [seen, setSeen] = useState<string[]>([]);
  const started = useRef(false);

  const store = useCallback((studentId: string, next: Cart) => {
    setCart(next);
    try { localStorage.setItem(cartKey(studentId), JSON.stringify(next)); } catch { /* private mode: the cart lasts until the page closes */ }
  }, []);
  const load = useCallback(async (quiet = false) => {
    try {
      const d = await instituteRequest<ShopData>('/public/shop/student', token);
      setData(d);
      const next = savedCart(d.studentId);
      if (!started.current) {
        started.current = true;
        // "Add to cart" on the public website opens the shop with ?add=<product>.
        const url = new URL(window.location.href), add = url.searchParams.get('add');
        if (add) {
          url.searchParams.delete('add'); window.history.replaceState(window.history.state, '', url);
          const product = d.products.find((p) => p.id === add);
          if (product?.available) { next[add] = Math.min((next[add] ?? 0) + 1, maxOf(product)); setNotice(`${product.name} is in your cart.`); }
          else setError('This product is not available right now.');
        }
      }
      // Drop what is no longer sold and lower quantities to what is left.
      store(d.studentId, Object.fromEntries(Object.entries(next).flatMap(([id, q]) => { const p = d.products.find((x) => x.id === id); return p?.available ? [[id, Math.min(q, maxOf(p))]] : []; })));
    } catch (e) { if (!quiet) setError(e instanceof Error && !(e instanceof TypeError) ? e.message : 'Could not reach the studio. Check your internet and try again.'); }
  }, [token, store]);
  useEffect(() => { setSeen(seenOrders()); void load(); }, [load]);
  // While the studio still has something to do, look for its answer now and then and when the student comes back.
  const waiting = data?.orders.some((o) => o.status === 'PENDING' || o.status === 'CONFIRMED' || o.refunds.some((r) => r.status === 'PENDING')) ?? false;
  useEffect(() => {
    if (!waiting) return;
    const refresh = () => { if (document.visibilityState === 'visible') void load(true); };
    const timer = setInterval(refresh, 20_000);
    document.addEventListener('visibilitychange', refresh);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [waiting, load]);
  useEffect(() => {
    if (!cartOpen) return;
    const overflow = document.body.style.overflow; document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setCartOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = overflow; window.removeEventListener('keydown', onKey); };
  }, [cartOpen]);

  async function run(path: string, body?: unknown): Promise<boolean> {
    setBusy(true); setError(''); setNotice('');
    let done = false;
    try { setNotice((await instituteRequest<{ message: string }>(`/public/shop/student/${path}`, token, null, 'POST', body ?? {})).message); done = true; }
    catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong'); }
    if (done && path === 'orders' && data) { store(data.studentId, {}); setCartOpen(false); setView('ORDERS'); }
    await load();
    setBusy(false);
    return done;
  }

  const received = (data?.orders ?? []).filter((o) => o.status === 'HANDED_OVER' && o.handedOverAt && Date.now() - new Date(o.handedOverAt).getTime() < ANNOUNCE_DAYS * 86_400_000 && !seen.includes(o.id) && !o.refunds.length);
  const answered = (data?.orders ?? []).flatMap((o) => o.refunds.filter((r) => r.decidedAt && Date.now() - new Date(r.decidedAt).getTime() < ANNOUNCE_DAYS * 86_400_000 && !seen.includes(r.id)).map((r) => ({ number: o.number, refund: r })));
  const ready = (data?.orders ?? []).filter((o) => o.status === 'CONFIRMED' && !o.refunds.some((r) => r.status === 'PENDING'));
  const dismiss = (id: string) => {
    const next = [...seen, id].slice(-50);
    setSeen(next);
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(next)); } catch { /* private mode: hidden until the page closes */ }
  };

  const closeRefund = useCallback(() => setRefunding(null), []);
  const products = data?.products ?? [];
  const change = (p: Product, n: number) => {
    if (!data) return;
    const { [p.id]: _old, ...rest } = cart;
    setNotice(''); setError('');
    store(data.studentId, n > 0 ? { ...cart, [p.id]: Math.min(n, maxOf(p)) } : rest);
  };
  const lines = Object.entries(cart).flatMap(([id, quantity]) => { const product = products.find((p) => p.id === id); return product ? [{ product, quantity }] : []; });
  const units = lines.reduce((n, l) => n + l.quantity, 0), total = lines.reduce((n, l) => n + l.product.priceMinor * l.quantity, 0);
  const checkout = async () => {
    if (await run('orders', { items: lines.map((l) => ({ productId: l.product.id, quantity: l.quantity })), paymentChoice: choice, expectedTotalMinor: total })) window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const categories = [...new Set(products.map((p) => p.category))].sort((a, b) => a.localeCompare(b));
  const activeCategory = categories.includes(category) ? category : '';
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const topPrice = Math.ceil(Math.max(0, ...products.map((p) => p.priceMinor)) / 100), limit = maxPrice === null ? topPrice : Math.min(maxPrice, topPrice);
  const shown = products.filter((p) => (!activeCategory || p.category === activeCategory) && p.priceMinor <= limit * 100 && (!inStock || p.available > 0)
    && words.every((w) => `${p.name} ${p.category} ${p.description ?? ''}`.toLowerCase().includes(w)));
  if (sort !== 'NEW') shown.sort((a, b) => sort === 'NAME' ? a.name.localeCompare(b.name) : sort === 'LOW' ? a.priceMinor - b.priceMinor : b.priceMinor - a.priceMinor);
  const extraFilters = (limit < topPrice ? 1 : 0) + (inStock ? 1 : 0) + (activeCategory ? 1 : 0);
  const clear = () => { setSearch(''); setCategory(''); setMaxPrice(null); setInStock(false); };

  return <div className={`space-y-6 ${units ? 'pb-20' : ''}`}>
    {refunding && <RefundForm number={refunding.number} lines={refunding.lines.filter((l) => !l.returned)} received={refunding.status === 'HANDED_OVER'} busy={busy} error={error} onClose={closeRefund} onSend={(body) => void run(`orders/${refunding.id}/refund`, body).then((done) => { if (done) setRefunding(null); })} />}
    {error && !cartOpen && !refunding && <Toast variant="error">{error}</Toast>}
    {notice && <Toast variant="success" onClose={() => setNotice('')}>{notice}</Toast>}
    <div aria-live="polite" className="space-y-3 empty:hidden">
      {received.map((o) => <div key={o.id} className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-emerald-600 text-white"><Check size={16} aria-hidden /></span>
        <p className="min-w-0 flex-1"><strong className="block">Order complete: you have received your items</strong>{itemsText(o)} · {o.number} · {moment(o.handedOverAt!)}<span className="mt-1 block text-xs">Did not get them? Tell the studio.</span></p>
        <button type="button" aria-label={`Close message about ${o.number}`} className="rounded-lg p-1.5 hover:bg-emerald-100 dark:hover:bg-emerald-900" onClick={() => dismiss(o.id)}><X size={16} aria-hidden /></button>
      </div>)}
      {answered.map(({ number, refund }) => { const { title, detail, style } = refundText(refund); return <div key={refund.id} className={`flex items-start gap-3 rounded-xl border p-4 text-sm ${style}`}><p className="min-w-0 flex-1"><strong className="block">{title}</strong>{number} · {detail}</p><button type="button" aria-label={`Close refund message about ${number}`} className="rounded-lg p-1.5 hover:bg-black/5" onClick={() => dismiss(refund.id)}><X size={16} aria-hidden /></button></div>; })}
      {ready.map((o) => <p key={o.id} className="rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-100"><strong className="block">Ready to collect at the studio</strong>{itemsText(o)} · {o.number}{o.pickupCode && <> · Code <strong className="font-mono tracking-widest">{o.pickupCode}</strong></>}</p>)}
    </div>

    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-emerald-100 pb-4 dark:border-stone-800">
      <div className="flex gap-1" role="group" aria-label="Shop pages">{([['SHOP', 'Shop'], ['ORDERS', `My orders${data?.orders.length ? ` (${data.orders.length})` : ''}`]] as const).map(([key, label]) => <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)} className={`rounded-full px-5 py-2 text-sm font-semibold transition ${view === key ? 'bg-emerald-600 text-white' : 'text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-stone-800'}`}>{label}</button>)}</div>
      <button type="button" aria-label={`Open cart, ${units} ${units === 1 ? 'item' : 'items'}`} className="relative grid h-11 w-11 place-items-center rounded-full text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-stone-800" onClick={() => setCartOpen(true)}><ShoppingBag size={24} aria-hidden />{units > 0 && <span className="absolute right-0 top-0 grid h-5 min-w-5 place-items-center rounded-full bg-emerald-600 px-1 text-[11px] font-bold text-white">{units}</span>}</button>
    </div>

    {view === 'ORDERS' && data && <section className={cardStyle} aria-label="My orders">
      {!data.orders.length && <p className="text-sm text-stone-600 dark:text-stone-300">You have not ordered anything yet.</p>}
      <ul className="divide-y divide-stone-200 dark:divide-stone-800">{data.orders.map((o) => { const [label, style] = orderState(o); return <li key={o.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
        <div className="min-w-0 flex-1 basis-52"><p className="font-medium">{o.lines.map((l) => <span key={l.id} className={`block ${l.returned ? 'text-stone-400 line-through' : ''}`}>{l.quantity} × {l.productName}</span>)}</p><p className="mt-0.5 text-xs text-stone-500"><strong className="text-stone-700 dark:text-stone-300">{inr(o.totalMinor)}</strong> · {o.number} · {day(o.createdAt)}{o.status === 'CANCELLED' && o.cancelReason ? ` · ${o.cancelReason}` : ''}</p>{o.status === 'HANDED_OVER' && o.handedOverAt && <p className="mt-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">Received on {moment(o.handedOverAt)}</p>}{o.status !== 'CANCELLED' && <OrderSteps order={o} />}{o.pickupCode && !o.refunds.some((r) => r.status === 'PENDING') && <PickupCode code={o.pickupCode} />}{o.refunds.map((r) => <RefundNote key={r.id} refund={r} />)}</div>
        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${style}`}>{label}</span>
        {o.paidAt && o.status !== 'PENDING' && token && <button type="button" disabled={busy} aria-label={`Download invoice ${o.number}`} className={secondaryStyle} onClick={() => { setError(''); downloadInvoicePdf(`/public/student-portal/bills/shop/${o.id}/pdf`, token, o.number).catch((e) => setError(e instanceof Error ? e.message : 'The invoice could not be downloaded. Try again.')); }}><Download size={15} aria-hidden /> Invoice</button>}
        {o.canAskRefund && <button type="button" disabled={busy} className={secondaryStyle} onClick={() => { setError(''); setNotice(''); setRefunding(o); }}>Request refund</button>}
        {o.status === 'PENDING' && !o.onlineTestPaid && <span className="flex gap-2">
          {o.paymentChoice === 'ONLINE' && <button type="button" disabled={busy} className={buttonStyle} onClick={() => void run(`orders/${o.id}/pay-test`)}>Pay {inr(o.totalMinor)} (test)</button>}
          <button type="button" disabled={busy} className={secondaryStyle} onClick={() => void run(`orders/${o.id}/cancel`)}>Cancel</button>
        </span>}
      </li>; })}</ul>
    </section>}

    {view === 'SHOP' && (!data ? error ? <button type="button" className={buttonStyle} onClick={() => { setError(''); void load(); }}>Try again</button> : <Loader label="Loading products…" /> : !products.length ? <p className={`${cardStyle} text-sm text-stone-600 dark:text-stone-300`}>No products yet. Check back soon or ask the studio.</p>
      : <section aria-label="Shop" className="grid items-start gap-6 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-8">
        <aside className="space-y-4 lg:sticky lg:top-36 lg:space-y-8" aria-label="Filters">
          <div className="flex items-end gap-2">
            <label className="min-w-0 flex-1"><span className={`${HEAD} hidden lg:block`}>Search</span><span className="relative block lg:mt-3"><Search size={16} className="absolute left-3 top-3.5 text-stone-400" aria-hidden /><input type="search" aria-label="Search products" placeholder="Enter keyword" className={`${inputStyle} !min-h-[46px] !rounded-md pl-9`} value={search} onChange={(e) => setSearch(e.target.value)} /></span></label>
            <button type="button" aria-expanded={filtersOpen} aria-controls="shop-filters" className={`${secondaryStyle} !min-h-[46px] !rounded-md lg:hidden`} onClick={() => setFiltersOpen(!filtersOpen)}><SlidersHorizontal size={15} aria-hidden /> Filters{extraFilters ? ` (${extraFilters})` : ''}</button>
          </div>
          <div id="shop-filters" className={`${filtersOpen ? 'block' : 'hidden'} space-y-6 rounded-md border border-stone-200 p-4 lg:block lg:space-y-8 lg:border-0 lg:p-0 dark:border-stone-800`}>
            <div role="group" aria-label="Categories"><p className={HEAD}>Categories</p>
              <ul className="mt-2">{['', ...categories].map((c) => <li key={c}><button type="button" aria-pressed={activeCategory === c} onClick={() => setCategory(c)} className={`flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left text-sm ${activeCategory === c ? 'bg-emerald-50 font-semibold text-emerald-800 dark:bg-stone-800 dark:text-emerald-300' : 'text-stone-600 hover:bg-stone-50 dark:text-stone-300 dark:hover:bg-stone-800'}`}><span>{c || 'All products'}</span><span className="text-xs tabular-nums">{c ? products.filter((p) => p.category === c).length : products.length}</span></button></li>)}</ul></div>
            {topPrice > 0 && <label className="block"><span className={HEAD}>Filter by price</span><input type="range" min={0} max={topPrice} step={1} value={limit} aria-valuetext={`Up to ${inr(limit * 100)}`} onChange={(e) => setMaxPrice(Number(e.target.value) >= topPrice ? null : Number(e.target.value))} className="mt-4 w-full cursor-pointer accent-emerald-600" /><span className="mt-1 flex justify-between text-sm text-stone-600 dark:text-stone-300"><span>{inr(0)}</span><strong>Up to {inr(limit * 100)}</strong></span></label>}
            <label className="flex cursor-pointer items-center gap-2 text-sm text-stone-700 dark:text-stone-300"><input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={inStock} onChange={(e) => setInStock(e.target.checked)} /> In stock only</label>
            {(extraFilters > 0 || words.length > 0) && <button type="button" className="rounded-md bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700" onClick={clear}>Clear filters</button>}
          </div>
        </aside>

        <div>
          <div className="mb-4 flex items-center justify-between gap-3 text-sm text-stone-600 dark:text-stone-400"><p role="status">{shown.length} {shown.length === 1 ? 'product' : 'products'}</p><select aria-label="Sort by" className={`${inputStyle} !w-auto !rounded-md`} value={sort} onChange={(e) => setSort(e.target.value as Sort)}><option value="NEW">Newest</option><option value="LOW">Price: low to high</option><option value="HIGH">Price: high to low</option><option value="NAME">Name A–Z</option></select></div>
          {!shown.length ? <p className="rounded-md bg-stone-50 p-10 text-center text-sm text-stone-600 dark:bg-stone-900 dark:text-stone-300">No products match your filters.</p>
            : <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4">{shown.map((p) => <article key={p.id} className="flex flex-col overflow-hidden rounded-md bg-white shadow-sm ring-1 ring-stone-200/70 transition hover:shadow-md dark:bg-stone-900 dark:ring-stone-800">
              <div className="relative grid aspect-[4/3] place-items-center bg-stone-100 p-3 text-stone-400 dark:bg-stone-800">{p.imageUrl ? <img src={p.imageUrl} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-contain p-2.5" /> : <ShoppingBag size={36} aria-hidden />}{!p.available && <span className="absolute left-2 top-2 rounded bg-stone-900/80 px-2 py-0.5 text-xs font-semibold text-white">Out of stock</span>}</div>
              <div className="flex flex-1 flex-col p-3 text-center">
                <p className="text-base font-semibold text-emerald-600 dark:text-emerald-400">{inr(p.priceMinor)}</p>
                <h3 className="mt-0.5 text-sm text-stone-700 dark:text-stone-200">{p.name}</h3>
                {p.description && <p className="mt-1 line-clamp-1 text-xs text-stone-500 dark:text-stone-400">{p.description}</p>}
                {p.available > 0 && p.available <= 5 && <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-400">Only {p.available} left</p>}
                <div className="mt-auto pt-3">{cart[p.id] ? <Stepper name={p.name} value={cart[p.id]!} max={maxOf(p)} onChange={(n) => change(p, n)} />
                  : <button type="button" disabled={busy || !p.available} onClick={() => change(p, 1)} className="min-h-[40px] w-full rounded border border-emerald-600 px-2 text-sm font-medium text-emerald-700 transition hover:bg-emerald-600 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:pointer-events-none disabled:border-stone-300 disabled:text-stone-400 dark:text-emerald-300">{p.available ? 'Add to Cart' : 'Out of stock'}</button>}</div>
              </div>
            </article>)}</div>}
        </div>
      </section>)}

    {units > 0 && !cartOpen && createPortal(<div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center p-3 max-lg:bottom-16"><button type="button" onClick={() => setCartOpen(true)} className="pointer-events-auto flex w-full max-w-md items-center justify-between gap-4 rounded-2xl bg-emerald-700 px-5 py-3.5 text-sm font-semibold text-white shadow-xl hover:bg-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"><span>{units} {units === 1 ? 'item' : 'items'} · {inr(total)}</span><span className="flex items-center gap-2"><ShoppingCart size={16} aria-hidden /> View cart</span></button></div>, document.body)}

    {cartOpen && createPortal(<div className="fixed inset-0 z-[70] flex justify-end text-stone-900 dark:text-stone-100">
      <div className="absolute inset-0 bg-stone-950/60" onClick={() => setCartOpen(false)} aria-hidden />
      <div role="dialog" aria-modal="true" aria-labelledby="cart-title" className="relative flex h-full w-full max-w-md flex-col bg-white shadow-2xl dark:bg-stone-900">
        <div className="flex items-center justify-between border-b border-stone-200 px-5 py-4 dark:border-stone-800"><h2 id="cart-title" className="text-lg font-semibold">Your cart{units ? ` (${units})` : ''}</h2><button type="button" autoFocus aria-label="Close cart" className="grid h-9 w-9 place-items-center rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800" onClick={() => setCartOpen(false)}><X size={18} /></button></div>
        {error && <Toast variant="error">{error}</Toast>}
        {!lines.length ? <div className="grid flex-1 place-items-center p-8 text-center text-sm text-stone-500"><div><ShoppingCart size={32} className="mx-auto mb-3" aria-hidden />Your cart is empty.<br /><button type="button" className={`${secondaryStyle} mt-4`} onClick={() => setCartOpen(false)}>Continue shopping</button></div></div> : <>
          <ul className="flex-1 divide-y divide-stone-200 overflow-y-auto px-5 dark:divide-stone-800">{lines.map(({ product: p, quantity }) => <li key={p.id} className="flex items-center gap-3 py-4 text-sm">
            <span className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-lg bg-stone-100 text-stone-400 dark:bg-stone-800">{p.imageUrl ? <img src={p.imageUrl} alt="" className="h-full w-full object-cover" /> : <ShoppingBag size={20} aria-hidden />}</span>
            <div className="min-w-0 flex-1"><p className="font-semibold">{p.name}</p><p className="text-xs text-stone-500">{inr(p.priceMinor)} each{quantity >= p.available ? ' · no more left' : ''}</p><p className="mt-0.5 font-semibold">{inr(p.priceMinor * quantity)}</p></div>
            <Stepper name={p.name} value={quantity} max={maxOf(p)} onChange={(n) => change(p, n)} />
          </li>)}</ul>
          <div className="border-t border-stone-200 p-5 dark:border-stone-800">
            <fieldset className="grid grid-cols-2 gap-2"><legend className="mb-2 text-sm font-semibold">How will you pay?</legend>{([['OFFLINE', 'At the studio'], ['ONLINE', 'Online']] as const).map(([v, label]) => <label key={v} className={`flex cursor-pointer items-center gap-2 rounded-xl border p-3 text-sm font-medium ${choice === v ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40' : 'border-stone-300 dark:border-stone-700'}`}><input type="radio" name="shop-pay" checked={choice === v} onChange={() => setChoice(v)} />{label}</label>)}</fieldset>
            <p className="mt-4 flex justify-between text-base font-bold"><span>Total</span><span>{inr(total)}</span></p>
            <button type="button" disabled={busy} className={`${buttonStyle} mt-3 w-full`} onClick={() => void checkout()}>{busy ? 'Please wait…' : 'Place order'}</button>
            <p className="mt-2 text-center text-xs text-stone-500">Collect your order at the studio.</p>
          </div>
        </>}
      </div>
    </div>, document.body)}
  </div>;
}
