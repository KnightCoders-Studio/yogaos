'use client';

import { leaveOwnerView, readOwnerView, signInStorage } from '../lib/owner-view';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { getApiClient } from '@yogaos/api-client';
import { NotificationBell, stopAlertsOnThisDevice } from '@yogaos/ui';
import { ChevronDown, Flower2, LogOut, Menu, MessageSquare, Moon, Sun, UserRound, X } from 'lucide-react';
import { useAuth } from '../context/auth-context';
import { useTheme } from '../context/theme-context';
import { useAcademyAccess } from './academy-access';
import { workspaceNavigation } from '../lib/workspace-policy';
import { useStudentProfile } from '../lib/student-profile';
import { StudentAvatar } from './student-avatar';
import { PhoneTabBar } from './phone-tab-bar';

const API_BASE = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/v1').replace(/\/$/, '');

/** Top bar of the signed-in student/trainee dashboards (/student, /training, /chats, ...). */
export function WorkspaceHeader() {
  const { logout } = useAuth();
  const { role, ready, mobile, user } = useAcademyAccess();
  const { theme, toggleTheme } = useTheme();
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [activeHref, setActiveHref] = useState('');
  const [unreadChats, setUnreadChats] = useState(0);
  const [studentName, setStudentName] = useState('');
  const [studentToken, setStudentToken] = useState('');
  const navRef = useRef<HTMLElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const links = workspaceNavigation(role, !!user, mobile);

  useEffect(() => {
    const base = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/v1').replace(/\/$/, '');
    const loadUnread = () => {
      const st = typeof window !== 'undefined' ? signInStorage.getItem('yogaos_student_token') : null;
      const ut = typeof window !== 'undefined' ? signInStorage.getItem('yogaos_academy_token') : null;
      const tid = typeof window !== 'undefined' ? signInStorage.getItem('yogaos_academy_tenant_id') : null;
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

  useEffect(() => {
    setStudentToken(signInStorage.getItem('yogaos_student_token') ?? '');
    try {
      const profile = JSON.parse(signInStorage.getItem('yogaos_student_profile') || 'null') as { fullName?: string } | null;
      setStudentName(profile?.fullName ?? '');
    } catch { setStudentName(''); }
  }, [mobile, path]);

  // The open menu closes on Escape or a click anywhere outside the header.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    const onPointer = (e: PointerEvent) => { if (!headerRef.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onPointer); };
  }, [open]);

  const navigate = (href: string) => {
    setOpen(false);
    setActiveHref(href);
    const [target = '', hash] = href.split('#');
    if (target !== path) { router.push(href); return; }
    // Same page: the router changes the address without a hashchange event, which the dashboard tabs listen for.
    window.history.pushState(null, '', href);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    const section = hash ? document.getElementById(hash) : null;
    if (section) section.scrollIntoView({ behavior: 'smooth' });
    else window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const signOut = async () => {
    if (readOwnerView()) { leaveOwnerView(); return; }
    await stopAlertsOnThisDevice();
    const studentToken = signInStorage.getItem('yogaos_student_token');
    if (studentToken) await getApiClient().logoutStudentPortal(studentToken).catch(() => {});
    signInStorage.removeItem('yogaos_student_token');
    signInStorage.removeItem('yogaos_student_profile');
    window.dispatchEvent(new Event('yogaos-student-auth-changed'));
    if (user) await logout();
    router.replace('/');
  };

  const isAuthenticated = Boolean(role || mobile || user);
  const { profile } = useStudentProfile();
  const displayName = profile?.fullName || user?.fullName || studentName || 'Student';
  const initials = displayName.trim().split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase();
  // Students and trainees move around with the bottom bar on phones, so the top bar keeps only their profile.
  const phoneApp = ready && (role === 'student' || role === 'training');
  const isConsolidatedStudentView = path === '/student' && Boolean(role === 'student' || mobile);

  return <><header ref={headerRef} className="sticky top-0 z-40 border-b border-stone-200/85 bg-white/90 shadow-2xs backdrop-blur-md dark:border-stone-800 dark:bg-stone-950/90">
    <div className="flex w-full items-center gap-2 px-3 py-2.5 sm:gap-3 sm:px-6 lg:px-8">
      <Link href="/" className="mr-auto inline-flex shrink-0 items-center gap-2 whitespace-nowrap font-serif text-base font-bold text-emerald-800 dark:text-emerald-300 sm:text-lg"><span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-600 to-emerald-800 text-white shadow-xs"><Flower2 size={18} aria-hidden="true" /></span><span className="sm:hidden">YogaOS</span><span className="hidden sm:inline">YogaOS Academy</span></Link>
      {ready && isAuthenticated && (
        <Link
          href="/chats"
          aria-label="Chats"
          className={`${phoneApp ? 'hidden lg:inline-flex' : 'inline-flex'} h-9 items-center gap-1.5 rounded-xl border border-stone-200/90 bg-white/80 px-2.5 text-xs font-semibold text-stone-700 transition-all hover:bg-stone-100 hover:text-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 dark:hover:bg-stone-800`}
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
      {ready && studentToken && <NotificationBell apiBase={API_BASE} token={studentToken} onOpen={navigate} />}
      <button aria-label="Toggle theme" className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-stone-200/90 bg-white/80 text-stone-600 transition-all hover:bg-stone-100 hover:text-stone-900 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 cursor-pointer" onClick={toggleTheme}>{theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}</button>
      {ready && (phoneApp ? <button type="button" aria-label="Profile menu" aria-expanded={open} aria-controls="academy-menu" onClick={() => setOpen(!open)} className="shrink-0 cursor-pointer rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 lg:hidden"><StudentAvatar name={displayName} photo={profile?.photo ?? null} className="h-9 w-9 text-xs" /></button> : isAuthenticated ? <button aria-label="Sign out" className="inline-flex lg:hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-stone-200/90 bg-white/80 text-stone-600 transition-all hover:bg-rose-50 hover:border-rose-200 hover:text-rose-700 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/35 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:bg-rose-950/50 cursor-pointer" onClick={() => void signOut()}><LogOut size={17} /></button> : <Link className="inline-flex h-9 items-center whitespace-nowrap rounded-xl bg-emerald-700 px-3.5 text-xs font-semibold text-white shadow-xs hover:bg-emerald-800" href="/login">Sign in</Link>)}
      {ready && isAuthenticated && <button type="button" aria-label="Profile menu" aria-expanded={open} aria-controls="academy-menu" onClick={() => setOpen(!open)} className="hidden h-9 max-w-60 shrink-0 items-center gap-2 rounded-xl border border-stone-200/90 bg-white/80 pl-1.5 pr-2.5 text-xs font-semibold text-stone-700 transition-all hover:bg-stone-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 dark:hover:bg-stone-800 cursor-pointer lg:inline-flex"><StudentAvatar name={displayName} photo={profile?.photo ?? null} className="h-6 w-6 text-[10px]" /><span className="truncate">{displayName}</span><ChevronDown size={14} aria-hidden="true" className={`shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} /></button>}
      {ready && !phoneApp && <button aria-label="Menu" aria-expanded={open} aria-controls="academy-menu" onClick={() => setOpen(!open)} className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-stone-200/90 bg-white/80 text-stone-700 transition-all hover:bg-stone-100 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 dark:hover:bg-stone-800 cursor-pointer ${ready && isAuthenticated ? 'lg:hidden' : ''}`}>{open ? <X size={18} /> : <Menu size={18} />}</button>}
    </div>
    {ready && !isConsolidatedStudentView && <nav ref={navRef} aria-label="Primary navigation" className={`${phoneApp ? 'hidden lg:flex' : 'flex'} w-full gap-1.5 overflow-x-auto border-t border-stone-200/60 px-3 py-2 sm:gap-2 sm:px-6 lg:px-8 dark:border-stone-800/70`}>{links.map(([label, href], index) => <button key={label} type="button" onClick={() => navigate(href)} aria-current={activeHref === href ? 'page' : undefined} className={`${index < 5 ? 'inline-flex' : 'hidden lg:inline-flex'} min-h-[34px] shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 cursor-pointer sm:text-sm ${activeHref === href ? 'bg-emerald-700 text-white shadow-xs dark:bg-emerald-600' : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 dark:hover:text-stone-100'}`}><span>{label}</span>{href === '/chats' && unreadChats > 0 && <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white shadow-2xs">{unreadChats}</span>}</button>)}</nav>}
    {ready && open && <nav id="academy-menu" aria-label="All workspace pages" className={`animate-popover-enter absolute right-3 top-full z-50 mt-1 max-h-[75vh] ${phoneApp ? 'w-56' : 'w-72'} sm:right-6 lg:right-8 lg:w-64 space-y-1 overflow-auto rounded-2xl border border-stone-200/90 bg-white/95 p-3 shadow-2xl backdrop-blur-md dark:border-stone-700 dark:bg-stone-900/95`}>{!phoneApp && links.map(([label, href]) => <button key={label} type="button" onClick={() => navigate(href)} aria-current={activeHref === href ? 'page' : undefined} className={`${isAuthenticated ? 'lg:hidden' : ''} block w-full rounded-xl px-3 py-2 text-left text-sm transition-colors cursor-pointer ${activeHref === href ? 'bg-emerald-700 font-semibold text-white' : 'text-stone-700 hover:bg-stone-100 dark:text-stone-200 dark:hover:bg-stone-800'}`}>{label}</button>)}{!phoneApp && (user || mobile) && <div className="mt-2 border-t border-stone-200/80 pt-2 dark:border-stone-700 lg:hidden"><button type="button" onClick={() => navigate(role === 'student' ? '/student#v2-account' : `/${role || 'student'}`)} className="flex w-full items-center gap-3 rounded-2xl border border-stone-200/90 bg-stone-50/90 p-2.5 text-left transition-all hover:border-emerald-500/70 hover:bg-emerald-50/60 dark:border-stone-700 dark:bg-stone-800/70 cursor-pointer"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-emerald-600 to-emerald-800 text-xs font-bold text-white shadow-xs">{initials}</span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-stone-900 dark:text-stone-100">{displayName}</span><span className="block truncate text-[11px] text-stone-500 dark:text-stone-400">{role ? role.toUpperCase() : 'STUDENT'}{user?.email ? ` · ${user.email}` : ''}</span></span></button></div>}{isAuthenticated && <div className={`${phoneApp ? '' : 'hidden lg:block'} space-y-1`}><div className="border-b border-stone-200/80 px-2.5 pb-2.5 dark:border-stone-700"><p className="truncate text-sm font-semibold text-stone-900 dark:text-stone-100">{displayName}</p><p className="truncate text-[11px] text-stone-500 dark:text-stone-400">{user?.email || (role === 'training' ? 'YTTC trainee' : 'Student')}</p></div><button type="button" onClick={() => navigate(phoneApp ? '/profile' : `/${role || 'student'}`)} className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm text-stone-700 hover:bg-stone-100 dark:text-stone-200 dark:hover:bg-stone-800 cursor-pointer"><UserRound size={15} aria-hidden="true" />{phoneApp ? 'View profile' : 'My dashboard'}</button><button type="button" onClick={() => void signOut()} className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm text-rose-700 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950/50 cursor-pointer"><LogOut size={15} aria-hidden="true" />Logout</button></div>}</nav>}
  </header>
  {phoneApp && <PhoneTabBar home={`/${role}`} activeHref={activeHref} unreadChats={unreadChats} name={displayName} photo={profile?.photo ?? null} onNavigate={navigate} />}
  </>;
}
