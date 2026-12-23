'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, Eye, EyeOff, ImagePlus, Monitor, Plus, Smartphone, Trash2 } from 'lucide-react';
import {
  landingItem, landingOrder, mergeLandingItems, WEBSITE_THEMES,
  type PublicStudioWebsitePayload, type StudioWebsiteConfig, type WebsiteLanding, type WebsiteLandingBlock, type WebsiteLandingBlockKey, type WebsiteLandingItem, type WebsiteTheme,
} from '@yogaos/contracts';

type Key = 'hero' | WebsiteLandingBlockKey;
type Pick = (onSelect: (url: string) => void) => void;
type Meta = {
  label: string; hint: string;
  /** Block-level fields besides the heading. */
  text?: string; image?: string;
  /** Card editor: labels of the fields a card has. */
  card?: { one: string; add?: string; title?: string; subtitle?: string; text?: string; image?: boolean; multiline?: boolean };
};
const META: Record<Key, Meta> = {
  hero: { label: 'Top slider', hint: 'The big photos at the top of the page.', card: { one: 'Slide', add: 'Add slide', title: 'Headline', subtitle: 'Small line above', text: 'Text', image: true, multiline: true } },
  services: { label: 'Services', hint: 'What your studio offers.', text: 'Intro', card: { one: 'Service', add: 'Add service', title: 'Name', text: 'Description', image: true } },
  classes: { label: 'Classes & plans', hint: 'Your active batches appear here with their real timings and fees.', text: 'Intro', card: { one: 'Batch', title: 'Name on website', text: 'Description', image: true } },
  about: { label: 'About us', hint: 'Your story and what makes the studio special.', text: 'Your story', image: 'Photo', card: { one: 'Point', add: 'Add point', title: 'Title', text: 'Description' } },
  teachers: { label: 'Teachers', hint: 'Staff teachers appear by themselves. Add a photo and bio, or add someone who has no login.', text: 'Intro', card: { one: 'Teacher', add: 'Add teacher', title: 'Name', subtitle: 'Role, e.g. Senior Hatha teacher', text: 'Bio', image: true } },
  courses: { label: 'Courses', hint: 'Open courses from Institute Management appear by themselves with their real fee.', text: 'Intro', card: { one: 'Course', add: 'Add course', title: 'Name', subtitle: 'Price text, e.g. ₹9,000', text: 'Description', image: true } },
  shop: { label: 'Shop', hint: 'Products for sale from Inventory & Shop appear by themselves with their real price.', text: 'Intro', card: { one: 'Product', add: 'Add product card', title: 'Name', subtitle: 'Price text, e.g. ₹799', text: 'Description', image: true } },
  gallery: { label: 'Photo gallery', hint: 'Photos of your studio and classes.', text: 'Intro', card: { one: 'Photo', add: 'Add photo', subtitle: 'Category, e.g. Studio', title: 'Caption', image: true } },
  reviews: { label: 'Student reviews', hint: 'Shown once you add a review. Use real words from your students.', text: 'Intro', card: { one: 'Review', add: 'Add review', title: 'Student name', subtitle: 'About them, e.g. Member since 2024', text: 'What they said', image: true } },
  steps: { label: 'How to start', hint: 'Simple steps for new visitors.', text: 'Intro', card: { one: 'Step', add: 'Add step', title: 'Title', text: 'Description' } },
  faq: { label: 'Questions & answers', hint: 'Shown once you add a question.', text: 'Intro', card: { one: 'Question', add: 'Add question', title: 'Question', text: 'Answer' } },
  cta: { label: 'Free trial banner', hint: 'The coloured banner near the end of the page.', text: 'Text' },
};
const THEMES: Record<WebsiteTheme, [label: string, color: string]> = { green: ['Green', '#059669'], blue: ['Blue', '#2563eb'], purple: ['Purple', '#7c3aed'], orange: ['Orange', '#b45309'], rose: ['Rose', '#be123c'] };
const field = 'mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-900';
const small = 'inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-semibold hover:bg-stone-50 disabled:opacity-40 dark:border-stone-700 dark:bg-stone-900 dark:hover:bg-stone-800';
const move = <T,>(list: T[], from: number, to: number) => { const next = [...list]; next.splice(to, 0, ...next.splice(from, 1)); return next; };

type StudioRecord = { id: string; name: string; note: string };

