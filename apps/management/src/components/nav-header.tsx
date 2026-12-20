'use client';
import { staffAccess, staffHome } from '../lib/staff-access';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useAuth } from '../context/auth-context';
import { useTheme } from '../context/theme-context';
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
} from 'lucide-react';
const operations = [
  ['Dashboard', '/dashboard', LayoutDashboard],
  ['Students', '/students', Users],
  ['Payments & invoices', '/billing/invoices', Wallet],
  ['YTTC management', '/yttc', GraduationCap],
  ['Schedule', '/classes/schedule', Calendar],
  ['Admissions & recruitment', '/admissions', GraduationCap],
  ['Classes & batches', '/classes', BookOpen],
  ['Institute Management', '/institute', Building2],
  ['Teachers', '/teachers', UserCheck],
  ['Leads', '/leads', Users],
  ['Billing overview', '/billing', Wallet],
  ['Unified Finance', '/finance', Wallet],
  ['Payroll', '/payroll', Wallet],
  ['Asana Library', '/asana-library', BookOpen],
  ['Sequences', '/sequences-v2', Layers],
  ['Media Library', '/media-library', Film],
  ['Website Builder', '/website', Building2],
  ['Engagement', '/engagement', ClipboardCheck],
  ['Reports & Ops', '/reports', LayoutDashboard],
  ['Studio Settings', '/settings', Settings],
] as const;
const teaching = [
  ['Instructor dashboard', '/instructor', LayoutDashboard],
  ['Assigned courses', '/teaching', GraduationCap],
  ['Schedule', '/classes/schedule', Calendar],
  ['Asana Library', '/asana-library', BookOpen],
  ['Sequences', '/sequences-v2', Layers],
  ['Media Library', '/media-library', Film],
] as const;
const operationSections = [
  { id: 'classes', label: 'Students & classes', Icon: Users, hrefs: ['/students', '/classes/schedule', '/classes'] },
  { id: 'programs', label: 'Programs & people', Icon: GraduationCap, hrefs: ['/yttc', '/admissions', '/teachers', '/leads'] },
  { id: 'finance', label: 'Payments & payroll', Icon: Wallet, hrefs: ['/finance', '/billing/invoices', '/billing', '/payroll'] },
  { id: 'studio', label: 'Studio & Resources', Icon: Building2, hrefs: ['/institute', '/asana-library', '/sequences-v2', '/media-library', '/website', '/engagement', '/reports', '/settings'] },
] as const;
const teachingSections = [
  { id: 'teaching', label: 'My teaching', Icon: GraduationCap, hrefs: ['/teaching', '/classes/schedule'] },
  { id: 'resources', label: 'Studio & Resources', Icon: BookOpen, hrefs: ['/asana-library', '/sequences-v2', '/media-library'] },
] as const;
export function NavHeader() {
  const { user, activeRole, activeTenantId, memberships, switchTenant, logout, isLoading } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [expandedGroup, setExpandedGroup] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [currentHash, setCurrentHash] = useState('');
  const [delegatedInstructorQuery, setDelegatedInstructorQuery] = useState('');
  useEffect(() => {
    const syncLocation = () => {
      setCurrentHash(window.location.hash || '');
      const params = new URLSearchParams(window.location.search);
      const instructorId = window.location.pathname === '/instructor' ? params.get('instructorId') : null;
      setDelegatedInstructorQuery(instructorId ? `?instructorId=${encodeURIComponent(instructorId)}` : '');
    };
    syncLocation();
    window.addEventListener('hashchange', syncLocation);
    return () => window.removeEventListener('hashchange', syncLocation);
  }, [path]);
  const isDelegatedTeacherView = activeRole === 'OWNER' && path === '/instructor' && Boolean(delegatedInstructorQuery);
  const isDelegatedStudentView = activeRole === 'OWNER' && /^\/students\/[^/]+\/dashboard$/.test(path);
  const instructor = activeRole === 'INSTRUCTOR' || activeRole === 'THERAPIST' || isDelegatedTeacherView;
  const showInstructorProfileLink = instructor;
  const owner = (activeRole === 'OWNER' || activeRole === 'MANAGER') && !isDelegatedTeacherView && !isDelegatedStudentView;
  if (isDelegatedStudentView) return null;
  const access = staffAccess(memberships.find((m) => m.tenantId === activeTenantId));
  const menu = instructor
    ? teaching
    : owner
      ? showInstructorProfileLink
        ? ([
            ['Instructor dashboard', '/instructor', LayoutDashboard],
            ['Assigned courses', '/teaching', GraduationCap],
            ...operations.filter((l) => l[1] !== '/dashboard'),
          ] as const)
        : operations
      : activeRole === 'ACCOUNTANT'
        ? operations.filter((l) => ['/billing/invoices', '/billing', '/payroll', '/institute'].includes(l[1]))
        : activeRole === 'RECEPTIONIST'
          ? operations.filter((l) =>
              [
                '/dashboard',
                '/students',
                '/billing/invoices',
                '/classes/schedule',
                '/admissions',
                '/classes',
                '/leads',
              ].includes(l[1]),
            )
          : [];
  const links = menu.filter(([, href]) => {
    if (href === '/admissions') return access.admissions;
    if (href === '/yttc') return access.academics;
    if (href === '/billing/invoices') return access.invoices;
    if (href === '/billing') return access.financials;
    return true;
  });
  const resolveHref = (href: string) => {
    if (href === '/instructor#account' && path === '/instructor' && delegatedInstructorQuery) {
      return `/instructor${delegatedInstructorQuery}#account`;
    }
    if (href === '/instructor' && path === '/instructor' && delegatedInstructorQuery) {
      return `/instructor${delegatedInstructorQuery}`;
    }
    return href;
  };
  const activeHref =
    path === '/instructor' && (currentHash === '#account' || currentHash === '#instructor-profile')
      ? '/instructor#account'
      : links
          .filter(([, href]) => !href.includes('#') && (path === href || path.startsWith(`${href}/`)))
          .sort((a, b) => b[1].length - a[1].length)[0]?.[1];
  const primaryLink = links.find(([, href]) => href === (instructor ? '/instructor' : '/dashboard')) ?? links[0];
  const PrimaryIcon = primaryLink?.[2] ?? LayoutDashboard;
  const sections = (instructor ? teachingSections : operationSections)
    .map((section) => ({
      ...section,
      links: links.filter((link) => link[1] !== primaryLink?.[1] && section.hrefs.some((href) => href === link[1])),
    }))
    .filter((section) => section.links.length > 0);
  const activeSection = sections.find((section) => section.links.some((link) => link[1] === activeHref));
  const home = user ? staffHome(activeRole) : '/';
  return (
    <header className="sticky top-0 z-40 border-b border-stone-200 bg-white/95 dark:border-stone-800 dark:bg-stone-950/95">
      <div className="mx-auto flex max-w-screen-2xl items-center gap-1.5 px-2 py-3 sm:gap-3 sm:px-4">
        <button
          aria-expanded={open}
          aria-label="Toggle navigation"
          onClick={() => {
            if (!open) setExpandedGroup(activeSection?.id ?? sections[0]?.id ?? null);
            setOpen(!open);
          }}
          className="rounded-lg border p-2"
        >
          {open ? <X size={18} /> : <Menu size={18} />}
        </button>
        <Link
          href={home}
          className="mr-auto font-semibold tracking-tight text-emerald-700 dark:text-emerald-300"
        >
          YogaOS <span className="hidden sm:inline">{instructor ? 'Instructor' : 'Management'}</span>
        </Link>
        {user && memberships.length > 0 && (
          <select
            aria-label="Institute"
            className="min-w-0 max-w-36 rounded-lg border bg-transparent p-2 text-xs sm:max-w-64"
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
        <button aria-label="Toggle theme" onClick={toggleTheme} className="p-2">
          {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
        </button>
        {!isLoading &&
          (user ? (
            <button
              aria-label="Sign out"
              className="rounded-lg border p-2"
              onClick={async () => {
                await logout();
                setOpen(false);
                router.replace('/login');
              }}
            >
              <LogOut size={18} />
            </button>
          ) : (
            <Link className="text-sm" href="/login">
              Sign in
            </Link>
          ))}
      </div>
      {error && <p className="px-4 text-sm text-red-600">{error}</p>}
      {user && links.length > 0 && (
        <nav
          aria-label="Quick navigation"
          className="flex gap-1 overflow-x-auto border-t px-2 py-2 text-xs md:gap-4 md:px-5 md:text-sm"
        >
          {links.slice(0, showInstructorProfileLink ? 7 : 6).map(([label, href]) => (
            <Link
              key={href}
              href={resolveHref(href)}
              aria-current={activeHref === href ? 'page' : undefined}
              onClick={() => {
                if (href === '/instructor') setCurrentHash('');
              }}
              className={`whitespace-nowrap rounded-md px-2 py-2 ${activeHref === href ? 'bg-emerald-700 text-white' : ''}`}
            >
              {label}
            </Link>
          ))}
        </nav>
      )}
      {open && (
        <nav
          aria-label="Management navigation"
          className="absolute left-0 top-full max-h-[calc(100dvh-7rem)] w-[min(22rem,calc(100vw-1rem))] space-y-3 overflow-y-auto rounded-br-xl border bg-white p-4 shadow-xl dark:border-stone-800 dark:bg-stone-900"
        >
          {user ? (
            <>
              <p className="mb-3 text-xs uppercase tracking-wider text-stone-500">
                {user.fullName} · {activeRole || 'Onboarding'}
              </p>
              {primaryLink && (
                <Link
                  href={primaryLink[1]}
                  aria-current={activeHref === primaryLink[1] ? 'page' : undefined}
                  onClick={() => setOpen(false)}
                  className={`flex items-center gap-3 rounded-lg px-3 py-3 text-sm font-semibold ${activeHref === primaryLink[1] ? 'bg-emerald-700 text-white' : 'hover:bg-stone-100 dark:hover:bg-stone-800'}`}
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
                    <section key={section.id} className="overflow-hidden rounded-xl border border-stone-200 dark:border-stone-700">
                      <button
                        type="button"
                        aria-expanded={expanded}
                        aria-controls={`nav-group-${section.id}`}
                        onClick={() => setExpandedGroup(expanded ? null : section.id)}
                        className={`flex w-full items-center gap-3 px-3 py-3 text-left text-sm font-semibold ${containsActive ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200' : 'hover:bg-stone-50 dark:hover:bg-stone-800'}`}
                      >
                        <section.Icon size={18} aria-hidden="true" />
                        <span className="flex-1">{section.label}</span>
                        <span className="text-xs font-medium text-stone-500 dark:text-stone-400">{section.links.length}</span>
                        <ChevronDown size={16} aria-hidden="true" className={`transition-transform ${expanded ? 'rotate-180' : ''}`} />
                      </button>
                      {expanded && (
                        <div id={`nav-group-${section.id}`} className="space-y-0.5 border-t border-stone-200 p-2 dark:border-stone-700">
                          {section.links.map(([label, href, Icon]) => (
                            <Link
                              key={href}
                              href={resolveHref(href)}
                              aria-current={activeHref === href ? 'page' : undefined}
                              onClick={() => {
                                if (href === '/instructor') setCurrentHash('');
                                setOpen(false);
                              }}
                              className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm ${activeHref === href ? 'bg-emerald-700 font-semibold text-white' : 'hover:bg-stone-100 dark:hover:bg-stone-800'}`}
                            >
                              <Icon size={16} aria-hidden="true" />
                              {label}
                            </Link>
                          ))}
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>
              {/* Profile Card (below module list in drawer) */}
              <div className="border-t border-stone-200 pt-3 dark:border-stone-700">
                <Link
                  href={resolveHref('/instructor#account')}
                  onClick={() => {
                    setCurrentHash('#account');
                    setOpen(false);
                  }}
                  className="flex items-center gap-3 rounded-xl border border-stone-200 bg-stone-50 p-3 transition-colors hover:border-emerald-500 hover:bg-emerald-50/60 dark:border-stone-700 dark:bg-stone-800/70 dark:hover:border-emerald-600"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-xs font-bold text-white">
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
                <Link href="/dashboard" onClick={() => setOpen(false)}>
                  Set up studio
                </Link>
              )}
            </>
          ) : (
            <>
              <Link href="/login" onClick={() => setOpen(false)} className="block p-2">
                Staff sign in
              </Link>
              <Link href="/register" onClick={() => setOpen(false)} className="block p-2">
                Create institute
              </Link>
            </>
          )}
        </nav>
      )}
    </header>
  );
}
