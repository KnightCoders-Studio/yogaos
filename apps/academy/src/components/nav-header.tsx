'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { getApiClient } from '@yogaos/api-client';
import { Flower2, LogOut, Menu, Moon, Sun, X } from 'lucide-react';
import { useAuth } from '../context/auth-context';
import { useTheme } from '../context/theme-context';
import { useAcademyAccess } from './academy-access';
import { workspaceNavigation } from '../lib/workspace-policy';

export function NavHeader() {
  const { logout } = useAuth();
  const { role, ready, mobile, user } = useAcademyAccess();
  const { theme, toggleTheme } = useTheme();
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [activeHref, setActiveHref] = useState('');
  const navRef = useRef<HTMLElement>(null);
  const home = role ? `/${role}` : '/';
  const links = workspaceNavigation(role, !!user, mobile);

  useEffect(() => {
    setOpen(false);
    const sync = () => setActiveHref(window.location.pathname + window.location.search + window.location.hash);
    sync();
    window.addEventListener('popstate', sync);
    return () => { window.removeEventListener('popstate', sync); };
  }, [path]);

  useEffect(() => {
    const nav = navRef.current;
    const active = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !active) return;
    const navBounds = nav.getBoundingClientRect();
    const activeBounds = active.getBoundingClientRect();
    if (activeBounds.right > navBounds.right) nav.scrollLeft += activeBounds.right - navBounds.right + 12;
    else if (activeBounds.left < navBounds.left) nav.scrollLeft -= navBounds.left - activeBounds.left + 12;
  }, [activeHref, ready]);

  const navigate = (href: string) => {
    setOpen(false);
    setActiveHref(href);
    router.push(href);
  };

  const signOut = async () => {
    const studentToken = localStorage.getItem('yogaos_student_token');
    if (studentToken) await getApiClient().logoutStudentPortal(studentToken).catch(() => {});
    localStorage.removeItem('yogaos_student_token');
    localStorage.removeItem('yogaos_student_profile');
    window.dispatchEvent(new Event('yogaos-student-auth-changed'));
    if (user) await logout();
    router.replace('/');
  };

  if (path === '/' || path === '/site' || path.startsWith('/site/')) return null;

  return <header className="sticky top-0 z-40 border-b border-stone-200 bg-white/95 backdrop-blur dark:border-stone-800 dark:bg-stone-950/95">
    <div className="mx-auto flex max-w-7xl items-center gap-2 px-3 py-3 sm:gap-3 sm:px-4">
      <Link href={home} className="mr-auto inline-flex shrink-0 items-center gap-2 whitespace-nowrap font-serif text-base font-bold text-emerald-700 dark:text-emerald-300 sm:text-lg"><Flower2 size={22} aria-hidden="true" /><span className="sm:hidden">YogaOS</span><span className="hidden sm:inline">YogaOS Academy</span></Link>
      <button aria-label="Toggle theme" className="rounded-lg border p-2" onClick={toggleTheme}>{theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}</button>
      {ready && (role ? <button aria-label="Sign out" className="rounded-lg border p-2" onClick={() => void signOut()}><LogOut size={17} /></button> : <Link className="whitespace-nowrap rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white" href="/login">Sign in</Link>)}
      <button aria-label="Menu" aria-expanded={open} aria-controls="academy-menu" onClick={() => setOpen(!open)} className="rounded-lg border p-2">{open ? <X size={18} /> : <Menu size={18} />}</button>
    </div>
    {ready && <nav ref={navRef} aria-label="Primary navigation" className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-3 pb-2 sm:gap-2 sm:px-4">{links.slice(0,5).map(([label, href]) => <button key={label} type="button" onClick={() => navigate(href)} aria-current={activeHref === href ? 'page' : undefined} className={`shrink-0 rounded-full px-3 py-2 text-xs font-semibold sm:text-sm ${activeHref === href ? 'bg-emerald-800 text-white' : 'text-stone-600 hover:bg-stone-100 dark:text-stone-200 dark:hover:bg-stone-800'}`}>{label}</button>)}</nav>}
    {ready && open && <nav id="academy-menu" aria-label="All workspace pages" className="absolute right-3 top-full z-50 max-h-[75vh] w-72 space-y-1 overflow-auto rounded-xl border bg-white p-3 shadow-lg dark:border-stone-700 dark:bg-stone-900">{links.map(([label, href]) => <button key={label} type="button" onClick={() => navigate(href)} aria-current={activeHref === href ? 'page' : undefined} className="block w-full rounded p-2 text-left text-sm hover:bg-stone-100 dark:hover:bg-stone-800">{label}</button>)}{!role && <Link className="block p-2 text-sm" href="/register" onClick={() => setOpen(false)}>Register</Link>}{(user || mobile) && <div className="mt-2 border-t border-stone-200 pt-2 dark:border-stone-700"><button type="button" onClick={() => navigate(role === 'student' ? '/student#v2-account' : `/${role || 'student'}`)} className="flex w-full items-center gap-3 rounded-xl border border-stone-200 bg-stone-50 p-2.5 text-left transition-colors hover:border-emerald-500 hover:bg-emerald-50/60 dark:border-stone-700 dark:bg-stone-800/70"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-xs font-bold text-white">{(user?.fullName || 'S').split(/\s+/).map((p: string) => p[0]).slice(0, 2).join('').toUpperCase()}</span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-stone-900 dark:text-stone-100">{user?.fullName || 'Student'}</span><span className="block truncate text-[11px] text-stone-500 dark:text-stone-400">{role ? role.toUpperCase() : 'STUDENT'}{user?.email ? ` · ${user.email}` : ''}</span></span></button></div>}</nav>}
  </header>;
}
