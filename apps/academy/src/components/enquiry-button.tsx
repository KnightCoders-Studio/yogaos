'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { Briefcase, CalendarHeart, GraduationCap, HelpCircle, MessageCircle, Sparkles, X } from 'lucide-react';
import { EnquiryForm } from './enquiry-form';
import { inputStyle } from '../lib/institute-api';

type Studio = { name: string; slug: string; branches: { id: string; name: string; city: string | null }[] };

const API = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/v1').replace(/\/$/, '');
const TOPICS = [
  { key: 'classes', label: 'Yoga classes', icon: Sparkles },
  { key: 'trial', label: 'Free trial class', icon: CalendarHeart },
  { key: 'yttc', label: 'Teacher training (YTTC)', icon: GraduationCap },
  { key: 'job', label: 'Teaching job', icon: Briefcase },
  { key: 'other', label: 'Something else', icon: HelpCircle },
] as const;
type Topic = typeof TOPICS[number]['key'];

/**
 * "Enquire" button that sits in the top bar of every academy page. It opens a popup where
 * anyone (student, teacher, parent…) picks what they want and leaves their number.
 * Works without any published website, course or vacancy: it lists every studio.
 */
export function EnquiryButton() {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" onClick={() => setOpen(true)} className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-800 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40">
      <MessageCircle size={16} aria-hidden="true" /> Enquire
    </button>
    {open && <EnquiryPopup onClose={() => setOpen(false)} />}
  </>;
}

function EnquiryPopup({ onClose }: { onClose: () => void }) {
  const path = usePathname();
  const pageSlug = path.startsWith('/site/') ? path.split('/')[2] : path.startsWith('/book/') ? path.split('/')[2] : '';
  const [studios, setStudios] = useState<Studio[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [slug, setSlug] = useState(pageSlug);
  const [branchId, setBranchId] = useState('');
  const [topic, setTopic] = useState<Topic>('classes');
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') closeRef.current(); };
    window.addEventListener('keydown', onKey);
    fetch(`${API}/public/studios`, { cache: 'no-store' })
      .then(res => res.ok ? res.json() : Promise.reject(new Error('Could not load studios')))
      .then(json => {
        const list: Studio[] = json.data ?? [];
        setStudios(list);
        setSlug(current => list.some(row => row.slug === current) ? current : list.length === 1 ? list[0]!.slug : current);
      })
      .catch(() => setLoadError('Could not load studios. Please try again in a moment.'));
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = overflow; };
  }, []);

  const studio = studios?.find(row => row.slug === slug) ?? null;
  useEffect(() => { setBranchId(studio?.branches.length === 1 ? studio.branches[0]!.id : ''); }, [studio]);
  const topicLabel = TOPICS.find(row => row.key === topic)!.label;

  return createPortal(<div className="fixed inset-0 z-[80] flex items-end justify-center sm:items-center sm:p-4" role="presentation">
    <div className="absolute inset-0 bg-stone-950/60 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
    <div role="dialog" aria-modal="true" aria-label="Send an enquiry" className="relative flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl bg-white text-stone-900 shadow-2xl dark:bg-stone-900 dark:text-stone-100 sm:rounded-3xl">
      <div className="flex items-start justify-between gap-3 bg-gradient-to-br from-emerald-800 to-emerald-950 px-5 py-4 text-white">
        <div><h2 className="font-serif text-2xl">Send an enquiry</h2><p className="mt-0.5 text-sm text-emerald-100">No account needed. The studio will call you back.</p></div>
        <button type="button" onClick={onClose} aria-label="Close" className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-emerald-100 hover:bg-white/10"><X size={18} /></button>
      </div>
      <div className="space-y-4 overflow-y-auto px-5 py-4">
        <fieldset>
          <legend className="text-sm font-semibold">I am interested in</legend>
          <div className="mt-2 flex flex-wrap gap-2">{TOPICS.map(row => <button key={row.key} type="button" aria-pressed={topic === row.key} onClick={() => setTopic(row.key)} className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition ${topic === row.key ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-stone-300 hover:border-emerald-500 dark:border-stone-700'}`}><row.icon size={14} aria-hidden="true" />{row.label}</button>)}</div>
        </fieldset>
        {loadError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{loadError}</p>}
        {!studios && !loadError && <p role="status" className="text-sm text-stone-500">Loading…</p>}
        {studios && studios.length === 0 && <p className="rounded-lg bg-stone-50 p-3 text-sm text-stone-600 dark:bg-stone-800">No studio is taking enquiries yet. Please check back soon.</p>}
        {studios && studios.length > 1 && <label className="block text-sm font-semibold">Studio<select className={`${inputStyle} mt-1`} value={slug} onChange={event => setSlug(event.target.value)}><option value="">Choose a studio…</option>{studios.map(row => <option key={row.slug} value={row.slug}>{row.name}</option>)}</select></label>}
        {studio && studio.branches.length > 1 && <label className="block text-sm font-semibold">Nearest branch <span className="font-normal text-stone-400">(optional)</span><select className={`${inputStyle} mt-1`} value={branchId} onChange={event => setBranchId(event.target.value)}><option value="">Any branch</option>{studio.branches.map(row => <option key={row.id} value={row.id}>{row.name}{row.city ? ` · ${row.city}` : ''}</option>)}</select></label>}
        {studio && topic === 'trial' && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">Want to pick a class time yourself? <Link href={`/book/${studio.slug}`} onClick={onClose} className="font-semibold underline">Book a free trial class</Link>, or just send this enquiry and the studio will fix a time with you.</p>}
        {studio && <EnquiryForm
          key={studio.slug}
          slug={studio.slug}
          branchId={branchId}
          interest={topic === 'other' ? 'General enquiry' : topicLabel}
          hideHeading
          notePlaceholder={topic === 'job' ? 'Your qualifications, teaching experience and availability' : topic === 'yttc' ? 'Which course, your yoga experience and preferred start date' : 'Preferred timing, experience or any questions'}
        />}
      </div>
    </div>
  </div>, document.body);
}
