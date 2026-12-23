'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { ImagePlus, X } from 'lucide-react';
import { buttonStyle, inputStyle, secondaryStyle } from '../lib/institute-api';

export type Refund = {
  id: string; createdAt: string; status: 'PENDING' | 'APPROVED' | 'REJECTED'; issue: string; photoCount: number; amountMinor: number;
  refundMode: string | null; reference: string | null; staffNote: string | null; decidedAt: string | null;
};
type Line = { id: string; productName: string; quantity: number; totalMinor: number };
const MAX_PHOTOS = 3;
const MODES: Record<string, string> = { CASH: 'cash', UPI: 'UPI', CARD: 'card', BANK_TRANSFER: 'bank transfer' };
const inr = (minor: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: minor % 100 ? 2 : 0 }).format(minor / 100);
const day = (v: string) => new Date(v).toLocaleDateString('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' });

/** Phone photos are large and can hold the place they were taken: a smaller copy without that data is sent. */
async function smallCopy(file: File): Promise<string> {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(image.width, image.height)), canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale)); canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height); image.close();
  return canvas.toDataURL('image/jpeg', 0.85);
}

/** What happened to a refund request, in words the student can act on. */
export function refundText(r: Refund): { title: string; detail: string; style: string } {
  if (r.status === 'APPROVED') return { title: `Refund of ${inr(r.amountMinor)} confirmed`, detail: [`Paid back by ${MODES[r.refundMode ?? ''] ?? 'the studio'}${r.reference ? ` (${r.reference})` : ''}${r.decidedAt ? ` on ${day(r.decidedAt)}` : ''}.`, r.staffNote].filter(Boolean).join(' '), style: 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100' };
  if (r.status === 'REJECTED') return { title: 'Refund not approved', detail: `Studio: ${r.staffNote ?? 'No reason given'}`, style: 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-100' };
  return { title: `Refund of ${inr(r.amountMinor)} requested`, detail: 'The studio is looking at it. You will see the answer here.', style: 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100' };
}

export function RefundNote({ refund }: { refund: Refund }) {
  const { title, detail, style } = refundText(refund);
  return <div className={`mt-3 rounded-xl border p-3 text-sm ${style}`}><strong className="block">{title}</strong><span className="text-xs">{detail}</span><span className="mt-1 block text-xs opacity-80">You wrote: “{refund.issue}”{refund.photoCount ? ` · ${refund.photoCount} ${refund.photoCount === 1 ? 'photo' : 'photos'}` : ''}</span></div>;
}

/** Form to ask for a refund: which products, what is wrong, and photos of it. */
export function RefundForm({ number, lines, received, busy, error, onSend, onClose }: {
  number: string; lines: Line[]; received: boolean; busy: boolean; error: string;
  onSend: (body: { lineIds: string[]; issue: string; photos: string[] }) => void; onClose: () => void;
}) {
  const [chosen, setChosen] = useState<string[]>(lines.map((l) => l.id));
  const [issue, setIssue] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [photoError, setPhotoError] = useState('');
  useEffect(() => {
    const overflow = document.body.style.overflow; document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = overflow; window.removeEventListener('keydown', onKey); };
  }, [onClose]);
  const add = async (files: File[]) => {
    setPhotoError('');
    try {
      const copies = await Promise.all(files.slice(0, MAX_PHOTOS - photos.length).map(smallCopy));
      setPhotos((now) => [...now, ...copies].slice(0, MAX_PHOTOS));
    } catch { setPhotoError('This photo could not be opened. Try a JPG or PNG photo.'); }
  };
  const total = lines.filter((l) => chosen.includes(l.id)).reduce((sum, l) => sum + l.totalMinor, 0);
  const missing = !chosen.length ? 'Choose at least one product.' : issue.trim().length < 5 ? 'Tell the studio what is wrong.' : received && !photos.length ? 'Add at least one photo.' : '';
  const submit = (e: FormEvent) => { e.preventDefault(); if (!missing) onSend({ lineIds: chosen, issue: issue.trim(), photos }); };

  return createPortal(<div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center sm:p-4">
    <div className="absolute inset-0 bg-stone-950/60" aria-hidden onClick={onClose} />
    <form onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="refund-title" className="relative flex max-h-[92vh] w-full max-w-lg flex-col rounded-t-2xl bg-white text-stone-900 shadow-2xl sm:rounded-2xl dark:bg-stone-900 dark:text-stone-100">
      <div className="flex items-start justify-between gap-3 border-b border-stone-200 px-5 py-4 dark:border-stone-800"><div><h3 id="refund-title" className="text-lg font-bold">Request a refund</h3><p className="text-sm text-stone-500">{number}</p></div><button type="button" aria-label="Close" className="rounded-lg p-2 hover:bg-stone-100 dark:hover:bg-stone-800" onClick={onClose}><X size={18} /></button></div>
      <div className="space-y-4 overflow-y-auto px-5 py-4 text-sm">
        {(error || photoError) && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-rose-700">{error || photoError}</p>}
        {lines.length > 1 && <fieldset><legend className="font-medium">Which products?</legend>{lines.map((l) => <label key={l.id} className="mt-2 flex cursor-pointer items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={chosen.includes(l.id)} onChange={(e) => setChosen(e.target.checked ? [...chosen, l.id] : chosen.filter((id) => id !== l.id))} /><span className="flex-1">{l.quantity} × {l.productName}</span>{inr(l.totalMinor)}</label>)}</fieldset>}
        <label className="block font-medium">What is wrong?<textarea autoFocus required minLength={5} maxLength={1000} rows={4} className={`${inputStyle} mt-1 font-normal`} placeholder="For example: the mat was torn when I opened it" value={issue} onChange={(e) => setIssue(e.target.value)} /></label>
        <div><p className="font-medium">Photos {received ? '' : '(optional)'}<span className="font-normal text-stone-500"> · up to {MAX_PHOTOS}</span></p>
          <div className="mt-2 flex flex-wrap gap-2">
            {photos.map((src, i) => <span key={i} className="relative"><img src={src} alt={`Photo ${i + 1}`} className="h-20 w-20 rounded-xl object-cover" /><button type="button" aria-label={`Remove photo ${i + 1}`} className="absolute -right-1.5 -top-1.5 rounded-full bg-stone-900 p-1 text-white" onClick={() => setPhotos(photos.filter((_, n) => n !== i))}><X size={12} /></button></span>)}
            {photos.length < MAX_PHOTOS && <label className="grid h-20 w-20 cursor-pointer place-items-center rounded-xl border-2 border-dashed border-stone-300 text-stone-500 focus-within:ring-2 focus-within:ring-emerald-500 hover:border-emerald-500 dark:border-stone-700"><ImagePlus size={22} aria-hidden /><span className="sr-only">Add photos</span><input type="file" multiple accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) void add(files); }} /></label>}
          </div></div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 px-5 py-4 dark:border-stone-800"><span className="text-sm">Refund <strong>{inr(total)}</strong>{missing && <span className="block text-xs text-stone-500">{missing}</span>}</span><span className="flex gap-2"><button type="button" className={secondaryStyle} onClick={onClose}>Back</button><button type="submit" disabled={busy || !!missing} className={buttonStyle}>{busy ? 'Sending…' : 'Send request'}</button></span></div>
    </form>
  </div>, document.body);
}
