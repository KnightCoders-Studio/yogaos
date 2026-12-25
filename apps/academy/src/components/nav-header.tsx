'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Flower2, LayoutDashboard, LogIn, Moon, Sun } from 'lucide-react';
import { useSiteHeader } from '../lib/site-theme';
import { useTheme } from '../context/theme-context';
import { useAcademyAccess } from './academy-access';
import { EnquiryButton } from './enquiry-button';
import { WorkspaceHeader } from './workspace-header';

/** Signed-in areas get the dashboard bar; everything else is the public website. */
const WORKSPACE = ['/student', '/training', '/careers', '/chats', '/applications', '/shop', '/payments', '/profile', '/leaderboard'];
const inWorkspace = (path: string) => WORKSPACE.some((p) => path === p || path.startsWith(`${p}/`));

/**
 * Top bar on the public academy pages: logo, section links on the home page, the
 * always-visible "Enquire" button, and "Student login" (or "My dashboard" once signed in).
 * Visitors never sign up here: the studio gives a login to people who join as students.
 */
export function NavHeader() {
  const { theme, toggleTheme } = useTheme();
  const path = usePathname();
  const { role, ready, mobile, user } = useAcademyAccess();
  const site = useSiteHeader();
  if (inWorkspace(path)) return <WorkspaceHeader />;

  const signedIn = ready && Boolean(role || mobile || user);
  const dashboard = `/${role || 'student'}`;

  return <header className="sticky top-0 z-40 border-b border-stone-200/85 bg-white/90 shadow-2xs backdrop-blur-md dark:border-stone-800 dark:bg-stone-950/90">
    <div className="flex w-full items-center gap-2 px-3 py-2.5 sm:gap-3 sm:px-6 lg:px-8">
      <Link href={site?.name ? path : '/'} className="mr-auto inline-flex min-w-0 lg:shrink-0 items-center gap-2 whitespace-nowrap font-serif text-base font-bold text-emerald-800 dark:text-emerald-300 sm:text-lg">{site?.logoUrl ? <img src={site.logoUrl} alt="" className="h-8 w-8 shrink-0 rounded-xl object-cover" /> : <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-600 to-emerald-800 text-white shadow-xs"><Flower2 size={18} aria-hidden="true" /></span>}{site?.name ? <span className="max-w-[16rem] truncate">{site.name}</span> : <><span className="sm:hidden">YogaOS</span><span className="hidden sm:inline">YogaOS Academy</span></>}</Link>
      {site && <nav aria-label="Sections" className="mr-2 hidden items-center lg:flex xl:gap-1">{site.links.map(([label, href]) => <a key={href} href={href} className="whitespace-nowrap rounded-lg px-2 py-2 text-sm font-medium xl:px-3 text-stone-600 transition hover:bg-emerald-50 hover:text-emerald-800 dark:text-stone-300 dark:hover:bg-stone-800 dark:hover:text-emerald-300">{label}</a>)}</nav>}
      {!signedIn && <EnquiryButton />}
      {ready && (signedIn
        ? <Link href={dashboard} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-emerald-700 px-3 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-800 sm:text-sm"><LayoutDashboard size={15} aria-hidden="true" /><span className="hidden sm:inline">My dashboard</span><span className="sm:hidden">Dashboard</span></Link>
        : path !== '/login' && <Link href="/login" className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-stone-200/90 bg-white/80 px-3 text-xs font-semibold text-stone-700 transition hover:border-emerald-300 hover:text-emerald-800 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 dark:hover:text-emerald-300 sm:text-sm"><LogIn size={15} aria-hidden="true" /><span className="hidden sm:inline">Student login</span><span className="sm:hidden">Login</span></Link>)}
      <button aria-label="Toggle theme" className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-stone-200/90 bg-white/80 text-stone-600 transition-all hover:bg-stone-100 hover:text-stone-900 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:bg-stone-800" onClick={toggleTheme}>{theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}</button>
    </div>
  </header>;
}
