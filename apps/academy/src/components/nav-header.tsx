'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { getApiClient } from '@yogaos/api-client';
import { Flower2, LogOut, Menu, MessageSquare, Moon, Sun, X } from 'lucide-react';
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
  const [unreadChats, setUnreadChats] = useState(0);
  const navRef = useRef<HTMLElement>(null);
  const home = role ? `/${role}` : '/';
  const links = workspaceNavigation(role, !!user, mobile);

  useEffect(() => {
    const base = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/v1').replace(/\/$/, '');
    const loadUnread = () => {
      const st = typeof window !== 'undefined' ? localStorage.getItem('yogaos_student_token') : null;
      const ut = typeof window !== 'undefined' ? localStorage.getItem('yogaos_academy_token') : null;
      const tid = typeof window !== 'undefined' ? localStorage.getItem('yogaos_academy_tenant_id') : null;
      const tok = st || (ut && tid ? ut : null);
      if (!tok) {
        setUnreadChats(0);
        return;
      }
      void fetch(`${base}/chats/unread-count`, {
        headers: {
          Authorization: `Bearer ${tok}`,
          ...(!st && tid ? { 'X-Tenant-Id': tid } : {}),
        },
        cache: 'no-store',
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          const val = j?.data?.totalUnread ?? j?.totalUnread;
          if (typeof val === 'number') setUnreadChats(val);
        })
        .catch(() => {});
    };
    loadUnread();
    const onUnread = (e: Event) => {
      const val = (e as CustomEvent<{ totalUnread?: number }>)?.detail?.totalUnread;
      if (typeof val === 'number') setUnreadChats(val);
    };
    window.addEventListener('yogaos-chats-unread', onUnread);
    const id = setInterval(loadUnread, 15000);
    return () => {
      window.removeEventListener('yogaos-chats-unread', onUnread);
      clearInterval(id);
    };
  }, [path, ready]);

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

  const isAuthenticated = Boolean(role || mobile || user);
  const isConsolidatedStudentView = path === '/student' && Boolean(role === 'student' || mobile);

  return <header className="sticky top-0 z-40 border-b border-stone-200/85 bg-white/90 shadow-2xs backdrop-blur-md dark:border-stone-800 dark:bg-stone-950/90">
    <div className="flex w-full items-center gap-2 px-3 py-2.5 sm:gap-3 sm:px-6 lg:px-8">
      <Link href={home} className="mr-auto inline-flex shrink-0 items-center gap-2 whitespace-nowrap font-serif text-base font-bold text-emerald-800 dark:text-emerald-300 sm:text-lg"><span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-600 to-emerald-800 text-white shadow-xs"><Flower2 size={18} aria-hidden="true" /></span><span className="sm:hidden">YogaOS</span><span className="hidden sm:inline">YogaOS Academy</span></Link>
      {ready && isAuthenticated && (
        <Link
          href="/chats"
          aria-label="Chats"
          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-stone-200/90 bg-white/80 px-2.5 text-xs font-semibold text-stone-700 transition-all hover:bg-stone-100 hover:text-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 dark:hover:bg-stone-800"
        >
          <MessageSquare size={15} />
          <span className="hidden sm:inline">Chats</span>
          {unreadChats > 0 && (
            <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white shadow-2xs">
              {unreadChats}
            </span>
          )}
        </Link>
      )}
      <button aria-label="Toggle theme" className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-stone-200/90 bg-white/80 text-stone-600 transition-all hover:bg-stone-100 hover:text-stone-900 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 cursor-pointer" onClick={toggleTheme}>{theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}</button>
      {ready && (isAuthenticated ? <button aria-label="Sign out" className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-stone-200/90 bg-white/80 text-stone-600 transition-all hover:bg-rose-50 hover:border-rose-200 hover:text-rose-700 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/35 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:bg-rose-950/50 cursor-pointer" onClick={() => void signOut()}><LogOut size={17} /></button> : <Link className="inline-flex h-9 items-center whitespace-nowrap rounded-xl bg-emerald-700 px-3.5 text-xs font-semibold text-white shadow-xs hover:bg-emerald-800" href="/login">Sign in</Link>)}
      <button aria-label="Menu" aria-expanded={open} aria-controls="academy-menu" onClick={() => setOpen(!open)} className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-stone-200/90 bg-white/80 text-stone-700 transition-all hover:bg-stone-100 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 dark:hover:bg-stone-800 cursor-pointer">{open ? <X size={18} /> : <Menu size={18} />}</button>
    </div>
    {ready && !isConsolidatedStudentView && <nav ref={navRef} aria-label="Primary navigation" className="flex w-full gap-1.5 overflow-x-auto border-t border-stone-200/60 px-3 py-2 sm:gap-2 sm:px-6 lg:px-8 dark:border-stone-800/70">{links.slice(0,5).map(([label, href]) => <button key={label} type="button" onClick={() => navigate(href)} aria-current={activeHref === href ? 'page' : undefined} className={`inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 cursor-pointer sm:text-sm ${activeHref === href ? 'bg-emerald-700 text-white shadow-xs dark:bg-emerald-600' : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 dark:hover:text-stone-100'}`}><span>{label}</span>{href === '/chats' && unreadChats > 0 && <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white shadow-2xs">{unreadChats}</span>}</button>)}</nav>}
    {ready && open && <nav id="academy-menu" aria-label="All workspace pages" className="animate-popover-enter absolute right-3 top-full z-50 mt-1 max-h-[75vh] w-72 space-y-1 overflow-auto rounded-2xl border border-stone-200/90 bg-white/95 p-3 shadow-2xl backdrop-blur-md dark:border-stone-700 dark:bg-stone-900/95">{links.map(([label, href]) => <button key={label} type="button" onClick={() => navigate(href)} aria-current={activeHref === href ? 'page' : undefined} className={`block w-full rounded-xl px-3 py-2 text-left text-sm transition-colors cursor-pointer ${activeHref === href ? 'bg-emerald-700 font-semibold text-white' : 'text-stone-700 hover:bg-stone-100 dark:text-stone-200 dark:hover:bg-stone-800'}`}>{label}</button>)}{!isAuthenticated && <Link className="block rounded-xl px-3 py-2 text-sm hover:bg-stone-100 dark:hover:bg-stone-800" href="/register" onClick={() => setOpen(false)}>Register</Link>}{(user || mobile) && <div className="mt-2 border-t border-stone-200/80 pt-2 dark:border-stone-700"><button type="button" onClick={() => navigate(role === 'student' ? '/student#v2-account' : `/${role || 'student'}`)} className="flex w-full items-center gap-3 rounded-2xl border border-stone-200/90 bg-stone-50/90 p-2.5 text-left transition-all hover:border-emerald-500/70 hover:bg-emerald-50/60 dark:border-stone-700 dark:bg-stone-800/70 cursor-pointer"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-emerald-600 to-emerald-800 text-xs font-bold text-white shadow-xs">{(user?.fullName || 'S').split(/\s+/).map((p: string) => p[0]).slice(0, 2).join('').toUpperCase()}</span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-stone-900 dark:text-stone-100">{user?.fullName || 'Student'}</span><span className="block truncate text-[11px] text-stone-500 dark:text-stone-400">{role ? role.toUpperCase() : 'STUDENT'}{user?.email ? ` · ${user.email}` : ''}</span></span></button></div>}</nav>}
  </header>;
}
