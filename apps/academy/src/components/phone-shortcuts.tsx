import Link from 'next/link';
import { BookOpen, CalendarCheck, CalendarDays, ChevronRight, ClipboardList, Flame, GraduationCap, Trophy, UsersRound, type LucideIcon } from 'lucide-react';

const ICONS: Record<string, LucideIcon> = {
  '#v2-batches': UsersRound, '#v2-classes': BookOpen, '#v2-calendar': CalendarDays, '#v2-attendance': CalendarCheck, '#v2-resources': Flame, '#v2-admissions': ClipboardList,
  '#learning': BookOpen, '#booked-week': CalendarDays, '#rewards': Flame, '#yttc-courses': GraduationCap, '#opportunities': GraduationCap, '/applications': ClipboardList,
};

/** Phones: the dashboard's sections as buttons, in place of the row of tabs that computers show. */
export function PhoneShortcuts({ links }: { links: string[][] }) {
  return <nav aria-label="Dashboard sections" className="grid grid-cols-3 gap-2 sm:grid-cols-6 lg:hidden">{links.map(([label = '', href = '']) => {
    // Wide, so the other sections stay in full rows.
    if (href === '/leaderboard') return <Link key={href} href={href} className="col-span-full flex items-center gap-3 rounded-2xl bg-gradient-to-r from-emerald-700 to-emerald-900 px-4 py-3 text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50">
      <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15"><Trophy size={20} aria-hidden="true" /></span>
      <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{label}</span><span className="block text-xs text-emerald-100">Who attended the most hours in your batch</span></span>
      <ChevronRight size={18} aria-hidden="true" className="shrink-0" />
    </Link>;
    const Icon = ICONS[href] ?? BookOpen;
    return <a key={href} href={href} className="flex min-h-[84px] flex-col items-center justify-center gap-2 rounded-2xl border border-stone-200/90 bg-white px-1.5 py-3 text-center text-xs font-semibold leading-tight text-stone-700 transition-colors hover:border-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-200">
      <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"><Icon size={18} aria-hidden="true" /></span>{label}
    </a>;
  })}</nav>;
}
