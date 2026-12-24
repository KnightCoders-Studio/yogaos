'use client';
import { Toast } from '@yogaos/ui';

import Link from 'next/link';
import { Fragment, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  ArrowRight, BadgeCheck, Briefcase, CalendarCheck, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Clock, Flower2,
  GraduationCap, HeartPulse, Leaf, Mail, MapPin, MessageCircle, Monitor, Phone, ShieldCheck, ShoppingBag, Sparkles,
  Quote, Star, Sun, Users, Wind, type LucideIcon,
} from 'lucide-react';
import { getApiClient } from '@yogaos/api-client';
import { createDefaultWebsiteLanding, landingOrder, mergeLandingItems, type PublicStudioWebsitePayload, type PublicWebsiteBatchSummary, type PublicWebsiteTeacher, type WebsiteLanding, type WebsiteLandingBlockKey, type WebsiteLandingItem } from '@yogaos/contracts';
import { instituteRequest } from '../lib/institute-api';
import { useAcademyAccess } from './academy-access';
import { setSiteHeader, useSiteTheme } from '../lib/site-theme';

/**
 * Public home page of a studio. Its texts, photos, teachers, courses and section order come from
 * the owner's Website Builder; until something is published it shows the default content with the
 * first studio's live batches. Enquiry-only: visitors never sign up here.
 */

const API = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/v1').replace(/\/$/, '');
/** Backgrounds accept any owner-supplied address, so it is quoted; stock photos load in the size needed. */
const bg = (url: string, w = 1600) => (url ? { backgroundImage: `url(${JSON.stringify(url.startsWith('https://images.unsplash.com/') ? url.replace(/([?&]w=)\d+/, `$1${w}`) : url)})` } : undefined);
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

type Branch = { id: string; name: string; city: string | null; streetAddress?: string | null; phone?: string | null; email?: string | null };
type Studio = { name: string; slug: string; branches: Branch[] };
type Showcase = { studio: { name: string; slug: string; currency: string }; batches: PublicWebsiteBatchSummary[]; teachers: PublicWebsiteTeacher[] };
type Preview = { slug: string; name: string; currency: string; courses: { id: string; course: { id: string; name: string; kind: string; hours: number; feeMinor: number }; batch: { name: string; startDate: string; branch: { name: string } }; seats: number }[]; vacancies: { id: string; title: string; employmentType?: string | null; branch?: { name: string } }[] };

const SERVICE_ICONS: LucideIcon[] = [Users, Monitor, GraduationCap, Wind, Flower2, HeartPulse];
const WHY_ICONS: LucideIcon[] = [ShieldCheck, Leaf, Clock, HeartPulse, BadgeCheck, Sun];
const STEP_ICONS: LucideIcon[] = [MessageCircle, Phone, CalendarCheck, Star];
const iconAt = (icons: LucideIcon[], i: number) => icons[i % icons.length]!;
const NAV_LABELS: Partial<Record<WebsiteLandingBlockKey, string>> = { services: 'Services', classes: 'Classes', about: 'About', teachers: 'Teachers', courses: 'Courses', shop: 'Shop', gallery: 'Gallery' };
const shown = (items: WebsiteLandingItem[]) => items.filter((i) => i.visible);

