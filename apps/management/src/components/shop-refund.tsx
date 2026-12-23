'use client';

import { useEffect, useState } from 'react';
import { buttonStyle, inputStyle, instituteRequest, secondaryStyle } from '../lib/institute-api';
import { FormModal } from './form-modal';

export type Refund = {
  id: string; createdAt: string; status: 'PENDING' | 'APPROVED' | 'REJECTED'; issue: string; photoCount: number; lineIds: string[]; amountMinor: number;
  refundMode: string | null; reference: string | null; staffNote: string | null; restocked: boolean | null; decidedAt: string | null;
};
const MODES = [['CASH', 'Cash'], ['UPI', 'UPI'], ['CARD', 'Card'], ['BANK_TRANSFER', 'Bank transfer']] as const;
const money = (minor: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(minor / 100);
const when = (v: string) => new Date(v).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });

/** Refund photos are private, so each one is fetched with the signed-in request instead of a public link. */
function RefundPhotos({ refund, token, tenant }: { refund: Refund; token: string; tenant: string }) {
  const [photos, setPhotos] = useState<(string | null)[]>([]);
  const [large, setLarge] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void Promise.all(Array.from({ length: refund.photoCount }, (_, i) => instituteRequest<{ dataUrl: string }>(`/institute/shop/refunds/${refund.id}/photos/${i}`, token, tenant).then((r) => r.dataUrl).catch(() => null)))
      .then((all) => { if (alive) setPhotos(all); });
    return () => { alive = false; };
  }, [refund.id, refund.photoCount, token, tenant]);
  if (!refund.photoCount) return <p className="mt-2 text-xs">No photos: the items were not collected yet.</p>;
  return <div className="mt-2 flex flex-wrap gap-2">
    {photos.map((src, i) => src ? <button key={i} type="button" aria-label={`Open photo ${i + 1}`} onClick={() => setLarge(src)}><img src={src} alt={`Photo ${i + 1} from the student`} className="h-20 w-20 rounded-lg object-cover" /></button> : <span key={i} className="grid h-20 w-20 place-items-center rounded-lg bg-stone-100 p-1 text-center text-xs text-stone-500">Photo not available</span>)}
    {large && <FormModal title="Photo from the student" size="xl" onClose={() => setLarge(null)}><img src={large} alt="Photo from the student" className="mx-auto max-h-[70vh] rounded-lg object-contain" /></FormModal>}
  </div>;
}

/** A student's refund request with the studio's answer, or the buttons to give one. */
export function RefundRequest({ refund, items, customer, token, tenant, busy, error, run }: {
  refund: Refund; items: string; customer: string; token: string; tenant: string; busy: boolean; error: string;
  run: (path: string, body: unknown) => Promise<boolean>;
}) {
  const [answer, setAnswer] = useState<'APPROVE' | 'REJECT' | null>(null);
  const [draft, setDraft] = useState({ refundMode: 'UPI', reference: '', restock: '', note: '' });
  const open = refund.status === 'PENDING';
  const send = async () => {
    const done = answer === 'APPROVE'
      ? await run(`refunds/${refund.id}/approve`, { refundMode: draft.refundMode, reference: draft.reference, note: draft.note, restock: draft.restock === 'SHELF' })
      : await run(`refunds/${refund.id}/reject`, { note: draft.note });
    if (done) setAnswer(null);
  };
  return <div className={`mt-3 rounded-xl border p-3 text-sm ${open ? 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100' : 'border-stone-200 bg-stone-50 text-stone-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300'}`}>
    <p><strong>{open ? 'Refund requested' : refund.status === 'APPROVED' ? 'Refunded' : 'Refund rejected'} · {money(refund.amountMinor)}</strong> · {when(refund.createdAt)}</p>
    <p className="mt-1">{items}</p>
    <p className="mt-1 whitespace-pre-wrap break-words">“{refund.issue}”</p>
    <RefundPhotos refund={refund} token={token} tenant={tenant} />
    {!open && <p className="mt-2 text-xs">{refund.status === 'APPROVED' ? [`Paid back by ${MODES.find(([v]) => v === refund.refundMode)?.[1] ?? 'other'}`, refund.reference, refund.restocked ? 'items back in stock' : 'items written off as damaged'].filter(Boolean).join(' · ') : 'Your answer'}{refund.staffNote ? ` · “${refund.staffNote}”` : ''}{refund.decidedAt ? ` · ${when(refund.decidedAt)}` : ''}</p>}
    {open && <div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={busy} className={buttonStyle} onClick={() => { setDraft({ refundMode: 'UPI', reference: '', restock: '', note: '' }); setAnswer('APPROVE'); }}>Confirm refund</button><button type="button" disabled={busy} className={secondaryStyle} onClick={() => { setDraft({ ...draft, note: '' }); setAnswer('REJECT'); }}>Reject refund</button></div>}

    {answer && <FormModal title={answer === 'APPROVE' ? `Confirm refund of ${money(refund.amountMinor)}` : 'Reject refund'} subtitle={`${customer} · ${items}`} error={error} onClose={() => setAnswer(null)}>
      <form onSubmit={(e) => { e.preventDefault(); void send(); }}>
        {answer === 'APPROVE' ? <>
          <p className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">This does not send any money. Give {money(refund.amountMinor)} back to {customer} yourself, then confirm.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">How did you pay it back?<select className={`${inputStyle} mt-1`} value={draft.refundMode} onChange={(e) => setDraft({ ...draft, refundMode: e.target.value })}>{MODES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label className="text-sm">Payment reference (optional)<input className={`${inputStyle} mt-1`} maxLength={64} value={draft.reference} onChange={(e) => setDraft({ ...draft, reference: e.target.value })} /></label>
            <label className="text-sm sm:col-span-2">Returned items<select required className={`${inputStyle} mt-1`} value={draft.restock} onChange={(e) => setDraft({ ...draft, restock: e.target.value })}><option value="">Choose what happens to them</option><option value="SHELF">Good condition · back to stock</option><option value="DAMAGED">Damaged or not returned · do not add to stock</option></select></label>
            <label className="text-sm sm:col-span-2">Message to the student (optional)<input className={`${inputStyle} mt-1`} maxLength={500} value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} /></label>
          </div>
        </> : <label className="block text-sm">Reason (the student sees this)<textarea required rows={3} maxLength={500} className={`${inputStyle} mt-1`} value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} /></label>}
        <div className="mt-5 flex justify-end gap-2"><button type="button" className={secondaryStyle} onClick={() => setAnswer(null)}>Back</button><button type="submit" disabled={busy} className={buttonStyle}>{busy ? 'Saving…' : answer === 'APPROVE' ? 'Money given back · Confirm' : 'Reject refund'}</button></div>
      </form>
    </FormModal>}
  </div>;
}
