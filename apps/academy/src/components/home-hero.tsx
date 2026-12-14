import Link from 'next/link';
import { ArrowRight, BookOpen, BriefcaseBusiness, Flower2, Heart } from 'lucide-react';

export function HomeHero({ dashboardHref, hasAccount }: { dashboardHref: string; hasAccount: boolean }) {
  return <section className="relative isolate overflow-hidden rounded-[1.75rem] border border-emerald-900/10 bg-[#e8eee2] text-[#183d30] dark:border-emerald-200/10 dark:bg-[#17362a] dark:text-[#e6eee2] sm:rounded-[2.5rem]">
    <div className="pointer-events-none absolute -left-20 -top-28 h-72 w-72 rounded-full border border-white/50 dark:border-white/10" aria-hidden="true" />
    <div className="pointer-events-none absolute -right-28 top-16 h-80 w-80 rounded-full bg-[#d4e6d6]/60 blur-3xl dark:bg-emerald-700/10" aria-hidden="true" />
    <div className="relative grid min-w-0 items-center gap-6 px-5 pb-8 pt-9 sm:px-10 sm:py-12 lg:grid-cols-[1.08fr_0.92fr] lg:gap-2 lg:px-14 lg:py-16">
      <div className="relative z-10 min-w-0">
        <p className="inline-flex max-w-full items-center gap-2 rounded-full border border-emerald-900/20 bg-white/30 px-3 py-2 text-[10px] font-bold uppercase tracking-[.16em] dark:border-emerald-100/25 dark:bg-white/5 sm:text-xs"><Flower2 size={15} className="shrink-0" aria-hidden="true" />Your space to move, learn and grow</p>
        <h1 className="mt-7 max-w-2xl font-serif text-[clamp(2.8rem,9.5vw,5.8rem)] leading-[1.02] tracking-tight">A practice for <span className="italic text-[#59866a] dark:text-[#a8d0af]">every path.</span></h1>
        <p className="mt-5 max-w-xl text-sm leading-7 text-emerald-950/75 dark:text-emerald-50/80 sm:text-lg sm:leading-8">Come for a class. Grow into a teacher. Find a place to teach. Start where you are and keep everything in one personal space.</p>
        <div className="mt-7 flex flex-wrap gap-3"><a href="#journeys" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-[#214c38] px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-800">Choose your path <ArrowRight size={17} aria-hidden="true" /></a><Link href={dashboardHref} className="inline-flex min-h-12 items-center justify-center rounded-full border border-emerald-900/50 px-5 py-3 text-sm font-semibold dark:border-emerald-100/60">{hasAccount ? 'My dashboard' : 'Sign in'}</Link></div>
        <div className="mt-8 flex flex-wrap gap-x-5 gap-y-2 border-t border-emerald-900/15 pt-5 text-xs font-semibold dark:border-emerald-100/15"><span>01 · Practice</span><span>02 · Learn</span><span>03 · Teach</span></div>
      </div>
      <div className="relative mx-auto flex h-[285px] w-full max-w-[430px] items-center justify-center sm:h-[390px] lg:h-[440px]" aria-hidden="true">
        <div className="absolute inset-x-7 bottom-3 top-4 rounded-t-[48%] rounded-b-[38%] bg-[#bdd3b9] dark:bg-[#295443]" />
        <div className="absolute inset-x-12 bottom-9 top-9 rounded-t-[48%] rounded-b-[42%] border border-white/80 dark:border-white/25" />
        <div className="absolute right-6 top-3 h-20 w-20 rounded-full bg-[#edcc93] shadow-[0_0_60px_20px_rgba(237,204,147,.3)] sm:h-24 sm:w-24" />
        <svg className="relative z-10 mt-11 h-[225px] w-[225px] max-w-full sm:h-[310px] sm:w-[310px]" viewBox="0 0 310 310" fill="none" xmlns="http://www.w3.org/2000/svg"><g stroke="#234c39" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round"><circle cx="155" cy="67" r="21" fill="#234c39" stroke="none"/><path d="M155 99v91m0-67-43 31-37-4m80-27 43 31 37-4M155 190c-30-4-61 4-79 30-12 17 5 31 31 32h96c26-1 43-15 31-32-18-26-49-34-79-30Z"/><path d="M104 253c30 10 72 10 102 0"/></g><path d="M38 265c55-19 179-19 234 0" stroke="#6c9e74" strokeWidth="2"/></svg>
        <div className="absolute bottom-1 left-0 z-20 rounded-2xl bg-white/90 px-3 py-2 text-xs font-bold text-emerald-950 shadow-lg dark:bg-[#e5e9da] sm:left-2 sm:px-4 sm:py-3">Find your rhythm <Heart size={13} className="ml-1 inline text-rose-600" /></div>
        <div className="absolute right-0 top-20 z-20 rounded-2xl bg-[#214c38] px-3 py-2 text-xs font-bold text-white shadow-lg sm:right-1 sm:px-4 sm:py-3">Grow with purpose</div>
      </div>
    </div>
    <div className="relative grid gap-2 border-t border-emerald-900/10 bg-white/25 px-5 py-4 text-xs font-semibold sm:grid-cols-3 sm:gap-4 sm:px-10 sm:text-sm lg:px-14 dark:border-emerald-100/10 dark:bg-white/5"><span className="flex items-center gap-2"><Heart size={16} aria-hidden="true" />Yoga classes &amp; streaks</span><span className="flex items-center gap-2"><BookOpen size={16} aria-hidden="true" />Teacher training</span><span className="flex items-center gap-2"><BriefcaseBusiness size={16} aria-hidden="true" />Teaching careers</span></div>
  </section>;
}
