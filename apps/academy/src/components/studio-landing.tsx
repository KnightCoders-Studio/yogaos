'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowRight, Briefcase, CalendarCheck, CheckCircle2, ChevronLeft, ChevronRight, Clock, Flower2,
  GraduationCap, HeartPulse, Leaf, Mail, MapPin, MessageCircle, Monitor, Phone, ShieldCheck, Sparkles,
  Star, Sun, Users, Wind,
} from 'lucide-react';
import { getApiClient } from '@yogaos/api-client';
import type { PublicWebsiteBatchSummary, PublicWebsiteTeacher } from '@yogaos/contracts';
import { instituteRequest } from '../lib/institute-api';

/**
 * Default public home page of the academy (shown until a studio publishes its own website).
 * One studio's site, enquiry-only: hero slider, quick enquiry form, services, live class
 * plans from real batches, courses & teaching roles, about, gallery, footer with contacts.
 */

const API = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/v1').replace(/\/$/, '');
const img = (id: string, w = 1600) => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=${w}&q=70`;
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

type Branch = { id: string; name: string; city: string | null; streetAddress?: string | null; phone?: string | null; email?: string | null };
type Studio = { name: string; slug: string; branches: Branch[] };
type Showcase = { studio: { name: string; slug: string; currency: string }; batches: PublicWebsiteBatchSummary[]; teachers: PublicWebsiteTeacher[] };
type Preview = { slug: string; name: string; currency: string; courses: { id: string; course: { name: string; kind: string; hours: number; feeMinor: number }; batch: { name: string; startDate: string; branch: { name: string } }; seats: number }[]; vacancies: { id: string; title: string; employmentType?: string | null; branch?: { name: string } }[] };

const SLIDES = [
  { kicker: 'Studio & online classes', title: 'Find your calm,\none breath at a time', text: 'Guided yoga for every body and every level, from your very first class to a daily practice.', photo: '1544367567-0f2fcb009e0b' },
  { kicker: 'Meditation & pranayama', title: 'A quieter mind\nstarts here', text: 'Short, guided sessions that help you breathe better, sleep better and handle stress.', photo: '1506126613408-eca07ce68773' },
  { kicker: 'Teacher training', title: 'Turn your practice\ninto a calling', text: 'Certified teacher training programs with experienced mentors and hands-on teaching.', photo: '1575052814086-f385e2e2ad1b' },
];

const SERVICES = [
  { title: 'Group studio classes', text: 'Small batches at our studio with personal attention and alignment help.', icon: Users, photo: '1545205597-3d9d02c29597', interest: 'Group studio classes' },
  { title: 'Online live classes', text: 'Join live from home with a real teacher who sees you and corrects you.', icon: Monitor, photo: '1599901860904-17e6ed7083a0', interest: 'Online live classes' },
  { title: 'Teacher training (YTTC)', text: 'Certified programs that prepare you to teach with confidence.', icon: GraduationCap, photo: '1552196563-55cd4e45efb3', interest: 'Teacher training (YTTC)' },
  { title: 'Meditation & breathwork', text: 'Pranayama and meditation for focus, calm and better sleep.', icon: Wind, photo: '1510894347713-fc3ed6fdf539', interest: 'Meditation & breathwork' },
];

const WHY = [
  { title: 'Experienced teachers', text: 'Trained, certified instructors who adapt every pose to your body.', icon: ShieldCheck },
  { title: 'Every level welcome', text: 'Beginners, regulars and advanced students each get the right pace.', icon: Leaf },
  { title: 'Flexible timings', text: 'Morning and evening batches, at the studio or online.', icon: Clock },
  { title: 'Health first', text: 'Gentle options for back pain, stress, pregnancy and recovery.', icon: HeartPulse },
];

const GALLERY = [
  { cat: 'Studio', photo: '1588286840104-8957b019727f' },
  { cat: 'Studio', photo: '1518611012118-696072aa579a' },
  { cat: 'Outdoor', photo: '1508672019048-805c876b67e2' },
  { cat: 'Meditation', photo: '1536623975707-c4b3b2af565d' },
  { cat: 'Outdoor', photo: '1524863479829-916d8e77f114' },
  { cat: 'Home practice', photo: '1593811167562-9cef47bfc4d7' },
  { cat: 'Meditation', photo: '1603988363607-e1e4a66962c6' },
  { cat: 'Home practice', photo: '1574680096145-d05b474e2155' },
];

const STEPS = [
  { title: 'Send an enquiry', text: 'Leave your name and number. It takes less than a minute.', icon: MessageCircle },
  { title: 'We call you back', text: 'Our team helps you pick the right class, batch and timing.', icon: Phone },
  { title: 'Try a free class', text: 'Experience a session before you decide. No pressure.', icon: CalendarCheck },
];

function money(amount: number, currency: string) {
  try { return new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount); } catch { return `${currency} ${amount}`; }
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
  return <div className={center ? 'mx-auto mb-10 max-w-2xl text-center' : 'mb-8'}>
    <p className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[.25em] text-emerald-600 dark:text-emerald-400"><Sparkles size={14} />{kicker}</p>
    <h2 className="mt-3 font-serif text-3xl font-bold text-emerald-950 dark:text-white sm:text-4xl">{title}</h2>
    {text && <p className="mt-3 text-stone-600 dark:text-stone-400">{text}</p>}
  </div>;
}

export function StudioLanding() {
  const [studios, setStudios] = useState<Studio[]>([]);
  const [showcase, setShowcase] = useState<Showcase | null>(null);
  const [previews, setPreviews] = useState<Preview[]>([]);
  const [slide, setSlide] = useState(0);
  const [interest, setInterest] = useState('Free trial class');
  const [galleryCat, setGalleryCat] = useState('All');
  const formRef = useRef<HTMLDivElement>(null);
  const plansRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch(`${API}/public/studios`, { cache: 'no-store' }).then((r) => r.json()).then((j) => setStudios(j?.data ?? [])).catch(() => setStudios([]));
    instituteRequest<Preview[]>('/public/admissions/discover').then(setPreviews).catch(() => setPreviews([]));
  }, []);
  const studio = studios[0] ?? null;
  useEffect(() => {
    if (!studio) return;
    fetch(`${API}/public/website/${studio.slug}/showcase`, { cache: 'no-store' }).then((r) => r.json()).then((j) => setShowcase(j?.data ?? null)).catch(() => setShowcase(null));
  }, [studio?.slug]);
  useEffect(() => {
    const t = setInterval(() => setSlide((s) => (s + 1) % SLIDES.length), 6500);
    return () => clearInterval(t);
  }, []);

  const brand = studio?.name ?? 'Our yoga studio';
  const contact = useMemo(() => {
    const b = studio?.branches ?? [];
    return { phone: b.find((x) => x.phone)?.phone ?? null, email: b.find((x) => x.email)?.email ?? null };
  }, [studio]);
  const batches = showcase?.batches ?? [];
  const teachers = showcase?.teachers ?? [];
  const courses = previews.flatMap((o) => o.courses.map((c) => ({ o, c }))).slice(0, 6);
  const jobs = previews.flatMap((o) => o.vacancies.map((v) => ({ o, v }))).slice(0, 6);
  const gallery = galleryCat === 'All' ? GALLERY : GALLERY.filter((g) => g.cat === galleryCat);
  const pick = (value: string) => { setInterest(value); formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); };
  const current = SLIDES[slide]!;

  return <div className="bg-[#f7faf6] text-stone-800 dark:bg-stone-950 dark:text-stone-200">
    {/* Hero slider */}
    <section className="relative h-[560px] overflow-hidden sm:h-[620px]" aria-roledescription="carousel">
      {SLIDES.map((s, i) => <div key={s.photo} className={`absolute inset-0 transition-opacity duration-1000 ${i === slide ? 'opacity-100' : 'opacity-0'}`} aria-hidden={i !== slide}>
        <div className="absolute inset-0 bg-emerald-900 bg-cover bg-center" style={{ backgroundImage: `url(${img(s.photo)})` }} />
        <div className="absolute inset-0 bg-gradient-to-r from-emerald-950/90 via-emerald-900/70 to-emerald-900/10" />
      </div>)}
      <div className="relative mx-auto flex h-full max-w-7xl flex-col justify-center px-5 pb-24 sm:px-8 md:px-20">
        <p className="inline-flex w-fit items-center gap-2 rounded-full border border-white/25 bg-white/10 px-3 py-1 text-xs font-semibold uppercase tracking-widest text-emerald-100 backdrop-blur"><Flower2 size={14} />{current.kicker}</p>
        <h1 key={slide} className="mt-5 max-w-2xl whitespace-pre-line font-serif text-4xl font-bold leading-tight text-white sm:text-6xl">{current.title}</h1>
        <p className="mt-5 max-w-xl text-base text-emerald-50/90 sm:text-lg">{current.text}</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <button onClick={() => pick('Free trial class')} className="inline-flex items-center gap-2 rounded-full bg-lime-400 px-6 py-3 text-sm font-bold text-[#052e16] shadow-lg shadow-lime-900/30 transition hover:bg-lime-300">Book a free trial <ArrowRight size={16} /></button>
          <a href="#classes" className="inline-flex items-center gap-2 rounded-full border border-white/40 px-6 py-3 text-sm font-semibold text-white backdrop-blur transition hover:bg-white/10">View classes</a>
        </div>
      </div>
      <button aria-label="Previous slide" onClick={() => setSlide((slide + SLIDES.length - 1) % SLIDES.length)} className="absolute left-3 top-1/2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur hover:bg-white/30 md:flex"><ChevronLeft /></button>
      <button aria-label="Next slide" onClick={() => setSlide((slide + 1) % SLIDES.length)} className="absolute right-3 top-1/2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur hover:bg-white/30 md:flex"><ChevronRight /></button>
      <div className="absolute bottom-28 left-1/2 flex -translate-x-1/2 gap-2">{SLIDES.map((s, i) => <button key={s.photo} aria-label={`Slide ${i + 1}`} onClick={() => setSlide(i)} className={`h-2 rounded-full transition-all ${i === slide ? 'w-8 bg-lime-400' : 'w-2 bg-white/50'}`} />)}</div>
    </section>

    {/* Quick enquiry */}
    <div ref={formRef} id="enquire" className="relative z-10 mx-auto -mt-20 max-w-6xl scroll-mt-28 px-4">
      <QuickEnquiry slug={studio?.slug ?? null} brand={brand} interest={interest} setInterest={setInterest} />
    </div>

    {/* Services */}
    <section id="services" className="mx-auto max-w-7xl scroll-mt-20 px-5 py-20 sm:px-8">
      <Heading kicker="What we offer" title="Our services" text="Pick what suits you today. You can always switch later." />
      <div className="grid grid-cols-2 gap-3 sm:gap-6 lg:grid-cols-4">
        {SERVICES.map((s) => <article key={s.title} className="group flex flex-col items-center rounded-2xl border border-emerald-100 bg-white p-3.5 text-center sm:rounded-3xl sm:p-6 shadow-sm transition hover:-translate-y-1 hover:shadow-xl hover:shadow-emerald-900/10 dark:border-stone-800 dark:bg-stone-900">
          <div className="relative">
            <div className="h-20 w-20 rounded-full sm:h-32 sm:w-32 bg-emerald-100 bg-cover bg-center ring-4 ring-emerald-50 transition group-hover:ring-emerald-200 dark:ring-stone-800" style={{ backgroundImage: `url(${img(s.photo, 400)})` }} />
            <span className="absolute -bottom-1 -right-1 flex h-8 w-8 items-center justify-center rounded-full bg-emerald-600 text-white shadow sm:-bottom-2 sm:right-0 sm:h-10 sm:w-10"><s.icon size={16} /></span>
          </div>
          <h3 className="mt-4 text-sm font-bold leading-snug text-emerald-950 dark:text-white sm:mt-6 sm:text-lg">{s.title}</h3>
          <p className="mt-1.5 flex-1 text-xs leading-5 text-stone-600 dark:text-stone-400 sm:mt-2 sm:text-sm sm:leading-6">{s.text}</p>
          <button onClick={() => pick(s.interest)} className="mt-3 inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold sm:mt-5 sm:gap-1.5 sm:px-5 sm:py-2 sm:text-sm text-emerald-700 transition group-hover:bg-emerald-600 group-hover:text-white dark:bg-emerald-950 dark:text-emerald-300">Enquire now <ArrowRight size={14} /></button>
        </article>)}
      </div>
    </section>

    {/* Class plans from real batches */}
    <section id="classes" className="scroll-mt-20 bg-emerald-950 py-20 text-white">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[.25em] text-lime-400"><Sparkles size={14} />Classes & plans</p>
            <h2 className="mt-3 font-serif text-3xl font-bold sm:text-4xl">Our offered packages</h2>
            <p className="mt-2 text-emerald-100/80">Live batches with current timings and fees.</p>
          </div>
          {batches.length > 1 && <div className="flex gap-2">
            <button aria-label="Scroll left" onClick={() => plansRef.current?.scrollBy({ left: -360, behavior: 'smooth' })} className="flex h-10 w-10 items-center justify-center rounded-full border border-white/20 hover:bg-white/10"><ChevronLeft size={18} /></button>
            <button aria-label="Scroll right" onClick={() => plansRef.current?.scrollBy({ left: 360, behavior: 'smooth' })} className="flex h-10 w-10 items-center justify-center rounded-full border border-white/20 hover:bg-white/10"><ChevronRight size={18} /></button>
          </div>}
        </div>
        {batches.length ? <div ref={plansRef} className="-mx-5 flex snap-x gap-5 overflow-x-auto px-5 pb-4 [scrollbar-width:thin]">
          {batches.map((b) => {
            const pkgs = b.pricingPackages.slice(0, 3);
            const days = [...new Set(b.weeklySlots.map((s) => DAY[s.dayOfWeek]))].join(', ');
            const time = b.weeklySlots[0] ? `${b.weeklySlots[0].startTime}–${b.weeklySlots[0].endTime}` : null;
            return <article key={b.id} className="flex w-[300px] shrink-0 snap-start flex-col rounded-3xl bg-white p-6 text-stone-800 shadow-xl sm:w-[340px] dark:bg-stone-900 dark:text-stone-200">
              <div className="flex items-center justify-between">
                <span className={`rounded-full px-3 py-1 text-xs font-bold ${b.deliveryMode === 'ONLINE' ? 'bg-sky-100 text-sky-800' : b.deliveryMode === 'HYBRID' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>{b.deliveryMode === 'OFFLINE' ? 'Studio' : b.deliveryMode === 'ONLINE' ? 'Online' : 'Studio + Online'}</span>
                <span className="text-xs font-semibold text-stone-500">{categoryLabel(b)}</span>
              </div>
              <h3 className="mt-4 text-xl font-bold text-emerald-950 dark:text-white">{b.name}</h3>
              <ul className="mt-3 space-y-1.5 text-sm text-stone-600 dark:text-stone-400">
                {b.instructorName && <li className="flex items-center gap-2"><Star size={14} className="text-emerald-600" />With {b.instructorName}</li>}
                {days && <li className="flex items-center gap-2"><CalendarCheck size={14} className="text-emerald-600" />{days}{time ? ` · ${time}` : ''}</li>}
                <li className="flex items-center gap-2"><MapPin size={14} className="text-emerald-600" />{b.branchName}{b.branchCity ? `, ${b.branchCity}` : ''}</li>
                <li className="flex items-center gap-2"><Clock size={14} className="text-emerald-600" />{b.sessionDurationMins} min sessions</li>
              </ul>
              <div className="mt-4 flex-1 space-y-2 rounded-2xl bg-emerald-50/70 p-3 dark:bg-stone-800">
                {pkgs.length ? pkgs.map((p) => <div key={p.id} className="flex items-center justify-between text-sm"><span>{p.name}</span><span className="font-bold text-emerald-800 dark:text-emerald-300">{p.effectivePrice < p.price && <s className="mr-1.5 text-xs font-normal text-stone-400">{money(p.price, p.currency)}</s>}{money(p.effectivePrice, p.currency)}</span></div>)
                  : b.dropInPrice != null ? <div className="flex items-center justify-between text-sm"><span>Drop-in class</span><span className="font-bold text-emerald-800 dark:text-emerald-300">{money(b.dropInPrice, b.currency)}</span></div>
                    : <p className="text-sm text-stone-500">Enquire for current fees.</p>}
              </div>
              <div className="mt-5 grid grid-cols-3 gap-2 text-xs font-semibold">
                {contact.phone ? <a href={`tel:${contact.phone}`} className="flex flex-col items-center gap-1 rounded-xl border border-stone-200 py-2 hover:bg-stone-50 dark:border-stone-700 dark:hover:bg-stone-800"><Phone size={15} />Call</a> : <Link href={`/site/${studio?.slug}/classes/${b.id}`} className="flex flex-col items-center gap-1 rounded-xl border border-stone-200 py-2 hover:bg-stone-50 dark:border-stone-700 dark:hover:bg-stone-800"><ArrowRight size={15} />Details</Link>}
                {contact.phone ? <a href={waLink(contact.phone)} target="_blank" rel="noreferrer" className="flex flex-col items-center gap-1 rounded-xl border border-stone-200 py-2 text-emerald-700 hover:bg-emerald-50 dark:border-stone-700 dark:text-emerald-300 dark:hover:bg-stone-800"><MessageCircle size={15} />WhatsApp</a> : <Link href={`/book/${studio?.slug}`} className="flex flex-col items-center gap-1 rounded-xl border border-stone-200 py-2 hover:bg-stone-50 dark:border-stone-700 dark:hover:bg-stone-800"><CalendarCheck size={15} />Free trial</Link>}
                <button onClick={() => pick(`Class: ${b.name}`)} className="flex flex-col items-center gap-1 rounded-xl bg-emerald-600 py-2 text-white hover:bg-emerald-700"><Mail size={15} />Enquire</button>
              </div>
            </article>;
          })}
        </div> : <div className="rounded-3xl border border-dashed border-white/25 p-10 text-center">
          <Leaf className="mx-auto text-lime-400" size={32} />
          <p className="mt-4 text-lg font-semibold">New batches are being scheduled</p>
          <p className="mt-1 text-sm text-emerald-100/80">Send an enquiry and we&apos;ll share the latest timings and fees with you.</p>
          <button onClick={() => pick('Class timings & fees')} className="mt-6 inline-flex items-center gap-2 rounded-full bg-lime-400 px-6 py-3 text-sm font-bold text-[#052e16] hover:bg-lime-300">Ask for timings <ArrowRight size={16} /></button>
        </div>}
      </div>
    </section>

    {/* About + why */}
    <section id="about" className="mx-auto grid max-w-7xl scroll-mt-20 items-center gap-12 px-5 py-20 sm:px-8 lg:grid-cols-2">
      <div className="relative">
        <div className="aspect-[4/5] rounded-[2.5rem] bg-emerald-100 bg-cover bg-center shadow-2xl" style={{ backgroundImage: `url(${img('1566501206188-5dd0cf160a0e', 900)})` }} />
        <div className="absolute -bottom-6 -right-2 rounded-3xl bg-white p-5 shadow-xl sm:right-6 dark:bg-stone-900">
          <p className="font-serif text-3xl font-bold text-emerald-700 dark:text-emerald-400">{teachers.length || '★'}</p>
          <p className="text-xs font-semibold uppercase tracking-wider text-stone-500">{teachers.length ? (teachers.length === 1 ? 'Expert teacher' : 'Expert teachers') : 'Certified teachers'}</p>
        </div>
      </div>
      <div>
        <Heading center={false} kicker="About us" title={`Welcome to ${brand}`} />
        <p className="leading-8 text-stone-600 dark:text-stone-400">We believe yoga should feel welcoming, practical and personal. Our classes blend traditional asana, breathwork and meditation with careful, modern teaching, so you build strength and flexibility safely and actually enjoy coming back.</p>
        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          {WHY.map((w) => <div key={w.title} className="flex gap-3 rounded-2xl border border-emerald-100 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white"><w.icon size={18} /></span>
            <div><h3 className="font-bold text-emerald-950 dark:text-white">{w.title}</h3><p className="mt-1 text-sm text-stone-600 dark:text-stone-400">{w.text}</p></div>
          </div>)}
        </div>
      </div>
    </section>

    {/* Teachers */}
    {teachers.length > 0 && <section className="bg-white py-20 dark:bg-stone-900/40">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <Heading kicker="Meet the team" title="Our teachers" />
        <div className="flex flex-wrap justify-center gap-6">
          {teachers.slice(0, 8).map((t) => <div key={t.id} className="w-60 rounded-3xl border border-emerald-100 bg-[#f7faf6] p-6 text-center dark:border-stone-800 dark:bg-stone-900">
            <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-gradient-to-br from-emerald-500 to-emerald-800 font-serif text-2xl font-bold text-white">{t.displayName.slice(0, 1).toUpperCase()}</div>
            <h3 className="mt-4 font-bold text-emerald-950 dark:text-white">{t.displayName}</h3>
            <p className="mt-1 line-clamp-3 text-sm text-stone-600 dark:text-stone-400">{t.bio || (t.teachingStyles.length ? t.teachingStyles.join(' · ') : 'Yoga teacher')}</p>
          </div>)}
        </div>
      </div>
    </section>}

    {/* Courses & careers */}
    {(courses.length > 0 || jobs.length > 0) && <section id="courses" className="mx-auto max-w-7xl scroll-mt-20 px-5 py-20 sm:px-8">
      <Heading kicker="Learn & teach" title="Courses & teaching careers" text="Certified programs and teaching roles that are open right now." />
      <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {courses.map(({ o, c }) => <article key={c.id} className="flex flex-col rounded-3xl border border-emerald-100 bg-white p-6 dark:border-stone-800 dark:bg-stone-900">
          <span className="w-fit rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">{c.course.kind === 'YTTC' ? 'Teacher training' : 'Course'} · {c.course.hours} hrs</span>
          <h3 className="mt-4 text-xl font-bold text-emerald-950 dark:text-white">{c.course.name}</h3>
          <p className="mt-2 flex-1 text-sm text-stone-600 dark:text-stone-400">{c.batch.branch.name} · starts {new Date(c.batch.startDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
          <p className="mt-4 font-bold text-emerald-800 dark:text-emerald-300">{money(c.course.feeMinor / 100, o.currency)} <span className="text-xs font-normal text-stone-500">· {c.seats > 0 ? `${c.seats} seats left` : 'Full, next batch soon'}</span></p>
          <Link href={`/site/${o.slug}/apply/course/${c.id}`} className="mt-5 inline-flex items-center justify-center gap-2 rounded-full bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700">Enquire about admission <ArrowRight size={15} /></Link>
        </article>)}
        {jobs.map(({ o, v }) => <article key={v.id} className="flex flex-col rounded-3xl bg-gradient-to-br from-emerald-700 to-emerald-900 p-6 text-white">
          <Briefcase size={22} className="text-lime-300" />
          <h3 className="mt-4 text-xl font-bold">{v.title}</h3>
          <p className="mt-2 flex-1 text-sm text-emerald-100/85">{o.name}{v.branch?.name ? ` · ${v.branch.name}` : ''} · {v.employmentType?.replaceAll('_', ' ').toLowerCase() || 'teaching role'}</p>
          <Link href={`/site/${o.slug}/apply/teacher/${v.id}`} className="mt-5 inline-flex items-center justify-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-emerald-900 hover:bg-lime-100">Apply with an enquiry <ArrowRight size={15} /></Link>
        </article>)}
      </div>
    </section>}

    {/* Gallery */}
    <section id="gallery" className="bg-white py-20 dark:bg-stone-900/40">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <Heading kicker="Gallery" title="Moments from our sessions" />
        <div className="mb-8 flex flex-wrap justify-center gap-2">
          {['All', 'Studio', 'Outdoor', 'Meditation', 'Home practice'].map((c) => <button key={c} onClick={() => setGalleryCat(c)} className={`rounded-full px-4 py-1.5 text-sm font-semibold transition ${galleryCat === c ? 'bg-emerald-600 text-white' : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:bg-stone-800 dark:text-stone-300'}`}>{c}</button>)}
        </div>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-4">
          {gallery.map((g, i) => <div key={g.photo} className={`overflow-hidden rounded-2xl bg-emerald-100 ${galleryCat === 'All' && (i === 0 || i === 5) ? 'md:col-span-2 md:row-span-2' : ''}`}>
            <div className="aspect-square h-full w-full bg-cover bg-center transition duration-500 hover:scale-105" style={{ backgroundImage: `url(${img(g.photo, 800)})` }} role="img" aria-label={`${g.cat} yoga session`} />
          </div>)}
        </div>
      </div>
    </section>

    {/* How it works */}
    <section className="mx-auto max-w-7xl px-5 py-20 sm:px-8">
      <Heading kicker="Getting started" title="Start in three simple steps" />
      <div className="grid gap-6 md:grid-cols-3">
        {STEPS.map((s, i) => <div key={s.title} className="relative rounded-3xl border border-emerald-100 bg-white p-7 dark:border-stone-800 dark:bg-stone-900">
          <span className="absolute right-6 top-5 font-serif text-5xl font-bold text-emerald-100 dark:text-stone-800">0{i + 1}</span>
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-600 text-white"><s.icon size={20} /></span>
          <h3 className="mt-5 text-lg font-bold text-emerald-950 dark:text-white">{s.title}</h3>
          <p className="mt-2 text-sm text-stone-600 dark:text-stone-400">{s.text}</p>
        </div>)}
      </div>
    </section>

    {/* CTA banner */}
    <section className="mx-auto max-w-7xl px-5 pb-20 sm:px-8">
      <div className="relative overflow-hidden rounded-[2.5rem] bg-gradient-to-r from-emerald-700 via-emerald-600 to-lime-600 p-10 text-white sm:p-14">
        <Sun className="absolute -right-10 -top-10 text-white/10" size={220} />
        <h2 className="max-w-xl font-serif text-3xl font-bold sm:text-4xl">Your first class is on us</h2>
        <p className="mt-3 max-w-xl text-emerald-50">Book a free trial, meet your teacher and feel the difference after just one session.</p>
        <div className="mt-7 flex flex-wrap gap-3">
          {studio && <Link href={`/book/${studio.slug}`} className="inline-flex items-center gap-2 rounded-full bg-lime-300 px-6 py-3 text-sm font-bold text-[#052e16] hover:bg-lime-200">Book free trial <ArrowRight size={16} /></Link>}
          <button onClick={() => pick('Free trial class')} className="inline-flex items-center gap-2 rounded-full border border-white/50 px-6 py-3 text-sm font-semibold hover:bg-white/10">Request a call back</button>
        </div>
      </div>
    </section>

    {/* Footer */}
    <footer id="contact" className="scroll-mt-20 bg-emerald-950 text-emerald-100/85">
      <div className="mx-auto grid max-w-7xl gap-10 px-5 py-14 sm:px-8 md:grid-cols-4">
        <div className="md:col-span-2">
          <p className="flex items-center gap-2 font-serif text-2xl font-bold text-white"><Flower2 className="text-lime-400" />{brand}</p>
          <p className="mt-4 max-w-md text-sm leading-7">Yoga classes, meditation and teacher training for every level, at our studio and online.</p>
          {studios.length > 1 && <div className="mt-5 flex flex-wrap gap-2">{studios.slice(1, 7).map((s) => <Link key={s.slug} href={`/site/${s.slug}`} className="rounded-full border border-white/15 px-3 py-1 text-xs hover:bg-white/10">{s.name}</Link>)}</div>}
        </div>
        <div>
          <h3 className="font-bold text-white">Quick links</h3>
          <ul className="mt-4 space-y-2 text-sm">
            {[['Services', '#services'], ['Classes & plans', '#classes'], ['About us', '#about'], ['Gallery', '#gallery'], ['Send an enquiry', '#enquire']].map(([l, h]) => <li key={h}><a href={h} className="hover:text-lime-300">{l}</a></li>)}
            {studio && <li><Link href={`/site/${studio.slug}`} className="hover:text-lime-300">Courses & careers</Link></li>}
          </ul>
        </div>
        <div>
          <h3 className="font-bold text-white">Contact us</h3>
          <ul className="mt-4 space-y-3 text-sm">
            {contact.phone && <li><a href={`tel:${contact.phone}`} className="flex items-center gap-2 hover:text-lime-300"><Phone size={15} />{contact.phone}</a></li>}
            {contact.email && <li><a href={`mailto:${contact.email}`} className="flex items-center gap-2 hover:text-lime-300"><Mail size={15} />{contact.email}</a></li>}
            {(studio?.branches ?? []).slice(0, 3).map((b) => <li key={b.id} className="flex gap-2"><MapPin size={15} className="mt-0.5 shrink-0" /><span>{b.name}{b.streetAddress ? `, ${b.streetAddress}` : ''}{b.city ? `, ${b.city}` : ''}</span></li>)}
            {!contact.phone && !contact.email && !(studio?.branches ?? []).length && <li><a href="#enquire" className="hover:text-lime-300">Send us an enquiry and we&apos;ll call you back.</a></li>}
          </ul>
        </div>
      </div>
      <div className="border-t border-white/10 py-5 text-center text-xs text-emerald-100/60">© {new Date().getFullYear()} {brand}. All rights reserved.</div>
    </footer>

    {/* Floating contact buttons */}
    <div className="fixed bottom-5 right-4 z-30 flex flex-col gap-3">
      {contact.phone && <a href={waLink(contact.phone)} target="_blank" rel="noreferrer" aria-label="Chat on WhatsApp" className="flex h-12 w-12 items-center justify-center rounded-full bg-[#25D366] text-white shadow-lg transition hover:scale-110"><MessageCircle size={22} /></a>}
      {contact.phone && <a href={`tel:${contact.phone}`} aria-label="Call us" className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-600 text-white shadow-lg transition hover:scale-110"><Phone size={20} /></a>}
      <button onClick={() => pick('Free trial class')} aria-label="Send an enquiry" className="flex h-12 w-12 items-center justify-center rounded-full bg-lime-400 text-[#052e16] shadow-lg transition hover:scale-110"><Mail size={20} /></button>
    </div>
  </div>;
}

const INTERESTS = ['Free trial class', 'Group studio classes', 'Online live classes', 'Teacher training (YTTC)', 'Meditation & breathwork', 'Class timings & fees', 'Teaching job'];

function QuickEnquiry({ slug, brand, interest, setInterest }: { slug: string | null; brand: string; interest: string; setInterest: (v: string) => void }) {
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const options = INTERESTS.includes(interest) ? INTERESTS : [interest, ...INTERESTS];

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!slug) { setError('Enquiries open once the studio is set up.'); return; }
    if (fullName.trim().length < 2) { setError('Please enter your name.'); return; }
    if (phone.replace(/\D/g, '').length < 10) { setError('Please enter a valid mobile number.'); return; }
    setBusy(true); setError('');
    try {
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
      {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
      <p className="mt-3 flex items-center gap-1.5 text-xs text-stone-500"><ShieldCheck size={14} className="text-emerald-600" />Your details are only shared with the studio.</p>
    </form>}
  </div>;
}
