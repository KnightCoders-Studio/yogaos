'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import { buttonStyle, cardStyle, inputStyle, instituteRequest, secondaryStyle } from '../lib/institute-api';
import { FormModal } from './form-modal';

type Kit = {
  trainees: { id: string; name: string }[];
  products: { id: string; name: string; sku: string; available: number }[];
  issues: { id: string; createdAt: string; studentId: string; studentName: string; productName: string; quantity: number; note: string | null; returnedAt: string | null }[];
};
const day = (v: string) => new Date(v).toLocaleDateString('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' });

/** Items given to YTTC trainees (mat, manual, props). Giving an item takes it from the same stock as the shop. */
export function YttcKit({ token, tenant, onChange }: { token: string; tenant: string; onChange?: () => void }) {
  const [kit, setKit] = useState<Kit | null>(null);
  const [giving, setGiving] = useState(false);
  const [studentId, setStudentId] = useState('');
  const [note, setNote] = useState('');
  const [units, setUnits] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try { setKit(await instituteRequest<Kit>('/institute/shop/kit', token, tenant)); } catch (e) { setError(e instanceof Error ? e.message : 'Could not load the kit list'); }
  }, [token, tenant]);
  useEffect(() => { void load(); }, [load]);

  async function run(path: string, body?: unknown) {
    setBusy(true); setError(''); setNotice('');
    try { setNotice((await instituteRequest<{ message: string }>(`/institute/shop/kit${path}`, token, tenant, 'POST', body ?? {})).message); setGiving(false); await load(); onChange?.(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not save'); }
    finally { setBusy(false); }
  }
  const items = Object.entries(units).map(([productId, q]) => ({ productId, quantity: Number(q) })).filter((i) => i.quantity > 0);
  const submit = (e: FormEvent) => { e.preventDefault(); if (!items.length) { setError('Enter a quantity for at least one item'); return; } void run('', { studentId, note, items }); };
  const people = [...new Map((kit?.issues ?? []).map((i) => [i.studentId, i.studentName]))];

  return <section className={cardStyle}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h3 className="text-lg font-bold">YTTC kit</h3><p className="text-sm text-stone-500">What each trainee received. Only products marked for YTTC / studio use can be given.</p></div>
      <button className={buttonStyle} disabled={!kit} onClick={() => { setGiving(true); setStudentId(''); setNote(''); setUnits({}); setError(''); }}><Plus size={15} /> Give items</button>
    </div>
    {error && !giving && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    {notice && <p role="status" className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p>}
    {!kit ? <p className="py-8 text-center text-stone-500">{error ? '' : 'Loading…'}</p> : !people.length ? <p className="py-8 text-center text-stone-500">Nothing given yet.</p>
      : <div className="mt-4 grid gap-3 xl:grid-cols-2">{people.map(([id, name]) => <article key={id} className="rounded-xl border border-stone-200 p-4 dark:border-stone-700"><h4 className="font-bold">{name}</h4><ul className="mt-2 divide-y divide-stone-100 text-sm dark:divide-stone-800">{kit.issues.filter((i) => i.studentId === id).map((i) => <li key={i.id} className="flex items-center justify-between gap-3 py-2"><span className={i.returnedAt ? 'text-stone-400' : ''}>{i.quantity} × {i.productName}<span className="block text-xs text-stone-500">Given {day(i.createdAt)}{i.note ? ` · ${i.note}` : ''}{i.returnedAt ? ` · Returned ${day(i.returnedAt)}` : ''}</span></span>{!i.returnedAt && <button className={secondaryStyle} disabled={busy} onClick={() => { if (window.confirm(`${name} returned ${i.quantity} × ${i.productName}? It goes back to stock.`)) void run(`/${i.id}/return`); }}>Returned</button>}</li>)}</ul></article>)}</div>}

    {giving && kit && <FormModal title="Give items to a trainee" error={error} onClose={() => setGiving(false)}>
      {!kit.trainees.length ? <p className="text-sm text-stone-600">No active YTTC trainees yet.</p> : !kit.products.length ? <p className="text-sm text-stone-600">No product is marked for YTTC / studio use. Edit a product and change &ldquo;Used for&rdquo;.</p>
        : <form onSubmit={submit}>
          <label className="block text-sm">Trainee<select className={`${inputStyle} mt-1`} required value={studentId} onChange={(e) => setStudentId(e.target.value)}><option value="">Select trainee</option>{kit.trainees.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
          <p className="mt-4 text-sm font-medium">Items</p>
          <ul className="mt-1 divide-y divide-stone-200 rounded-xl border border-stone-200 dark:divide-stone-800 dark:border-stone-700">{kit.products.map((p) => <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm"><span>{p.name}<span className="block text-xs text-stone-500">{p.available} available</span></span><input aria-label={`Quantity of ${p.name}`} className={`${inputStyle} !w-24`} type="number" min="0" max={p.available} step="1" placeholder="0" disabled={!p.available} value={units[p.id] ?? ''} onChange={(e) => setUnits({ ...units, [p.id]: e.target.value })} /></li>)}</ul>
          <label className="mt-4 block text-sm">Note (optional)<input className={`${inputStyle} mt-1`} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <div className="mt-5 flex justify-end gap-2"><button type="button" className={secondaryStyle} onClick={() => setGiving(false)}>Back</button><button type="submit" disabled={busy} className={buttonStyle}>{busy ? 'Saving…' : 'Give items'}</button></div>
        </form>}
    </FormModal>}
  </section>;
}