/** Edits the public home page: colours, section order, texts, photos, teachers and courses, with a live preview. */
export function WebsiteHomeEditor({ config, data, previewUrl, onChange, pickImage }: {
  config: StudioWebsiteConfig & { landing: WebsiteLanding };
  data: PublicStudioWebsitePayload | null;
  previewUrl: string;
  onChange: (landing: WebsiteLanding) => void;
  pickImage: Pick;
}) {
  const { landing } = config;
  const [open, setOpen] = useState<Key | null>(null);
  const order = landingOrder(landing);
  const records: Partial<Record<Key, StudioRecord[]>> = {
    teachers: data?.teachers.map((t) => ({ id: t.id, name: t.displayName, note: t.bio || 'From your staff list' })) ?? [],
    courses: data?.courses.map((c) => ({ id: c.id, name: c.name, note: `${c.hours} hours · ₹${(c.feeMinor / 100).toLocaleString('en-IN')}` })) ?? [],
    shop: data?.products.map((p) => ({ id: p.id, name: p.name, note: `₹${(p.priceMinor / 100).toLocaleString('en-IN')} · ${p.inStock ? 'In stock' : 'Out of stock'}` })) ?? [],
    classes: data?.batches.map((b) => ({ id: b.id, name: b.name, note: b.branchName })) ?? [],
  };
  const setBlock = (key: Key, block: WebsiteLandingBlock) => onChange({ ...landing, [key]: block });

  const section = (key: Key, index = -1) => {
    const meta = META[key], block = landing[key], hidden = key !== 'hero' && landing.hidden.includes(key), isOpen = open === key;
    return <div key={key} className="rounded-xl border border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-950">
      <div className="flex items-center gap-1 px-2 py-1.5">
        <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : key)} className="flex min-w-0 flex-1 items-center gap-2 px-2 py-2 text-left text-sm font-semibold"><ChevronDown size={16} aria-hidden className={`shrink-0 transition ${isOpen ? '' : '-rotate-90'}`} /><span className={`truncate ${hidden ? 'text-stone-400 line-through' : ''}`}>{meta.label}</span></button>
        {key !== 'hero' && <>
          <button type="button" aria-label={`Move ${meta.label} up`} disabled={index === 0} onClick={() => onChange({ ...landing, order: move(order, index, index - 1) })} className="p-1.5 text-stone-500 disabled:opacity-30"><ArrowUp size={15} /></button>
          <button type="button" aria-label={`Move ${meta.label} down`} disabled={index === order.length - 1} onClick={() => onChange({ ...landing, order: move(order, index, index + 1) })} className="p-1.5 text-stone-500 disabled:opacity-30"><ArrowDown size={15} /></button>
          <button type="button" aria-label={`${hidden ? 'Show' : 'Hide'} ${meta.label}`} aria-pressed={hidden} onClick={() => onChange({ ...landing, hidden: hidden ? landing.hidden.filter((k) => k !== key) : [...landing.hidden, key] })} className="p-1.5 text-stone-500">{hidden ? <EyeOff size={15} /> : <Eye size={15} />}</button>
        </>}
      </div>
      {isOpen && <div className="space-y-4 border-t border-stone-200 p-4 dark:border-stone-800">
        <p className="text-xs text-stone-500">{meta.hint}{key === 'teachers' && <> <Link className="underline" href="/teachers">Staff teachers</Link></>}{key === 'courses' && <> <Link className="underline" href="/institute?section=courses">Create a real course</Link></>}{key === 'shop' && <> <Link className="underline" href="/inventory">Manage products</Link></>}{key === 'classes' && <> <Link className="underline" href="/classes">Manage batches</Link></>}</p>
        {key !== 'hero' && <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-medium">Heading<input className={field} maxLength={180} value={block.title} onChange={(e) => setBlock(key, { ...block, title: e.target.value })} /></label>
          {key !== 'cta' && <label className="text-xs font-medium">Small line above<input className={field} maxLength={80} value={block.kicker} onChange={(e) => setBlock(key, { ...block, kicker: e.target.value })} /></label>}
          {meta.text && <label className="text-xs font-medium sm:col-span-2">{meta.text}<textarea rows={key === 'about' ? 5 : 2} className={field} maxLength={3000} value={block.text} onChange={(e) => setBlock(key, { ...block, text: e.target.value })} /></label>}
          {meta.image && <div className="sm:col-span-2"><Photo label={meta.image} url={block.imageUrl} pick={pickImage} onChange={(imageUrl) => setBlock(key, { ...block, imageUrl })} /></div>}
        </div>}
        {meta.card && <Cards card={meta.card} items={block.items} records={records[key]} pick={pickImage} onChange={(items) => setBlock(key, { ...block, items })} />}
      </div>}
    </div>;
  };

  return <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
    <div className="space-y-3">
      <fieldset className="rounded-xl border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-950"><legend className="px-1 text-sm font-semibold">Website colour</legend>
        <div className="flex flex-wrap gap-2">{WEBSITE_THEMES.map((theme) => <button key={theme} type="button" aria-pressed={landing.theme === theme} onClick={() => onChange({ ...landing, theme })} className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold ${landing.theme === theme ? 'border-stone-900 ring-1 ring-stone-900 dark:border-white dark:ring-white' : 'border-stone-300 dark:border-stone-700'}`}><span className="h-4 w-4 rounded-full" style={{ background: THEMES[theme][1] }} />{THEMES[theme][0]}</button>)}</div>
      </fieldset>
      {section('hero')}
      {order.map((key, index) => section(key, index))}
    </div>
    <LivePreview config={config} data={data} url={previewUrl} scrollTo={open === 'hero' || !open ? '' : open} />
  </div>;
}

function Cards({ card, items, records, pick, onChange }: { card: NonNullable<Meta['card']>; items: WebsiteLandingItem[]; records?: StudioRecord[]; pick: Pick; onChange: (items: WebsiteLandingItem[]) => void }) {
  const [editing, setEditing] = useState('');
  const rows = mergeLandingItems(items, records ?? []);
  // Saving the whole merged list keeps the order the owner sees, including cards of studio records.
  const list = rows.map((r) => r.item);
  const patch = (index: number, values: Partial<WebsiteLandingItem>) => onChange(list.map((item, i) => (i === index ? { ...item, ...values } : item)));
  const add = (imageUrl = '') => { const id = `item-${Date.now().toString(36)}-${list.length}`; onChange([...list, landingItem(id, { imageUrl })]); setEditing(id); };
  return <div className="space-y-2">
    {!rows.length && <p className="rounded-lg border border-dashed border-stone-300 p-4 text-center text-xs text-stone-500 dark:border-stone-700">Nothing here yet.</p>}
    {rows.map(({ item, record }, index) => {
      const name = (item.title || record?.name || item.subtitle || `${card.one} ${index + 1}`).replace(/\n/g, ' ');
      return <div key={item.id} className={`rounded-lg border border-stone-200 dark:border-stone-800 ${item.visible ? '' : 'opacity-60'}`}>
        <div className="flex items-center gap-1 p-2">
          <button type="button" aria-expanded={editing === item.id} onClick={() => setEditing(editing === item.id ? '' : item.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
            {card.image && <span className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-lg bg-stone-100 text-stone-400 dark:bg-stone-800">{item.imageUrl ? <img src={item.imageUrl} alt="" className="h-full w-full object-cover" /> : <ImagePlus size={16} aria-hidden />}</span>}
            <span className="min-w-0"><span className="block truncate text-sm font-medium">{name}</span>{record && <span className="block truncate text-xs text-stone-500">{record.note}</span>}</span>
          </button>
          <button type="button" aria-label={`Move ${name} up`} disabled={index === 0} onClick={() => onChange(move(list, index, index - 1))} className="p-1.5 text-stone-500 disabled:opacity-30"><ArrowUp size={14} /></button>
          <button type="button" aria-label={`Move ${name} down`} disabled={index === rows.length - 1} onClick={() => onChange(move(list, index, index + 1))} className="p-1.5 text-stone-500 disabled:opacity-30"><ArrowDown size={14} /></button>
          <button type="button" aria-label={`${item.visible ? 'Hide' : 'Show'} ${name}`} aria-pressed={!item.visible} onClick={() => patch(index, { visible: !item.visible })} className="p-1.5 text-stone-500">{item.visible ? <Eye size={14} /> : <EyeOff size={14} />}</button>
          {!record && <button type="button" aria-label={`Delete ${name}`} onClick={() => { if (window.confirm(`Delete "${name}" from the website?`)) onChange(list.filter((_, i) => i !== index)); }} className="p-1.5 text-stone-500 hover:text-rose-600"><Trash2 size={14} /></button>}
        </div>
        {editing === item.id && <div className="grid gap-3 border-t border-stone-200 p-3 sm:grid-cols-2 dark:border-stone-800">
          {card.image && <div className="sm:col-span-2"><Photo label="Photo" url={item.imageUrl} pick={pick} onChange={(imageUrl) => patch(index, { imageUrl })} /></div>}
          {card.title && <label className="text-xs font-medium">{card.title}{card.multiline ? <textarea rows={2} className={field} maxLength={160} value={item.title} onChange={(e) => patch(index, { title: e.target.value })} /> : <input className={field} maxLength={160} value={item.title} placeholder={record?.name} onChange={(e) => patch(index, { title: e.target.value })} />}</label>}
          {card.subtitle && <label className="text-xs font-medium">{card.subtitle}<input className={field} maxLength={160} value={item.subtitle} onChange={(e) => patch(index, { subtitle: e.target.value })} /></label>}
          {card.text && <label className="text-xs font-medium sm:col-span-2">{card.text}<textarea rows={3} className={field} maxLength={1500} value={item.text} onChange={(e) => patch(index, { text: e.target.value })} /></label>}
          {record && <p className="text-xs text-stone-500 sm:col-span-2">Leave a field empty to show the studio&apos;s own details.</p>}
        </div>}
      </div>;
    })}
    {card.add && rows.length < 100 && <button type="button" className={small} onClick={() => (card.one === 'Photo' ? pick((url) => add(url)) : add())}><Plus size={14} aria-hidden />{card.add}</button>}
  </div>;
}

function Photo({ label, url, pick, onChange }: { label: string; url: string; pick: Pick; onChange: (url: string) => void }) {
  return <div className="flex flex-wrap items-center gap-3">
    {url ? <img src={url} alt="" className="h-16 w-24 rounded-lg object-cover" /> : <span className="grid h-16 w-24 place-items-center rounded-lg bg-stone-100 text-stone-400 dark:bg-stone-800"><ImagePlus size={20} aria-hidden /></span>}
    <button type="button" className={small} onClick={() => pick(onChange)}><ImagePlus size={14} aria-hidden />{url ? `Change ${label.toLowerCase()}` : `Add ${label.toLowerCase()}`}</button>
    {url && <button type="button" className="text-xs font-semibold text-rose-600" onClick={() => onChange('')}>Remove</button>}
  </div>;
}

/** The real public page in a frame, fed with the unsaved draft, so what the owner sees is what visitors get. */
export function LivePreview({ config, data, url, scrollTo = '' }: { config: StudioWebsiteConfig; data: PublicStudioWebsitePayload | null; url: string; scrollTo?: string }) {
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [ready, setReady] = useState(false);
  const [box, setBox] = useState(0);
  const frame = useRef<HTMLIFrameElement>(null), wrap = useRef<HTMLDivElement>(null), scrolled = useRef('');
  const origin = new URL(url).origin;
  useEffect(() => {
    const receive = (e: MessageEvent) => { if (e.origin === origin && e.source === frame.current?.contentWindow && e.data?.type === 'website-preview-ready') { scrolled.current = ''; setReady(true); setTick((n) => n + 1); } };
    window.addEventListener('message', receive);
    const size = new ResizeObserver(([entry]) => setBox(entry!.contentRect.width));
    if (wrap.current) size.observe(wrap.current);
    return () => { window.removeEventListener('message', receive); size.disconnect(); };
  }, [origin]);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!ready || !data) return;
    const send = scrollTo !== scrolled.current ? scrollTo : '';
    scrolled.current = scrollTo;
    frame.current?.contentWindow?.postMessage({ type: 'website-draft', payload: { ...data, config }, scrollTo: send }, origin);
  }, [ready, tick, config, data, scrollTo, origin]);

  const height = 640, width = device === 'mobile' ? 390 : 1280, scale = box ? Math.min(1, box / width) : 1;
  return <div className="min-w-0 lg:sticky lg:top-36">
    <div className="mb-2 flex items-center justify-between gap-2"><p className="text-sm font-semibold">Live preview</p><div className="flex gap-1">{([['desktop', 'Desktop', Monitor], ['mobile', 'Mobile', Smartphone]] as const).map(([id, label, Icon]) => <button key={id} type="button" aria-pressed={device === id} onClick={() => setDevice(id)} className={`${small} ${device === id ? '!border-emerald-700 !bg-emerald-700 !text-white' : ''}`}><Icon size={14} aria-hidden />{label}</button>)}</div></div>
    <div ref={wrap} className="relative overflow-hidden rounded-2xl border border-stone-300 bg-white shadow-lg dark:border-stone-700" style={{ height }}>
      <iframe ref={frame} title="Website preview" src={url} style={{ width, height: height / scale, transform: `scale(${scale})`, transformOrigin: 'top left', marginLeft: Math.max(0, (box - width * scale) / 2) }} className="absolute left-0 top-0 max-w-none border-0" />
      {!ready && <p className="absolute inset-0 grid place-items-center bg-white text-sm text-stone-500 dark:bg-stone-900">Loading preview… The student website must be running.</p>}
    </div>
  </div>;
}
