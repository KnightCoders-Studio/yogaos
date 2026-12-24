'use client';
import { canOpenStaffPath, staffAccess, staffHome } from '../lib/staff-access';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useAuth } from '../context/auth-context';
import { useTheme } from '../context/theme-context';
import { Toast, NotificationBell } from '@yogaos/ui';
import {
  Menu,
  X,
  Sun,
  Moon,
  LogOut,
  LayoutDashboard,
  Calendar,
  Users,
  GraduationCap,
  BookOpen,
  Wallet,
  Settings,
  Layers,
  Film,
  ClipboardCheck,
  Building2,
  UserCheck,
  ChevronDown,
  MessageSquare,
  Bell,
  ShoppingBag,
  ScanFace,
} from 'lucide-react';
const API_BASE = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/v1').replace(/\/$/, '');
const operations = [
  ['Dashboard', '/dashboard', LayoutDashboard],
  ['Chats', '/chats', MessageSquare],
  ['Reminders', '/reminders', Bell],
  ['Students', '/students', Users],
  ['Payments & invoices', '/billing/invoices', Wallet],
  ['YTTC management', '/yttc', GraduationCap],
  ['Schedule', '/classes/schedule', Calendar],
  ['Admissions & recruitment', '/admissions', GraduationCap],
  ['Classes & batches', '/classes', BookOpen],
  ['Attendance', '/instructor/attendance', ClipboardCheck],
  ['Face attendance', '/face-attendance', ScanFace],
  ['Join requests & payments', '/website/registrations', ClipboardCheck],
  ['Inventory & Shop', '/inventory', ShoppingBag],
  ['Institute Management', '/institute', Building2],
  ['Teachers', '/teachers', UserCheck],
  ['Leads', '/leads', Users],
  ['Refunds & payment setup', '/billing', Wallet],
  ['Finance summary', '/finance', Wallet],
  ['Teacher payroll', '/payroll', Wallet],
  ['Teacher attendance', '/payroll/attendance', UserCheck],
  ['Asana Library', '/asana-library', BookOpen],
  ['Sequences', '/sequences-v2', Layers],
  ['Media Library', '/media-library', Film],
  ['Website Builder', '/website', Building2],
  ['Reports', '/reports', LayoutDashboard],
  ['Studio Settings', '/settings', Settings],
] as const;
const teaching = [
  ['Dashboard', '/instructor', LayoutDashboard],
  ['Attendance', '/instructor/attendance', ClipboardCheck],
  ['Face attendance', '/face-attendance', ScanFace],
  ['Schedule', '/instructor#schedule', Calendar],
  ['My Batches', '/instructor#batches', GraduationCap],
  ['Resources', '/instructor/resources', BookOpen],
  ['Earnings', '/instructor#earnings', Wallet],
] as const;
const operationSections = [
  { id: 'classes', label: 'Students & classes', Icon: Users, hrefs: ['/chats', '/reminders', '/students', '/classes/schedule', '/classes', '/instructor/attendance', '/face-attendance', '/website/registrations'] },
  { id: 'programs', label: 'Programs & people', Icon: GraduationCap, hrefs: ['/yttc', '/admissions', '/teachers', '/leads'] },
  { id: 'finance', label: 'Payments & payroll', Icon: Wallet, hrefs: ['/finance', '/billing/invoices', '/billing', '/payroll', '/payroll/attendance'] },
  { id: 'studio', label: 'Studio & Resources', Icon: Building2, hrefs: ['/inventory', '/institute', '/asana-library', '/sequences-v2', '/media-library', '/website', '/reports', '/settings'] },
] as const;
const teachingSections = [
  { id: 'teaching', label: 'My teaching', Icon: GraduationCap, hrefs: ['/chats', '/reminders', '/instructor/sequences', '/teaching', '/classes/schedule'] },
  { id: 'resources', label: 'Studio & Resources', Icon: BookOpen, hrefs: ['/asana-library', '/sequences-v2', '/media-library'] },
] as const;
export function NavHeader() {
  const { user, token, activeRole, activeTenantId, memberships, switchTenant, logout, isLoading } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [expandedGroup, setExpandedGroup] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [unreadChats, setUnreadChats] = useState(0);
  const [dueReminders, setDueReminders] = useState(0);
  const [currentHash, setCurrentHash] = useState('');
  const [delegatedInstructorQuery, setDelegatedInstructorQuery] = useState('');
  useEffect(() => {
    if (!token || !activeTenantId) {
      setUnreadChats(0);
      setDueReminders(0);
      return;
    }
    const base = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/v1').replace(/\/$/, '');
    const loadUnread = () => {
      void fetch(`${base}/chats/unread-count`, {
        headers: { Authorization: `Bearer ${token}`, 'X-Tenant-Id': activeTenantId },
        cache: 'no-store',
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          const val = j?.data?.totalUnread ?? j?.totalUnread;
          if (typeof val === 'number') setUnreadChats(val);
        })
        .catch(() => {});
      void fetch(`${base}/reminders/due-summary`, {
        headers: { Authorization: `Bearer ${token}`, 'X-Tenant-Id': activeTenantId },
        cache: 'no-store',
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          const d = j?.data ?? j;
          const cnt = Number(d?.dueCount ?? 0);
          if (Number.isFinite(cnt)) setDueReminders(cnt);
        })
        .catch(() => {});
    };
    loadUnread();
    const onUnread = (e: Event) => {
      const val = (e as CustomEvent<{ totalUnread?: number }>)?.detail?.totalUnread;
      if (typeof val === 'number') setUnreadChats(val);
    };
    const onRemindersChanged = () => loadUnread();
    window.addEventListener('yogaos-chats-unread', onUnread);
    window.addEventListener('yogaos-reminders-changed', onRemindersChanged);
    const id = setInterval(loadUnread, 15000);
    return () => {
      window.removeEventListener('yogaos-chats-unread', onUnread);
      window.removeEventListener('yogaos-reminders-changed', onRemindersChanged);
      clearInterval(id);
    };
  }, [token, activeTenantId, path]);
  useEffect(() => {
    const syncLocation = () => {
      setCurrentHash(window.location.hash || '');
      const params = new URLSearchParams(window.location.search);
      const instructorId = window.location.pathname === '/instructor' ? params.get('instructorId') : null;
      setDelegatedInstructorQuery(instructorId ? `?instructorId=${encodeURIComponent(instructorId)}` : '');
    };
    syncLocation();
    window.addEventListener('hashchange', syncLocation);
    window.addEventListener('popstate', syncLocation);
    return () => {
      window.removeEventListener('hashchange', syncLocation);
      window.removeEventListener('popstate', syncLocation);
    };
  }, [path]);
  useEffect(() => {
    setProfileMenuOpen(false);
  }, [path, currentHash]);
  const isDelegatedTeacherView = activeRole === 'OWNER' && path === '/instructor' && Boolean(delegatedInstructorQuery);
  const isDelegatedStudentView = activeRole === 'OWNER' && /^\/students\/[^/]+\/dashboard$/.test(path);
  const isSequenceEditor = /^\/sequences-v2\/[^/]+$/.test(path) || /^\/asana-library\/timeline\/[^/]+$/.test(path);
  const instructor = activeRole === 'INSTRUCTOR' || activeRole === 'THERAPIST' || isDelegatedTeacherView;
  const access = staffAccess(memberships.find((m) => m.tenantId === activeTenantId));
  if (isDelegatedStudentView) return null;
  const links = instructor
    ? teaching.filter(([, href]) => !(isDelegatedTeacherView && href === '/instructor#earnings'))
    : operations.filter(([, href]) => canOpenStaffPath(activeRole, access, href) && (href !== '/website/registrations' || activeRole === 'OWNER'));
  const resolveHref = (href: string) => {
    if (path === '/instructor' && delegatedInstructorQuery && href.startsWith('/instructor')) {
      const hashIdx = href.indexOf('#');
      if (hashIdx >= 0) {
        return `/instructor${delegatedInstructorQuery}${href.slice(hashIdx)}`;
      }
      if (href === '/instructor') return `/instructor${delegatedInstructorQuery}`;
    }
    return href;
  };
  const activeHref = instructor
    ? (() => {
        if (path === '/instructor') {
          if (currentHash === '#schedule') return '/instructor#schedule';
          if (currentHash === '#batches' || currentHash === '#my-batches' || currentHash === '#assigned-courses') return '/instructor#batches';
          if (currentHash === '#earnings' && !isDelegatedTeacherView) return '/instructor#earnings';
          if (currentHash === '#account' || currentHash === '#instructor-profile') return '/instructor#account';
          return '/instructor';
        }
        if (path === '/instructor/attendance' || path.startsWith('/classes/sessions/')) return '/instructor/attendance';
        if (path === '/classes/schedule' || path.startsWith('/classes/schedule/')) return '/instructor#schedule';
        if (path === '/teaching' || path.startsWith('/teaching/')) return '/instructor#batches';
        if (
          path.startsWith('/instructor/resources') ||
          path.startsWith('/instructor/sequences') ||
          path.startsWith('/sequences-v2') ||
          path.startsWith('/asana-library') ||
          path.startsWith('/media-library')
        ) {
          return '/instructor/resources';
        }
        return undefined;
      })()
    : path === '/instructor' && (currentHash === '#account' || currentHash === '#instructor-profile')
      ? '/instructor#account'
      : links
          .filter(([, href]) => !href.includes('#') && (path === href || path.startsWith(`${href}/`)))
          .sort((a, b) => b[1].length - a[1].length)[0]?.[1];
  const primaryLink = links.find(([, href]) => href === (instructor ? '/instructor' : '/dashboard')) ?? links[0];
  const PrimaryIcon = primaryLink?.[2] ?? LayoutDashboard;
  const sections = (instructor ? [] : operationSections)
    .map((section) => ({
      ...section,
      links: links.filter((link) => link[1] !== primaryLink?.[1] && section.hrefs.some((href) => href === link[1])),
    }))
    .filter((section) => section.links.length > 0);
  const activeSection = sections.find((section) => section.links.some((link) => link[1] === activeHref));
  const home = user ? staffHome(activeRole) : '/';
  return (
    <header className="sticky top-0 z-40 border-b border-stone-200/85 bg-white/90 shadow-2xs backdrop-blur-md dark:border-stone-800 dark:bg-stone-950/90">
      <div className="mx-auto flex max-w-screen-2xl items-center gap-2 px-3 py-2.5 sm:gap-3 sm:px-5">
        <button
          aria-expanded={open}
          aria-label="Toggle navigation"
          onClick={() => {
            if (!open) setExpandedGroup(activeSection?.id ?? sections[0]?.id ?? null);
            setOpen(!open);
          }}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-stone-200/90 bg-white/80 text-stone-700 transition-all hover:bg-stone-100 hover:border-stone-300 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 dark:hover:bg-stone-800 cursor-pointer"
        >
          {open ? <X size={18} /> : <Menu size={18} />}
        </button>
        <Link
          href={home}
          className="mr-auto inline-flex items-center gap-2 font-semibold tracking-tight text-stone-900 dark:text-stone-100"
        >
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-600 to-emerald-800 text-xs font-bold text-white shadow-xs">
            Y
          </span>
          <span className="text-emerald-800 dark:text-emerald-300">
            YogaOS <span className="hidden sm:inline font-medium text-stone-600 dark:text-stone-400">{instructor ? 'Instructor' : 'Management'}</span>
          </span>
        </Link>
        {user && memberships.length > 0 && (
          <select
            aria-label="Institute"
            className={`${memberships.length > 1 ? '' : 'hidden sm:block '}h-9 min-w-0 max-w-36 rounded-xl border border-stone-200/90 bg-stone-50/80 px-2.5 text-xs font-medium text-stone-800 transition-colors hover:border-stone-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/35 sm:max-w-64 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 cursor-pointer`}
            value={activeTenantId || ''}
            onChange={async (e) => {
              setError('');
              try {
                await switchTenant(e.target.value);
                const m = memberships.find((x) => x.tenantId === e.target.value);
                router.replace(staffHome(m?.role));
                setOpen(false);
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Cannot switch institute');
              }
            }}
          >
            {memberships.map((m) => (
              <option key={m.id} value={m.tenantId}>
                {m.organizationName} · {m.role}
              </option>
            ))}
          </select>
        )}
        {user && instructor && (
          <Link
            href="/chats"
            aria-label="Chats"
            className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 ${
              path === '/chats' || path.startsWith('/chats/')
                ? 'border-emerald-600 bg-emerald-700 text-white'
                : 'border-stone-200/80 bg-white/70 text-stone-700 hover:bg-stone-100 hover:text-emerald-800 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 dark:hover:bg-stone-800'
            }`}
          >
            <MessageSquare size={15} aria-hidden="true" />
            <span className="hidden sm:inline">Chats</span>
            {unreadChats > 0 && (
              <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white shadow-2xs">
                {unreadChats}
              </span>
            )}
          </Link>
        )}
        {token && activeTenantId && <NotificationBell apiBase={API_BASE} token={token} tenantId={activeTenantId} onOpen={(href) => router.push(href)} />}
        <button
          aria-label="Toggle theme"
          onClick={toggleTheme}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-stone-200/80 bg-white/70 text-stone-600 transition-all hover:bg-stone-100 hover:text-stone-900 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 cursor-pointer"
        >
          {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
        </button>
        {!isLoading &&
          (user ? (
            instructor ? (
              <div className="relative">
                <button
                  type="button"
                  aria-label="Profile menu"
                  aria-expanded={profileMenuOpen}
                  aria-haspopup="menu"
                  onClick={() => {
                    setProfileMenuOpen((v) => !v);
                    setOpen(false);
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-stone-200/90 bg-white/80 pl-1.5 pr-2 text-xs font-semibold text-stone-700 transition-all hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 dark:hover:bg-stone-800 cursor-pointer"
                >
                  <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-600 to-emerald-800 text-[10px] font-bold text-white">
                    {(user.fullName || 'U').split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase()}
                  </span>
                  <ChevronDown size={14} aria-hidden="true" />
                </button>
                {profileMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Teacher profile menu"
                    className="animate-popover-enter absolute right-0 top-full z-50 mt-1.5 w-64 space-y-1 rounded-2xl border border-stone-200/90 bg-white/95 p-2 shadow-2xl backdrop-blur-md dark:border-stone-700 dark:bg-stone-900/95"
                  >
                    <div className="border-b border-stone-100 px-2.5 py-2 dark:border-stone-800">
                      <p className="truncate text-sm font-semibold text-stone-900 dark:text-stone-100">{user.fullName}</p>
                      <p className="truncate text-[11px] text-stone-500 dark:text-stone-400">{activeRole || 'Instructor'} · {user.email}</p>
                    </div>
                    <Link
                      role="menuitem"
                      href={resolveHref('/instructor#account')}
                      onClick={() => {
                        setCurrentHash('#account');
                        setProfileMenuOpen(false);
                      }}
                      className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm text-stone-700 hover:bg-stone-100 dark:text-stone-200 dark:hover:bg-stone-800"
                    >
                      <Users size={15} aria-hidden="true" />
                      <span>Account &amp; Profile</span>
                    </Link>
                    <Link
                      role="menuitem"
                      href="/reminders"
                      onClick={() => setProfileMenuOpen(false)}
                      className="flex items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-sm text-stone-700 hover:bg-stone-100 dark:text-stone-200 dark:hover:bg-stone-800"
                    >
                      <span className="flex items-center gap-2.5">
                        <Bell size={15} aria-hidden="true" />
                        <span>Reminders</span>
                      </span>
                      {dueReminders > 0 && (
                        <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-600 px-1 text-[10px] font-bold text-white">
                          {dueReminders}
                        </span>
                      )}
                    </Link>
                    <div className="my-1 border-t border-stone-100 dark:border-stone-800" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={async () => {
                        await logout();
                        setProfileMenuOpen(false);
                        setOpen(false);
                        router.replace('/login');
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm text-rose-700 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950/50 cursor-pointer"
                    >
                      <LogOut size={15} aria-hidden="true" />
                      <span>Sign out</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <button
                aria-label="Sign out"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-stone-200/90 bg-white/70 text-stone-600 transition-all hover:bg-rose-50 hover:border-rose-200 hover:text-rose-700 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/35 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:bg-rose-950/50 dark:hover:text-rose-300 cursor-pointer"
                onClick={async () => {
                  await logout();
                  setOpen(false);
                  router.replace('/login');
                }}
              >
                <LogOut size={17} />
              </button>
            )
          ) : (
            <Link
              className="inline-flex h-9 items-center rounded-xl bg-emerald-700 px-3.5 text-xs font-semibold text-white hover:bg-emerald-800"
              href="/login"
            >
              Sign in
            </Link>
          ))}
      </div>
      {error && <Toast variant="error" onClose={() => setError('')}>{error}</Toast>}
      {user && links.length > 0 && !isSequenceEditor && (
        <nav
          aria-label="Quick navigation"
          className="flex gap-1.5 overflow-x-auto border-t border-stone-200/75 px-3 py-2 text-xs md:gap-2 md:px-5 md:text-sm dark:border-stone-800/80"
        >
          {links.slice(0, instructor ? 5 : 6).map(([label, href]) => (
            <Link
              key={href}
              href={resolveHref(href)}
              aria-current={activeHref === href ? 'page' : undefined}
              onClick={() => {
                const hashIdx = href.indexOf('#');
                setCurrentHash(hashIdx >= 0 ? href.slice(hashIdx) : '');
              }}
              className={`inline-flex min-h-[34px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-1.5 font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 ${
                activeHref === href
                  ? 'bg-emerald-700 text-white shadow-xs dark:bg-emerald-600'
                  : 'text-stone-600 hover:bg-stone-100/90 hover:text-stone-900 dark:text-stone-300 dark:hover:bg-stone-800/80 dark:hover:text-stone-100'
              }`}
            >
              <span>{label}</span>
              {href === '/chats' && unreadChats > 0 && (
                <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white shadow-2xs">
                  {unreadChats}
                </span>
              )}
              {href === '/reminders' && dueReminders > 0 && (
                <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-600 px-1 text-[10px] font-bold text-white shadow-2xs">
                  {dueReminders}
                </span>
              )}
            </Link>
          ))}
        </nav>
      )}
      {open && (
        <nav
          aria-label="Management navigation"
          className="animate-drawer-left absolute left-0 top-full max-h-[calc(100dvh-7rem)] w-[min(22rem,calc(100vw-1rem))] space-y-3 overflow-y-auto rounded-br-2xl border border-t-0 border-stone-200/90 bg-white/95 p-4 shadow-2xl backdrop-blur-md dark:border-stone-800 dark:bg-stone-900/95"
        >
          {user ? (
            <>
              <p className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
                {user.fullName} · {activeRole || 'Onboarding'}
              </p>
              {instructor ? (
                <div className="space-y-1">
                  {links.map(([label, href, Icon]) => (
                    <Link
                      key={href}
                      href={resolveHref(href)}
                      aria-current={activeHref === href ? 'page' : undefined}
                      onClick={() => {
                        const hashIdx = href.indexOf('#');
                        setCurrentHash(hashIdx >= 0 ? href.slice(hashIdx) : '');
                        setOpen(false);
                      }}
                      className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors ${activeHref === href ? 'bg-emerald-700 font-semibold text-white shadow-xs' : 'text-stone-700 hover:bg-stone-100 dark:text-stone-200 dark:hover:bg-stone-800'}`}
                    >
                      <Icon size={17} aria-hidden="true" />
                      <span className="flex-1">{label}</span>
                    </Link>
                  ))}
                </div>
              ) : (
              <>
              {primaryLink && (
                <Link
                  href={primaryLink[1]}
                  aria-current={activeHref === primaryLink[1] ? 'page' : undefined}
                  onClick={() => setOpen(false)}
                  className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-all ${activeHref === primaryLink[1] ? 'bg-emerald-700 text-white shadow-xs' : 'hover:bg-stone-100 dark:hover:bg-stone-800'}`}
                >
                  <PrimaryIcon size={18} aria-hidden="true" />
                  {primaryLink[0]}
                </Link>
              )}
              <div className="space-y-2">
                {sections.map((section) => {
                  const expanded = expandedGroup === section.id;
                  const containsActive = section.links.some((link) => link[1] === activeHref);
                  return (
                    <section key={section.id} className="overflow-hidden rounded-2xl border border-stone-200/90 dark:border-stone-700/80">
                      <button
                        type="button"
                        aria-expanded={expanded}
                        aria-controls={`nav-group-${section.id}`}
                        onClick={() => setExpandedGroup(expanded ? null : section.id)}
                        className={`flex w-full items-center gap-3 px-3.5 py-3 text-left text-sm font-semibold transition-colors cursor-pointer ${containsActive ? 'bg-emerald-50/90 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200' : 'hover:bg-stone-50 dark:hover:bg-stone-800/70'}`}
                      >
                        <section.Icon size={18} aria-hidden="true" />
                        <span className="flex-1">{section.label}</span>
                        <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-stone-600 dark:bg-stone-800 dark:text-stone-400">{section.links.length}</span>
                        <ChevronDown size={16} aria-hidden="true" className={`transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`} />
                      </button>
                      <div
                        id={`nav-group-${section.id}`}
                        className="yoga-accordion-content"
                        data-open={expanded ? 'true' : 'false'}
                      >
                        <div className="yoga-accordion-inner">
                          <div className="space-y-0.5 border-t border-stone-200/80 p-2 dark:border-stone-700/80">
                            {section.links.map(([label, href, Icon]) => (
                              <Link
                                key={href}
                                href={resolveHref(href)}
                                aria-current={activeHref === href ? 'page' : undefined}
                                onClick={() => {
                                  if (href === '/instructor') setCurrentHash('');
                                  setOpen(false);
                                }}
                                className={`flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition-colors ${activeHref === href ? 'bg-emerald-700 font-semibold text-white shadow-2xs' : 'text-stone-700 hover:bg-stone-100 dark:text-stone-200 dark:hover:bg-stone-800'}`}
                              >
                                <Icon size={16} aria-hidden="true" />
                                <span className="flex-1">{label}</span>
                                {href === '/chats' && unreadChats > 0 && (
                                  <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                                    {unreadChats}
                                  </span>
                                )}
                                {href === '/reminders' && dueReminders > 0 && (
                                  <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-600 px-1 text-[10px] font-bold text-white">
                                    {dueReminders}
                                  </span>
                                )}
                              </Link>
                            ))}
                          </div>
                        </div>
                      </div>
                    </section>
                  );
                })}
              </div>
              </>
              )}
              {/* Profile Card (below module list in drawer) */}
              <div className="border-t border-stone-200/80 pt-3 dark:border-stone-700">
                <Link
                  href={resolveHref('/instructor#account')}
                  onClick={() => {
                    setCurrentHash('#account');
                    setOpen(false);
                  }}
                  className="flex items-center gap-3 rounded-2xl border border-stone-200/90 bg-stone-50/80 p-3 transition-all hover:border-emerald-500/70 hover:bg-emerald-50/60 dark:border-stone-700 dark:bg-stone-800/70 dark:hover:border-emerald-600"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-emerald-600 to-emerald-800 text-xs font-bold text-white shadow-xs">
                    {(user.fullName || 'U')
                      .split(/\s+/)
                      .map((p) => p[0])
                      .slice(0, 2)
                      .join('')
                      .toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-stone-900 dark:text-stone-100">
                      {user.fullName}
                    </span>
                    <span className="block truncate text-[11px] text-stone-500 dark:text-stone-400">
                      {activeRole || 'Member'} · {user.email}
                    </span>
                  </span>
                </Link>
              </div>
              {!activeRole && user.canCreateStudio && (
                <Link href="/dashboard" onClick={() => setOpen(false)} className="block pt-1 text-sm font-semibold text-emerald-700 hover:underline">
                  Set up studio
                </Link>
              )}
            </>
          ) : (
            <>
              <Link href="/login" onClick={() => setOpen(false)} className="block rounded-xl p-2.5 text-sm font-medium hover:bg-stone-100 dark:hover:bg-stone-800">
                Staff sign in
              </Link>
              <Link href="/register" onClick={() => setOpen(false)} className="block rounded-xl p-2.5 text-sm font-medium hover:bg-stone-100 dark:hover:bg-stone-800">
                Create institute
              </Link>
            </>
          )}
        </nav>
      )}
    </header>
  );
}