function money(amount: number, currency: string) {
  try { return new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: amount % 1 ? 2 : 0 }).format(amount); } catch { return `${currency} ${amount}`; }
}
function waLink(phone: string) {
  let d = phone.replace(/\D/g, '');
  if (d.length === 10) d = `91${d}`;
  return `https://wa.me/${d}`;
}
function categoryLabel(b: PublicWebsiteBatchSummary) {
  return (b.customCategoryLabel || b.category || 'Yoga').replaceAll('_', ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}
function Heading({ kicker, title, text, center = true }: { kicker: string; title: string; text?: string; center?: boolean }) {
  if (!kicker && !title && !text) return null;
  return <div className={center ? 'mx-auto mb-10 max-w-2xl text-center' : 'mb-8'}>
    {kicker && <p className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[.25em] text-emerald-600 dark:text-emerald-400"><Sparkles size={14} />{kicker}</p>}
    {title && <h2 className="mt-3 font-serif text-3xl font-bold text-emerald-950 dark:text-white sm:text-4xl">{title}</h2>}
    {text && <p className="mt-3 whitespace-pre-line text-stone-600 dark:text-stone-400">{text}</p>}
  </div>;
}

type CourseCard = { id: string; title: string; tag: string; text: string; price: string; seats: number | null; imageUrl: string; href: string | null };
const startsAt = (c: Preview['courses'][number]) => `${c.batch.branch.name} · ${new Date(c.batch.startDate) > new Date() ? `starts ${new Date(c.batch.startDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : 'admissions open'}`;

async function fetchStudios(): Promise<Studio[]> {
  const res = await fetch(`${API}/public/studios`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Could not load studios');
  return (await res.json())?.data ?? [];
}

export function StudioLanding({ site, preview = false }: { site?: PublicStudioWebsitePayload; preview?: boolean }) {
  const [studios, setStudios] = useState<Studio[]>([]);
  const [showcase, setShowcase] = useState<Showcase | null>(null);
  const [previews, setPreviews] = useState<Preview[]>([]);
  const { ready, mobile } = useAcademyAccess();
  const studentSignedIn = ready && mobile && !preview;
  const [shopCat, setShopCat] = useState(''), [shopSearch, setShopSearch] = useState(''), [shopAll, setShopAll] = useState(false);
  const [slide, setSlide] = useState(0);
  const [interest, setInterest] = useState('Free trial class');
  const [galleryCat, setGalleryCat] = useState('All');
  const siteSlug = site?.studio.slug;
  const formRef = useRef<HTMLDivElement>(null);
  const plansRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // The server may be restarting when the page opens: keep trying for a while instead of staying empty.
    let timer: ReturnType<typeof setTimeout> | undefined, alive = true, tries = 0;
    const loadStudios = () => {
      fetchStudios().then((rows) => { if (alive) setStudios(rows); }).catch(() => { if (alive && ++tries < 6) timer = setTimeout(loadStudios, tries * 3000); });
    };
    loadStudios();
    instituteRequest<Preview[]>('/public/admissions/discover').then(setPreviews).catch(() => setPreviews([]));
    return () => { alive = false; clearTimeout(timer); };
  }, []);
  const findSlug = async () => {
    if (siteSlug) return siteSlug;
    if (studio) return studio.slug;
    const rows = await fetchStudios();
    setStudios(rows);
    return rows[0]?.slug ?? null;
  };
  const studio: Studio | null = siteSlug ? studios.find((s) => s.slug === siteSlug) ?? { name: site!.studio.name, slug: siteSlug, branches: [] } : studios[0] ?? null;
  useEffect(() => {
    if (!studio || siteSlug) return;
    fetch(`${API}/public/website/${studio.slug}/showcase`, { cache: 'no-store' }).then((r) => r.json()).then((j) => setShowcase(j?.data ?? null)).catch(() => setShowcase(null));
  }, [studio?.slug, siteSlug]);

  const brand = site?.config.branding.studioName || studio?.name || 'Our yoga studio';
  const landing: WebsiteLanding = useMemo(() => site?.config.landing ?? createDefaultWebsiteLanding(brand), [site, brand]);
  const order = landingOrder(landing).filter((key) => !landing.hidden.includes(key));
  const slides = shown(landing.hero.items);
  const slideIndex = slides.length ? slide % slides.length : 0;
  useEffect(() => {
    if (slides.length < 2) return;
    const t = setInterval(() => setSlide((s) => (s + 1) % slides.length), 6500);
    return () => clearInterval(t);
  }, [slides.length]);
  useSiteTheme(landing.theme);

  const own = site?.config.contact, social = site?.config.social;
  const branches = studio?.branches ?? [];
  const contact = {
    phone: own?.phone || branches.find((x) => x.phone)?.phone || null,
    whatsapp: own?.whatsapp || own?.phone || branches.find((x) => x.phone)?.phone || null,
    email: own?.email || branches.find((x) => x.email)?.email || null,
  };
  const batches = mergeLandingItems(landing.classes.items, site?.batches ?? showcase?.batches ?? []).flatMap(({ item, record }) => (item.visible && record ? [{ item, b: record }] : []));
  const teachers = mergeLandingItems(landing.teachers.items, site?.teachers ?? showcase?.teachers ?? []).filter(({ item }) => item.visible);
  const openings = siteSlug ? previews.filter((o) => o.slug === siteSlug) : previews;
  const jobs = openings.flatMap((o) => o.vacancies.map((v) => ({ o, v }))).slice(0, 6);
  const currency = site?.studio.currency ?? showcase?.studio.currency ?? 'INR';
  // A published site lists its courses (admission details added when a batch is open); before that, only open admissions show.
  const admissions = openings.flatMap((o) => o.courses.map((c) => ({ o, c })));
  const courses: CourseCard[] = site
    ? mergeLandingItems(landing.courses.items, site.courses ?? []).filter(({ item }) => item.visible).map(({ item, record }) => {
        const open = record && admissions.find(({ c }) => c.course.id === record.id);
        return {
          id: item.id,
          title: item.title || record?.name || 'Course',
          tag: record ? `${record.kind === 'YTTC' ? 'Teacher training' : 'Course'} · ${record.hours} hrs · ${record.durationDays} days` : '',
          text: item.text || (open ? startsAt(open.c) : ''),
          price: item.subtitle || (record ? money(record.feeMinor / 100, currency) : ''),
          seats: open ? open.c.seats : null,
          imageUrl: item.imageUrl || record?.imageUrl || '',
          href: open ? `/site/${open.o.slug}/apply/course/${open.c.id}` : null,
        };
      })
    : admissions.slice(0, 6).map(({ o, c }) => ({ id: c.id, title: c.course.name, tag: `${c.course.kind === 'YTTC' ? 'Teacher training' : 'Course'} · ${c.course.hours} hrs`, text: startsAt(c), price: money(c.course.feeMinor / 100, o.currency), seats: c.seats, imageUrl: '', href: `/site/${o.slug}/apply/course/${c.id}` }));
  const products = mergeLandingItems(landing.shop.items, site?.products ?? []).filter(({ item }) => item.visible);
  const productCats = [...new Set(products.flatMap(({ record }) => record?.category ?? []))].sort((a, b) => a.localeCompare(b));
  const productCat = productCats.includes(shopCat) ? shopCat : '';
  const productWords = shopSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shopItems = products.filter(({ item, record }) => (!productCat || record?.category === productCat) && productWords.every((w) => `${item.title} ${item.text} ${record?.name ?? ''} ${record?.category ?? ''} ${record?.description ?? ''}`.toLowerCase().includes(w)));
  const photos = shown(landing.gallery.items).filter((g) => g.imageUrl);
  const categories = ['All', ...new Set(photos.map((g) => g.subtitle).filter(Boolean))];
  const activeCat = categories.includes(galleryCat) ? galleryCat : 'All';
  const gallery = activeCat === 'All' ? photos : photos.filter((g) => g.subtitle === activeCat);
  const empty: Partial<Record<WebsiteLandingBlockKey, boolean>> = {
    services: !shown(landing.services.items).length, teachers: !teachers.length, courses: !courses.length && !jobs.length, shop: !products.length, gallery: !photos.length,
    reviews: !shown(landing.reviews.items).length, steps: !shown(landing.steps.items).length, faq: !shown(landing.faq.items).length,
  };
  const visible = order.filter((key) => !empty[key]);
  const linksKey = visible.filter((key) => NAV_LABELS[key]).join();
  const siteName = site ? brand : null, logoUrl = site?.config.branding.logoUrl ?? '';
  useEffect(() => {
    setSiteHeader({ name: siteName, logoUrl, links: [...linksKey.split(',').filter(Boolean).map((key): [string, string] => [NAV_LABELS[key as WebsiteLandingBlockKey]!, `#${key}`]), ['Contact', '#contact']] });
    return () => setSiteHeader(null);
  }, [siteName, logoUrl, linksKey]);
  const pick = (value: string) => { setInterest(value); formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); };
  const current = slides[slideIndex];
  const extraPages = site?.config.pages.filter((p) => !p.isSystem && p.visible && p.slug !== 'home') ?? [];

  const blocks: Record<WebsiteLandingBlockKey, () => ReactNode> = {
    services: () => (
    <section id="services" className="mx-auto max-w-7xl scroll-mt-20 px-5 py-20 sm:px-8">
      <Heading kicker={landing.services.kicker} title={landing.services.title} text={landing.services.text} />
      <div className="grid grid-cols-2 gap-3 sm:gap-6 lg:grid-cols-4">
        {shown(landing.services.items).map((s, i) => { const Icon = iconAt(SERVICE_ICONS, i); return <article key={s.id} className="group flex flex-col items-center rounded-2xl border border-emerald-100 bg-white p-3.5 text-center sm:rounded-3xl sm:p-6 shadow-sm transition hover:-translate-y-1 hover:shadow-xl hover:shadow-emerald-900/10 dark:border-stone-800 dark:bg-stone-900">
          <div className="relative">
            <div className="h-20 w-20 rounded-full sm:h-32 sm:w-32 bg-emerald-100 bg-cover bg-center ring-4 ring-emerald-50 transition group-hover:ring-emerald-200 dark:ring-stone-800" style={bg(s.imageUrl, 400)} />
            <span className="absolute -bottom-1 -right-1 flex h-8 w-8 items-center justify-center rounded-full bg-emerald-600 text-white shadow sm:-bottom-2 sm:right-0 sm:h-10 sm:w-10"><Icon size={16} /></span>
          </div>
          <h3 className="mt-4 text-sm font-bold leading-snug text-emerald-950 dark:text-white sm:mt-6 sm:text-lg">{s.title}</h3>
          <p className="mt-1.5 flex-1 text-xs leading-5 text-stone-600 dark:text-stone-400 sm:mt-2 sm:text-sm sm:leading-6">{s.text}</p>
          <button onClick={() => pick(s.title || 'Class timings & fees')} className="mt-3 inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold sm:mt-5 sm:gap-1.5 sm:px-5 sm:py-2 sm:text-sm text-emerald-700 transition group-hover:bg-emerald-600 group-hover:text-white dark:bg-emerald-950 dark:text-emerald-300">Enquire now <ArrowRight size={14} /></button>
        </article>; })}
      </div>
    </section>
    ),
    classes: () => (
    <section id="classes" className="scroll-mt-20 bg-emerald-950 py-20 text-white">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[.25em] text-lime-400"><Sparkles size={14} />{landing.classes.kicker}</p>
            <h2 className="mt-3 font-serif text-3xl font-bold sm:text-4xl">{landing.classes.title}</h2>
            <p className="mt-2 text-emerald-100/80">{landing.classes.text}</p>
          </div>
          {batches.length > 1 && <div className="flex gap-2">
            <button aria-label="Scroll left" onClick={() => plansRef.current?.scrollBy({ left: -360, behavior: 'smooth' })} className="flex h-10 w-10 items-center justify-center rounded-full border border-white/20 hover:bg-white/10"><ChevronLeft size={18} /></button>
            <button aria-label="Scroll right" onClick={() => plansRef.current?.scrollBy({ left: 360, behavior: 'smooth' })} className="flex h-10 w-10 items-center justify-center rounded-full border border-white/20 hover:bg-white/10"><ChevronRight size={18} /></button>
          </div>}
        </div>
        {batches.length ? <div ref={plansRef} className="-mx-5 flex snap-x snap-mandatory scroll-px-5 gap-4 overflow-x-auto px-5 pb-4 [scrollbar-width:thin] sm:-mx-8 sm:scroll-px-8 sm:gap-5 sm:px-8">
          {batches.map(({ item, b }) => {
            const pkgs = b.pricingPackages.slice(0, 3);
            const days = [...new Set(b.weeklySlots.map((s) => DAY[s.dayOfWeek]))].join(', ');
            const time = b.weeklySlots[0] ? `${b.weeklySlots[0].startTime}–${b.weeklySlots[0].endTime}` : null;
            return <article key={b.id} className={`flex shrink-0 snap-start flex-col rounded-3xl bg-white p-5 text-stone-800 shadow-xl sm:w-[340px] sm:p-6 dark:bg-stone-900 dark:text-stone-200 ${batches.length > 1 ? 'w-[88%]' : 'w-full'}`}>
              {item.imageUrl && <div className="-mx-5 -mt-5 mb-5 h-40 rounded-t-3xl bg-cover bg-center sm:-mx-6 sm:-mt-6" style={bg(item.imageUrl, 700)} />}
              <div className="flex items-center justify-between">
                <span className={`rounded-full px-3 py-1 text-xs font-bold ${b.deliveryMode === 'ONLINE' ? 'bg-sky-100 text-sky-800' : b.deliveryMode === 'HYBRID' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>{b.deliveryMode === 'OFFLINE' ? 'Studio' : b.deliveryMode === 'ONLINE' ? 'Online' : 'Studio + Online'}</span>
                <span className="text-xs font-semibold text-stone-500">{categoryLabel(b)}</span>
              </div>
              <h3 className="mt-4 text-xl font-bold text-emerald-950 dark:text-white">{item.title || b.name}</h3>
              {item.text && <p className="mt-2 whitespace-pre-line text-sm text-stone-600 dark:text-stone-400">{item.text}</p>}
              <ul className="mt-3 space-y-1.5 text-sm text-stone-600 dark:text-stone-400">
                {b.instructorName && <li className="flex items-center gap-2"><Star size={14} className="shrink-0 text-emerald-600" />With {b.instructorName}</li>}
                {days && <li className="flex items-center gap-2"><CalendarCheck size={14} className="shrink-0 text-emerald-600" />{days}{time ? ` · ${time}` : ''}</li>}
                <li className="flex items-center gap-2"><MapPin size={14} className="shrink-0 text-emerald-600" />{b.branchName}{b.branchCity ? `, ${b.branchCity}` : ''}</li>
                <li className="flex items-center gap-2"><Clock size={14} className="shrink-0 text-emerald-600" />{b.sessionDurationMins} min sessions</li>
              </ul>
              <div className="mt-4 flex-1 space-y-2 rounded-2xl bg-emerald-50/70 p-3 dark:bg-stone-800">
                {pkgs.length ? pkgs.map((p) => <div key={p.id} className="flex items-center justify-between gap-3 text-sm"><span className="min-w-0 break-words">{p.name}</span><span className="shrink-0 font-bold text-emerald-800 dark:text-emerald-300">{p.effectivePrice < p.price && <s className="mr-1.5 text-xs font-normal text-stone-400">{money(p.price, p.currency)}</s>}{money(p.effectivePrice, p.currency)}</span></div>)
                  : b.dropInPrice != null ? <div className="flex items-center justify-between text-sm"><span>Drop-in class</span><span className="font-bold text-emerald-800 dark:text-emerald-300">{money(b.dropInPrice, b.currency)}</span></div>
                    : <p className="text-sm text-stone-500">Enquire for current fees.</p>}
              </div>
              <div className="mt-5 grid grid-cols-3 gap-2 text-xs font-semibold">
                {contact.phone ? <a href={`tel:${contact.phone}`} className="flex flex-col items-center gap-1 rounded-xl border border-stone-200 py-2 hover:bg-stone-50 dark:border-stone-700 dark:hover:bg-stone-800"><Phone size={15} />Call</a> : <Link href={`/site/${studio?.slug}/classes/${b.id}`} className="flex flex-col items-center gap-1 rounded-xl border border-stone-200 py-2 hover:bg-stone-50 dark:border-stone-700 dark:hover:bg-stone-800"><ArrowRight size={15} />Details</Link>}
                {contact.phone ? <a href={waLink(contact.whatsapp ?? contact.phone)} target="_blank" rel="noreferrer" className="flex flex-col items-center gap-1 rounded-xl border border-stone-200 py-2 text-emerald-700 hover:bg-emerald-50 dark:border-stone-700 dark:text-emerald-300 dark:hover:bg-stone-800"><MessageCircle size={15} />WhatsApp</a> : <Link href={`/book/${studio?.slug}`} className="flex flex-col items-center gap-1 rounded-xl border border-stone-200 py-2 hover:bg-stone-50 dark:border-stone-700 dark:hover:bg-stone-800"><CalendarCheck size={15} />Free trial</Link>}
                <button onClick={() => pick(`Class: ${b.name}`)} className="flex flex-col items-center gap-1 rounded-xl bg-emerald-600 py-2 text-white hover:bg-emerald-700"><Mail size={15} />Enquire</button>
              </div>
            </article>;
          })}
        </div> : <div className="rounded-3xl border border-dashed border-white/25 p-10 text-center">
          <Leaf className="mx-auto text-lime-400" size={32} />
          <p className="mt-4 text-lg font-semibold">New batches are being scheduled</p>
          <p className="mt-1 text-sm text-emerald-100/80">Send an enquiry and we&apos;ll share the latest timings and fees with you.</p>
          <button onClick={() => pick('Class timings & fees')} className="mt-6 inline-flex items-center gap-2 rounded-full bg-lime-400 px-6 py-3 text-sm font-bold text-[rgb(var(--site-main-950,5_46_22))] hover:bg-lime-300">Ask for timings <ArrowRight size={16} /></button>
        </div>}
      </div>
    </section>
    ),
    about: () => (
    <section id="about" className="mx-auto grid max-w-7xl scroll-mt-20 items-center gap-12 px-5 py-20 sm:px-8 lg:grid-cols-2">
      <div className="relative">
        <div className="aspect-[4/5] rounded-[2.5rem] bg-emerald-100 bg-cover bg-center shadow-2xl" style={bg(landing.about.imageUrl, 900)} />
        <div className="absolute -bottom-6 -right-2 rounded-3xl bg-white p-5 shadow-xl sm:right-6 dark:bg-stone-900">
          <p className="font-serif text-3xl font-bold text-emerald-700 dark:text-emerald-400">{teachers.length || '★'}</p>
          <p className="text-xs font-semibold uppercase tracking-wider text-stone-500">{teachers.length ? (teachers.length === 1 ? 'Expert teacher' : 'Expert teachers') : 'Certified teachers'}</p>
        </div>
      </div>
      <div>
        <Heading center={false} kicker={landing.about.kicker} title={landing.about.title} />
        <p className="whitespace-pre-line leading-8 text-stone-600 dark:text-stone-400">{landing.about.text}</p>
        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          {shown(landing.about.items).map((w, i) => { const Icon = iconAt(WHY_ICONS, i); return <div key={w.id} className="flex gap-3 rounded-2xl border border-emerald-100 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white"><Icon size={18} /></span>
            <div><h3 className="font-bold text-emerald-950 dark:text-white">{w.title}</h3><p className="mt-1 text-sm text-stone-600 dark:text-stone-400">{w.text}</p></div>
          </div>; })}
        </div>
      </div>
    </section>
    ),
    teachers: () => (
    <section id="teachers" className="scroll-mt-20 bg-white py-20 dark:bg-stone-900/40">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <Heading kicker={landing.teachers.kicker} title={landing.teachers.title} text={landing.teachers.text} />
        <div className="flex flex-wrap justify-center gap-4 sm:gap-6">
          {teachers.map(({ item, record }) => {
            const name = item.title || record?.displayName || 'Teacher';
            return <div key={item.id} className="w-full rounded-3xl border border-emerald-100 bg-[#f7faf6] p-6 text-center sm:w-64 dark:border-stone-800 dark:bg-stone-900">
              {item.imageUrl ? <div role="img" aria-label={name} className="mx-auto h-32 w-32 rounded-full bg-emerald-100 bg-cover bg-center ring-4 ring-emerald-100 dark:ring-stone-800" style={bg(item.imageUrl, 400)} />
                : <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-gradient-to-br from-emerald-500 to-emerald-800 font-serif text-2xl font-bold text-white">{name.slice(0, 1).toUpperCase()}</div>}
              <h3 className="mt-4 font-bold text-emerald-950 dark:text-white">{name}</h3>
              {item.subtitle && <p className="mt-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">{item.subtitle}</p>}
              <p className="mt-1.5 line-clamp-4 whitespace-pre-line text-sm text-stone-600 dark:text-stone-400">{item.text || record?.bio || (record?.teachingStyles.length ? record.teachingStyles.join(' · ') : item.subtitle ? '' : 'Yoga teacher')}</p>
            </div>;
          })}
        </div>
      </div>
    </section>
    ),
    courses: () => (
    <section id="courses" className="mx-auto max-w-7xl scroll-mt-20 px-5 py-14 sm:px-8 sm:py-20">
      <Heading kicker={landing.courses.kicker} title={landing.courses.title} text={landing.courses.text} />
      <div className="grid gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3">
        {courses.map((c) => <article key={c.id} className="flex min-w-0 flex-col overflow-hidden rounded-3xl border border-emerald-100 bg-white p-5 shadow-sm sm:p-6 dark:border-stone-800 dark:bg-stone-900">
          {c.imageUrl && <div className="-mx-5 -mt-5 mb-4 aspect-[16/9] bg-cover bg-center sm:-mx-6 sm:-mt-6 sm:mb-5" style={bg(c.imageUrl, 700)} />}
          {c.tag && <span className="w-fit rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">{c.tag}</span>}
          <h3 className="mt-3 break-words text-lg font-bold text-emerald-950 sm:text-xl dark:text-white">{c.title}</h3>
          {c.text && <p className="mt-2 whitespace-pre-line text-sm text-stone-600 dark:text-stone-400">{c.text}</p>}
          <p className="mt-auto pt-3 text-lg font-bold text-emerald-800 dark:text-emerald-300">{c.price}{c.seats !== null && <span className="text-xs font-normal text-stone-500"> · {c.seats > 0 ? `${c.seats} seats left` : 'Full, next batch soon'}</span>}</p>
          {c.href ? <Link href={c.href} className="mt-4 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700">Enquire about admission <ArrowRight size={15} /></Link>
            : <button type="button" onClick={() => pick(`Course: ${c.title}`)} className="mt-4 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700">Enquire about this course <ArrowRight size={15} /></button>}
        </article>)}
        {jobs.map(({ o, v }) => <article key={v.id} className="flex min-w-0 flex-col rounded-3xl bg-gradient-to-br from-emerald-700 to-emerald-900 p-5 text-white sm:p-6">
          <Briefcase size={22} className="text-lime-300" />
          <h3 className="mt-4 text-xl font-bold">{v.title}</h3>
          <p className="mt-2 flex-1 text-sm text-emerald-100/85">{o.name}{v.branch?.name ? ` · ${v.branch.name}` : ''} · {v.employmentType?.replaceAll('_', ' ').toLowerCase() || 'teaching role'}</p>
          <Link href={`/site/${o.slug}/apply/teacher/${v.id}`} className="mt-5 inline-flex items-center justify-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-emerald-900 hover:bg-lime-100">Apply with an enquiry <ArrowRight size={15} /></Link>
        </article>)}
      </div>
    </section>
    ),
    shop: () => (
    <section id="shop" className="mx-auto max-w-7xl scroll-mt-20 px-5 py-20 sm:px-8">
      <Heading kicker={landing.shop.kicker} title={landing.shop.title} text={landing.shop.text} />
      {(productCats.length > 1 || products.length > 8) && <div className="mb-8 flex flex-col items-center gap-4">
        {products.length > 8 && <input type="search" aria-label="Search products" placeholder="Search products" value={shopSearch} onChange={(e) => setShopSearch(e.target.value)} className="w-full max-w-sm rounded-full border border-emerald-200 bg-white px-5 py-2.5 text-sm text-stone-900 outline-none focus:border-emerald-600 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100" />}
        {productCats.length > 1 && <div className="flex flex-wrap justify-center gap-2">{['', ...productCats].map((c) => <button key={c} type="button" aria-pressed={productCat === c} onClick={() => setShopCat(c)} className={`rounded-full px-4 py-1.5 text-sm font-semibold transition ${productCat === c ? 'bg-emerald-600 text-white' : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:bg-stone-800 dark:text-emerald-200'}`}>{c || 'All'}</button>)}</div>}
      </div>}
      {!shopItems.length && <p className="text-center text-sm text-stone-600 dark:text-stone-400">No products match your search.</p>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
        {(shopAll ? shopItems : shopItems.slice(0, 8)).map(({ item, record }) => {
          const name = item.title || record?.name || 'Product', image = item.imageUrl || record?.imageUrl || '', soldOut = record ? !record.inStock : false;
          return <article key={item.id} className="flex flex-col overflow-hidden rounded-md bg-white shadow-sm ring-1 ring-stone-200/70 transition hover:shadow-md dark:bg-stone-900 dark:ring-stone-800">
            <div className="relative grid aspect-[4/3] place-items-center bg-stone-100 text-stone-400 dark:bg-stone-800">{image ? <img src={image} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-contain p-2.5" /> : <ShoppingBag size={36} aria-hidden />}{soldOut && <span className="absolute left-2 top-2 rounded bg-stone-900/80 px-2 py-0.5 text-xs font-semibold text-white">Out of stock</span>}</div>
            <div className="flex flex-1 flex-col p-3 text-center">
              <p className="text-base font-semibold text-emerald-600 dark:text-emerald-400">{item.subtitle || (record ? money(record.priceMinor / 100, currency) : '')}</p>
              <h3 className="mt-0.5 text-sm text-stone-700 dark:text-stone-200">{name}</h3>
              <div className="flex-1"><p className="mt-1 line-clamp-1 text-xs text-stone-500 dark:text-stone-400">{item.text || record?.description}</p></div>
              {record && !soldOut ? <><Link href={studentSignedIn ? `/shop?add=${record.id}` : `/login?next=${encodeURIComponent(`/shop?add=${record.id}`)}`} className="mt-3 inline-flex min-h-[40px] items-center justify-center rounded border border-emerald-600 px-2 text-sm font-medium text-emerald-700 transition hover:bg-emerald-600 hover:text-white dark:text-emerald-300">Add to Cart</Link>
                {!studentSignedIn && <button type="button" onClick={() => pick(`Product: ${name}`)} className="mt-2 text-xs font-semibold text-emerald-700 underline dark:text-emerald-300">Not a student? Enquire</button>}</>
                : <button type="button" onClick={() => pick(`Product: ${name}`)} className="mt-3 inline-flex min-h-[40px] items-center justify-center rounded border border-emerald-600 px-2 text-sm font-medium text-emerald-700 transition hover:bg-emerald-600 hover:text-white dark:text-emerald-300">Enquire</button>}
            </div>
          </article>;
        })}
      </div>
      {!shopAll && shopItems.length > 8 && <div className="mt-8 text-center"><button type="button" onClick={() => setShopAll(true)} className="rounded-full border border-emerald-600 px-6 py-2.5 text-sm font-semibold text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-stone-800">Show all {shopItems.length} products</button></div>}
    </section>
    ),
    gallery: () => (
    <section id="gallery" className="bg-white py-20 dark:bg-stone-900/40">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <Heading kicker={landing.gallery.kicker} title={landing.gallery.title} text={landing.gallery.text} />
        {categories.length > 2 && <div className="mb-8 flex flex-wrap justify-center gap-2">
          {categories.map((c) => <button key={c} onClick={() => setGalleryCat(c)} className={`rounded-full px-4 py-1.5 text-sm font-semibold transition ${activeCat === c ? 'bg-emerald-600 text-white' : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:bg-stone-800 dark:text-stone-300'}`}>{c}</button>)}
        </div>}
        <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-4">
          {gallery.map((g, i) => <div key={g.id} className={`overflow-hidden rounded-2xl bg-emerald-100 ${activeCat === 'All' && gallery.length > 7 && (i === 0 || i === 5) ? 'md:col-span-2 md:row-span-2' : ''}`}>
            <div className="aspect-square h-full w-full bg-cover bg-center transition duration-500 hover:scale-105" style={bg(g.imageUrl, 800)} role="img" aria-label={g.title || `${g.subtitle || 'Studio'} photo`} />
          </div>)}
        </div>
      </div>
    </section>
    ),
    reviews: () => (
    <section id="reviews" className="mx-auto max-w-7xl scroll-mt-20 px-5 py-20 sm:px-8">
      <Heading kicker={landing.reviews.kicker} title={landing.reviews.title} text={landing.reviews.text} />
      <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {shown(landing.reviews.items).map((r) => <figure key={r.id} className="flex flex-col rounded-3xl border border-emerald-100 bg-white p-6 dark:border-stone-800 dark:bg-stone-900">
          <Quote size={22} className="text-emerald-500" aria-hidden />
          <blockquote className="mt-3 flex-1 whitespace-pre-line text-sm leading-7 text-stone-600 dark:text-stone-300">{r.text}</blockquote>
          <figcaption className="mt-5 flex items-center gap-3">{r.imageUrl && <span className="h-11 w-11 rounded-full bg-cover bg-center" style={bg(r.imageUrl, 120)} />}<span><strong className="block text-sm text-emerald-950 dark:text-white">{r.title}</strong>{r.subtitle && <span className="text-xs text-stone-500">{r.subtitle}</span>}</span></figcaption>
        </figure>)}
      </div>
    </section>
    ),
    steps: () => (
    <section id="steps" className="mx-auto max-w-7xl px-5 py-20 sm:px-8">
      <Heading kicker={landing.steps.kicker} title={landing.steps.title} text={landing.steps.text} />
      <div className="grid gap-6 md:grid-cols-3">
        {shown(landing.steps.items).map((s, i) => { const Icon = iconAt(STEP_ICONS, i); return <div key={s.id} className="relative rounded-3xl border border-emerald-100 bg-white p-7 dark:border-stone-800 dark:bg-stone-900">
          <span className="absolute right-6 top-5 font-serif text-5xl font-bold text-emerald-100 dark:text-stone-800">0{i + 1}</span>
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-600 text-white"><Icon size={20} /></span>
          <h3 className="mt-5 text-lg font-bold text-emerald-950 dark:text-white">{s.title}</h3>
          <p className="mt-2 text-sm text-stone-600 dark:text-stone-400">{s.text}</p>
        </div>; })}
      </div>
    </section>
    ),
    faq: () => (
    <section id="faq" className="mx-auto max-w-3xl scroll-mt-20 px-5 py-20 sm:px-8">
      <Heading kicker={landing.faq.kicker} title={landing.faq.title} text={landing.faq.text} />
      <div className="space-y-3">
        {shown(landing.faq.items).map((q) => <details key={q.id} className="group rounded-2xl border border-emerald-100 bg-white px-5 py-4 dark:border-stone-800 dark:bg-stone-900">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-semibold text-emerald-950 dark:text-white">{q.title}<ChevronDown size={18} className="shrink-0 transition group-open:rotate-180" aria-hidden /></summary>
          <p className="mt-3 whitespace-pre-line text-sm leading-7 text-stone-600 dark:text-stone-400">{q.text}</p>
        </details>)}
      </div>
    </section>
    ),
    cta: () => (
    <section id="cta" className="mx-auto max-w-7xl px-5 py-10 sm:px-8">
      <div className="relative overflow-hidden rounded-[2.5rem] bg-gradient-to-r from-emerald-700 via-emerald-600 to-lime-600 p-10 text-white sm:p-14">
        <Sun className="absolute -right-10 -top-10 text-white/10" size={220} />
        <h2 className="max-w-xl font-serif text-3xl font-bold sm:text-4xl">{landing.cta.title}</h2>
        <p className="mt-3 max-w-xl text-emerald-50">{landing.cta.text}</p>
        <div className="mt-7 flex flex-wrap gap-3">
          {studio && <Link href={`/book/${studio.slug}`} className="inline-flex items-center gap-2 rounded-full bg-lime-300 px-6 py-3 text-sm font-bold text-[rgb(var(--site-main-950,5_46_22))] hover:bg-lime-200">Book free trial <ArrowRight size={16} /></Link>}
          <button onClick={() => pick('Free trial class')} className="inline-flex items-center gap-2 rounded-full border border-white/50 px-6 py-3 text-sm font-semibold hover:bg-white/10">Request a call back</button>
        </div>
      </div>
    </section>
    ),
  };

  return <div className="bg-[#f7faf6] text-stone-800 dark:bg-stone-950 dark:text-stone-200">
    {/* Hero slider */}
    <section className="relative h-[560px] overflow-hidden sm:h-[620px]" aria-roledescription="carousel">
      {slides.map((s, i) => <div key={s.id} className={`absolute inset-0 transition-opacity duration-1000 ${i === slideIndex ? 'opacity-100' : 'opacity-0'}`} aria-hidden={i !== slideIndex}>
        <div className="absolute inset-0 bg-emerald-900 bg-cover bg-center" style={bg(s.imageUrl)} />
        <div className="absolute inset-0 bg-gradient-to-r from-emerald-950/90 via-emerald-900/70 to-emerald-900/10" />
      </div>)}
      <div className="relative mx-auto flex h-full max-w-7xl flex-col justify-center px-5 pb-24 sm:px-8 md:px-20">
        {current?.subtitle && <p className="inline-flex w-fit items-center gap-2 rounded-full border border-white/25 bg-white/10 px-3 py-1 text-xs font-semibold uppercase tracking-widest text-emerald-100 backdrop-blur"><Flower2 size={14} />{current.subtitle}</p>}
        <h1 key={slideIndex} className="mt-5 max-w-2xl whitespace-pre-line font-serif text-4xl font-bold leading-tight text-white sm:text-6xl">{current?.title || brand}</h1>
        <p className="mt-5 max-w-xl text-base text-emerald-50/90 sm:text-lg">{current?.text}</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <button onClick={() => pick('Free trial class')} className="inline-flex items-center gap-2 rounded-full bg-lime-400 px-6 py-3 text-sm font-bold text-[rgb(var(--site-main-950,5_46_22))] shadow-lg shadow-black/20 transition hover:bg-lime-300">Book a free trial <ArrowRight size={16} /></button>
          <a href="#classes" className="inline-flex items-center gap-2 rounded-full border border-white/40 px-6 py-3 text-sm font-semibold text-white backdrop-blur transition hover:bg-white/10">View classes</a>
        </div>
      </div>
      {slides.length > 1 && <>
        <button aria-label="Previous slide" onClick={() => setSlide((slideIndex + slides.length - 1) % slides.length)} className="absolute left-3 top-1/2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur hover:bg-white/30 md:flex"><ChevronLeft /></button>
        <button aria-label="Next slide" onClick={() => setSlide((slideIndex + 1) % slides.length)} className="absolute right-3 top-1/2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur hover:bg-white/30 md:flex"><ChevronRight /></button>
        <div className="absolute bottom-28 left-1/2 flex -translate-x-1/2 gap-2">{slides.map((s, i) => <button key={s.id} aria-label={`Slide ${i + 1}`} onClick={() => setSlide(i)} className={`h-2 rounded-full transition-all ${i === slideIndex ? 'w-8 bg-lime-400' : 'w-2 bg-white/50'}`} />)}</div>
      </>}
    </section>

    {/* Quick enquiry */}
    <div ref={formRef} id="enquire" className="relative z-10 mx-auto -mt-20 max-w-6xl scroll-mt-28 px-4">
      <QuickEnquiry preview={preview} findSlug={findSlug} brand={brand} interest={interest} setInterest={setInterest} />
    </div>

    {visible.map((key) => <Fragment key={key}>{blocks[key]()}</Fragment>)}

    {/* Footer */}
    <footer id="contact" className="scroll-mt-20 bg-emerald-950 text-emerald-100/85">
      <div className="mx-auto grid max-w-7xl gap-10 px-5 py-14 sm:px-8 md:grid-cols-4">
        <div className="md:col-span-2">
          <p className="flex items-center gap-2 font-serif text-2xl font-bold text-white">{logoUrl ? <img src={logoUrl} alt="" className="h-9 w-9 rounded-lg object-cover" /> : <Flower2 className="text-lime-400" />}{brand}</p>
          <p className="mt-4 max-w-md text-sm leading-7">{site?.config.branding.tagline || 'Yoga classes, meditation and teacher training for every level, at our studio and online.'}</p>
          {social && <div className="mt-5 flex flex-wrap gap-2">{([['Instagram', social.instagram], ['Facebook', social.facebook], ['YouTube', social.youtube], ['LinkedIn', social.linkedin], ['Website', social.website]] as const).filter(([, url]) => url).map(([label, url]) => <a key={label} href={url} target="_blank" rel="noreferrer" className="rounded-full border border-white/15 px-3 py-1 text-xs hover:bg-white/10">{label}</a>)}</div>}
          {!site && studios.length > 1 && <div className="mt-5 flex flex-wrap gap-2">{studios.slice(1, 7).map((s) => <Link key={s.slug} href={`/site/${s.slug}`} className="rounded-full border border-white/15 px-3 py-1 text-xs hover:bg-white/10">{s.name}</Link>)}</div>}
        </div>
        <div>
          <h3 className="font-bold text-white">Quick links</h3>
          <ul className="mt-4 space-y-2 text-sm">
            {[...visible.filter((key) => NAV_LABELS[key]).map((key) => [NAV_LABELS[key]!, `#${key}`] as const), ['Send an enquiry', '#enquire'] as const].map(([l, h]) => <li key={h}><a href={h} className="hover:text-lime-300">{l}</a></li>)}
            {!site && studio && <li><Link href={`/site/${studio.slug}`} className="hover:text-lime-300">Courses & careers</Link></li>}
            {extraPages.map((p) => <li key={p.id}><Link href={`/site/${siteSlug}/${p.slug}`} className="hover:text-lime-300">{p.title}</Link></li>)}
          </ul>
        </div>
        <div>
          <h3 className="font-bold text-white">Contact us</h3>
          <ul className="mt-4 space-y-3 text-sm">
            {contact.phone && <li><a href={`tel:${contact.phone}`} className="flex items-center gap-2 hover:text-lime-300"><Phone size={15} />{contact.phone}</a></li>}
            {contact.email && <li><a href={`mailto:${contact.email}`} className="flex items-center gap-2 hover:text-lime-300"><Mail size={15} />{contact.email}</a></li>}
            {own?.hours && <li className="flex gap-2"><Clock size={15} className="mt-0.5 shrink-0" />{own.hours}</li>}
            {own?.address && <li className="flex gap-2"><MapPin size={15} className="mt-0.5 shrink-0" />{own.mapUrl ? <a href={own.mapUrl} target="_blank" rel="noreferrer" className="hover:text-lime-300">{own.address}</a> : own.address}</li>}
            {!own?.address && branches.slice(0, 3).map((b) => <li key={b.id} className="flex gap-2"><MapPin size={15} className="mt-0.5 shrink-0" /><span>{b.name}{b.streetAddress ? `, ${b.streetAddress}` : ''}{b.city ? `, ${b.city}` : ''}</span></li>)}
            {!contact.phone && !contact.email && !own?.address && !branches.length && <li><a href="#enquire" className="hover:text-lime-300">Send us an enquiry and we&apos;ll call you back.</a></li>}
          </ul>
        </div>
      </div>
      <div className="border-t border-white/10 py-5 text-center text-xs text-emerald-100/60">© {new Date().getFullYear()} {brand}. All rights reserved.</div>
    </footer>

    {/* Floating contact buttons */}
    <div className="fixed bottom-5 right-4 z-30 flex flex-col gap-3">
      {contact.whatsapp && <a href={waLink(contact.whatsapp)} target="_blank" rel="noreferrer" aria-label="Chat on WhatsApp" className="flex h-12 w-12 items-center justify-center rounded-full bg-[#25D366] text-white shadow-lg transition hover:scale-110"><MessageCircle size={22} /></a>}
      {contact.phone && <a href={`tel:${contact.phone}`} aria-label="Call us" className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-600 text-white shadow-lg transition hover:scale-110"><Phone size={20} /></a>}
      <button onClick={() => pick('Free trial class')} aria-label="Send an enquiry" className="flex h-12 w-12 items-center justify-center rounded-full bg-lime-400 text-[rgb(var(--site-main-950,5_46_22))] shadow-lg transition hover:scale-110"><Mail size={20} /></button>
    </div>
  </div>;
}

const INTERESTS = ['Free trial class', 'Group studio classes', 'Online live classes', 'Teacher training (YTTC)', 'Meditation & breathwork', 'Class timings & fees', 'Teaching job'];

function QuickEnquiry({ preview, findSlug, brand, interest, setInterest }: { preview: boolean; findSlug: () => Promise<string | null>; brand: string; interest: string; setInterest: (v: string) => void }) {
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const options = INTERESTS.includes(interest) ? INTERESTS : [interest, ...INTERESTS];

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (preview) { setError('This is a preview. Enquiries work on the live website.'); return; }
    if (fullName.trim().length < 2) { setError('Please enter your name.'); return; }
    if (phone.replace(/\D/g, '').length < 10) { setError('Please enter a valid mobile number.'); return; }
    setBusy(true); setError('');
    try {
      const slug = await findSlug().catch(() => { throw new Error('Could not reach the studio right now. Please try again in a moment.'); });
      if (!slug) { setError('Enquiries open once the studio is set up.'); return; }
      await getApiClient().submitPublicWebsiteInquiry(slug, { fullName: fullName.trim(), phone: phone.trim(), email: email.trim() || undefined, interestedProgram: interest, notes: `Home page enquiry · ${interest}`, branchId: '' });
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send. Please try again.');
    } finally { setBusy(false); }
  }

  const field = 'w-full rounded-xl border border-stone-200 bg-stone-50 px-4 py-3 text-sm text-stone-900 placeholder:text-stone-400 focus:border-emerald-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-100';
  return <div className="rounded-3xl border border-emerald-100 bg-white p-6 shadow-2xl shadow-emerald-950/15 dark:border-stone-800 dark:bg-stone-900 sm:p-8">
    {done ? <div className="flex flex-col items-center py-4 text-center">
      <CheckCircle2 className="text-emerald-600" size={44} />
      <h2 className="mt-3 text-xl font-bold text-emerald-950 dark:text-white">Thank you, {fullName.split(' ')[0]}!</h2>
      <p className="mt-1 text-sm text-stone-600 dark:text-stone-400">{brand} has your enquiry and will call you back soon.</p>
      <button onClick={() => { setDone(false); setFullName(''); setPhone(''); setEmail(''); }} className="mt-4 text-sm font-semibold text-emerald-700 underline underline-offset-4 dark:text-emerald-300">Send another enquiry</button>
    </div> : <form onSubmit={submit} noValidate>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-2">
        <div><h2 className="font-serif text-2xl font-bold text-emerald-950 dark:text-white">Book a free trial or ask a question</h2><p className="mt-1 text-sm text-stone-500">No account needed. We&apos;ll call you back.</p></div>
      </div>
      <div className="grid gap-3 md:grid-cols-[1fr_1fr_1fr_1fr_auto]">
        <label className="sr-only" htmlFor="qe-name">Your name</label>
        <input id="qe-name" className={field} placeholder="Your name *" value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="name" />
        <label className="sr-only" htmlFor="qe-phone">Mobile number</label>
        <input id="qe-phone" className={field} placeholder="Mobile number *" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" />
        <label className="sr-only" htmlFor="qe-email">Email (optional)</label>
        <input id="qe-email" className={field} placeholder="Email (optional)" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        <label className="sr-only" htmlFor="qe-interest">Interested in</label>
        <select id="qe-interest" className={field} value={interest} onChange={(e) => setInterest(e.target.value)}>{options.map((o) => <option key={o}>{o}</option>)}</select>
        <button disabled={busy} className="rounded-xl bg-emerald-600 px-7 py-3 text-sm font-bold uppercase tracking-wide text-white shadow-lg shadow-emerald-600/30 transition hover:bg-emerald-700 disabled:opacity-60">{busy ? 'Sending…' : 'Book now'}</button>
      </div>
      {error && <Toast variant="error" onClose={() => setError('')}>{error}</Toast>}
      <p className="mt-3 flex items-center gap-1.5 text-xs text-stone-500"><ShieldCheck size={14} className="text-emerald-600" />Your details are only shared with the studio.</p>
    </form>}
  </div>;
}
