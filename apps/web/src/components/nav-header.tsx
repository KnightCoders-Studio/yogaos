'use client';

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '../context/auth-context';
import { useTheme } from '../context/theme-context';
import { getApiClient } from '@yogaos/api-client';
import { Badge, Button } from '@yogaos/ui';
import {
  Menu,
  X,
  ChevronDown,
  Building2,
  LayoutDashboard,
  Calendar,
  BookOpen,
  ClipboardCheck,
  Tablet,
  Users,
  UserCheck,
  Award,
  Sparkles,
  Layers,
  Film,
  Settings,
  LogOut,
  Sun,
  Moon,
  Wallet,
  CreditCard,
  Flame,
  PlusCircle,
} from 'lucide-react';

export function NavHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, memberships, activeTenantId, activeRole, logout, switchTenant } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [portalSection, setPortalSection] = useState<string>('overview');
  const [studentSession, setStudentSession] = useState<{
    token: string;
    fullName: string;
    studioName: string;
    walletCredits: number;
    hasUnlimitedPass: boolean;
  } | null>(null);

  useEffect(() => {
    const syncSection = () => {
      if (typeof window === 'undefined') return;
      const params = new URLSearchParams(window.location.search);
      const sec = params.get('section') || 'overview';
      setPortalSection(sec);
    };
    const onCustomSection = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail) setPortalSection(detail);
    };
    syncSection();
    window.addEventListener('popstate', syncSection);
    window.addEventListener('yogaos-portal-section', onCustomSection);
    return () => {
      window.removeEventListener('popstate', syncSection);
      window.removeEventListener('yogaos-portal-section', onCustomSection);
    };
  }, [pathname]);

  const studentNavItems = useMemo(
    () => [
      { id: 'overview', label: 'Overview', href: '/portal', icon: LayoutDashboard },
      { id: 'classes', label: 'My Classes', href: '/portal?section=classes', icon: Calendar },
      { id: 'book', label: 'Book Class', href: '/portal?section=book', icon: PlusCircle },
      { id: 'history', label: 'History & Streak', href: '/portal?section=history', icon: Flame },
      { id: 'pricing', label: 'Plans & Pricing', href: '/portal?section=pricing', icon: CreditCard },
      { id: 'fees', label: 'Fees & Receipts', href: '/portal?section=fees', icon: Wallet },
    ],
    []
  );

  const navigateStudentSection = (id: string, href: string) => {
    setPortalSection(id);
    setDrawerOpen(false);
    window.dispatchEvent(new CustomEvent('yogaos-portal-section', { detail: id }));
    if (pathname === '/portal' && typeof window !== 'undefined') {
      window.history.pushState({}, '', href);
    } else {
      router.push(href);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const syncStudentSession = async () => {
      if (typeof window === 'undefined') return;
      const tok = localStorage.getItem('yogaos_student_token');
      if (!tok) {
        if (!cancelled) setStudentSession(null);
        return;
      }
      const rawProfile = localStorage.getItem('yogaos_student_profile');
      if (rawProfile) {
        try {
          const parsed = JSON.parse(rawProfile);
          if (parsed?.fullName && typeof parsed.walletCredits === 'number' && !cancelled) {
            setStudentSession({
              token: tok,
              fullName: parsed.fullName,
              studioName: parsed.studioName || 'Studio',
              walletCredits: parsed.walletCredits,
              hasUnlimitedPass: !!parsed.hasUnlimitedPass,
            });
            return;
          }
        } catch {
          // fallback to API fetch
        }
      }
      try {
        const dash = await getApiClient().getStudentPortalDashboard(tok);
        if (cancelled) return;
        const prof = {
          fullName: dash.student.fullName,
          studioName: dash.studio.name,
          walletCredits: dash.wallet?.totalAvailableCredits ?? 0,
          hasUnlimitedPass: !!dash.wallet?.hasUnlimitedPass,
        };
        localStorage.setItem('yogaos_student_profile', JSON.stringify(prof));
        setStudentSession({ token: tok, ...prof });
      } catch {
        if (!cancelled) setStudentSession(null);
      }
    };

    syncStudentSession();
    window.addEventListener('storage', syncStudentSession);
    window.addEventListener('yogaos-student-auth-changed', syncStudentSession);
    return () => {
      cancelled = true;
      window.removeEventListener('storage', syncStudentSession);
      window.removeEventListener('yogaos-student-auth-changed', syncStudentSession);
    };
  }, [pathname]);

  const handleStudentSignOut = () => {
    const tok = localStorage.getItem('yogaos_student_token');
    localStorage.removeItem('yogaos_student_token');
    localStorage.removeItem('yogaos_student_profile');
    setStudentSession(null);
    setDrawerOpen(false);
    window.dispatchEvent(new Event('yogaos-student-auth-changed'));
    router.push('/login');
    if (tok) {
      void getApiClient().logoutStudentPortal(tok).catch(() => {});
    }
  };

  const isStudentView =
    !!studentSession && (!user || pathname?.startsWith('/portal') || pathname?.startsWith('/join/'));

  const activeOrg = memberships.find((m) => m.tenantId === activeTenantId);
  const isOwnerOrManager = activeRole === 'OWNER' || activeRole === 'MANAGER';

  const navSections = useMemo(() => {
    const sections = [
      {
        id: 'operations',
        title: 'Operations',
        icon: LayoutDashboard,
        items: [
          ...(activeRole !== 'INSTRUCTOR'
            ? [{ label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard }]
            : []),
          { label: 'Schedule', href: '/classes/schedule', icon: Calendar },
          { label: 'Classes & Batches', href: '/classes', icon: BookOpen },
          { label: 'Bookings & Walk-Ins', href: '/bookings', icon: ClipboardCheck },
          ...(activeRole !== 'INSTRUCTOR'
            ? [{ label: 'Self Check-In Kiosk', href: '/kiosk', icon: Tablet }]
            : []),
          ...(activeRole === 'OWNER' || activeRole === 'MANAGER' || activeRole === 'RECEPTIONIST'
            ? [
                { label: 'Payroll & Fees', href: '/payroll', icon: Wallet },
                { label: 'Plans & Pricing', href: '/memberships/plans', icon: CreditCard },
              ]
            : []),
        ],
      },
      {
        id: 'people',
        title: 'People & CRM',
        icon: Users,
        items: [
          { label: 'Students', href: '/students', icon: Users },
          { label: 'Teachers & Profiles', href: '/teachers', icon: UserCheck },
          { label: 'Leads & Enquiries', href: '/leads', icon: UserCheck },
          { label: 'Instructor Hub', href: '/instructor', icon: Award },
        ],
      },
      {
        id: 'practice',
        title: 'Practice & Conductor',
        icon: Sparkles,
        items: [
          { label: 'Asana Library', href: '/asana-library', icon: Sparkles },
          { label: 'Sequences', href: '/sequences', icon: Layers },
          { label: 'Media Library', href: '/media-library', icon: Film },
        ],
      },
    ];

    if (isOwnerOrManager) {
      sections.push({
        id: 'admin',
        title: 'Administration',
        icon: Settings,
        items: [{ label: 'Studio Settings', href: '/settings', icon: Settings }],
      });
    }

    return sections;
  }, [isOwnerOrManager, activeRole]);

  const isRouteActive = (href: string) => {
    if (href === '/dashboard') return pathname === '/dashboard';
    if (href === '/classes') return pathname === '/classes' || pathname.startsWith('/classes/batches');
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  // Track which submenu dropdowns are open; auto-open the active route's section
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    operations: true,
    people: false,
    practice: false,
    admin: false,
  });

  useEffect(() => {
    setDrawerOpen(false);
    const activeSec = navSections.find((sec) => sec.items.some((item) => isRouteActive(item.href)));
    if (activeSec) {
      setOpenSections((prev) => ({ ...prev, [activeSec.id]: true }));
    }
  }, [pathname, navSections]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const toggleSection = (id: string) => {
    setOpenSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const staffQuickLinks = useMemo(() => {
    if (activeRole === 'INSTRUCTOR') {
      return [
        { label: 'Instructor Hub', href: '/instructor', icon: Award },
        { label: 'Schedule', href: '/classes/schedule', icon: Calendar },
        { label: 'Classes', href: '/classes', icon: BookOpen },
        { label: 'Sequences', href: '/sequences', icon: Layers },
        { label: 'Asana Library', href: '/asana-library', icon: Sparkles },
      ];
    }
    const links = [
      { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
      { label: 'Schedule', href: '/classes/schedule', icon: Calendar },
      { label: 'Classes', href: '/classes', icon: BookOpen },
      { label: 'Bookings', href: '/bookings', icon: ClipboardCheck },
      { label: 'Students', href: '/students', icon: Users },
      { label: 'Teachers', href: '/teachers', icon: UserCheck },
    ];
    if (activeRole === 'OWNER' || activeRole === 'MANAGER' || activeRole === 'RECEPTIONIST') {
      links.push(
        { label: 'Plans', href: '/memberships/plans', icon: CreditCard },
        { label: 'Payroll & Fees', href: '/payroll', icon: Wallet }
      );
    }
    if (isOwnerOrManager) {
      links.push({ label: 'Settings', href: '/settings', icon: Settings });
    }
    return links;
  }, [activeRole, isOwnerOrManager]);

  return (
    <>
      {/* Clean Minimal Top Header */}
      <header className="sticky top-0 z-40 w-full border-b border-stone-200 bg-white/95 backdrop-blur-md transition-colors duration-200 dark:border-stone-800 dark:bg-stone-900/95">
        <div className="flex h-14 w-full items-center justify-between px-3 sm:px-6 lg:px-8">
          {/* Left: Menu Button + Brand */}
          <div className="flex items-center gap-3 min-w-0">
            {(user || isStudentView) && (
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                aria-label="Open Navigation Menu"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-700 transition-all hover:bg-stone-100 hover:text-stone-900 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200 dark:hover:bg-stone-700 cursor-pointer shrink-0"
              >
                <Menu className="h-4 w-4" />
              </button>
            )}

            <Link
              href={isStudentView ? '/portal' : user ? '/dashboard' : '/'}
              onClick={() => {
                if (isStudentView) {
                  setPortalSection('overview');
                  window.dispatchEvent(new CustomEvent('yogaos-portal-section', { detail: 'overview' }));
                }
              }}
              className="flex items-center gap-2 transition-opacity hover:opacity-90 shrink-0"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-600 text-white shadow-sm shadow-emerald-600/30">
                <span className="h-2 w-2 rounded-full bg-white animate-pulse" />
              </span>
              <span className="text-base font-bold tracking-tight text-stone-900 dark:text-stone-100">
                Yoga<span className="text-emerald-600 dark:text-emerald-400">OS</span>
              </span>
            </Link>
          </div>

          {/* Right: Studio Switcher + Theme Toggle + User/Auth */}
          <div className="flex items-center gap-2">
            {user && !isStudentView && memberships.length > 0 && (
              <div className="hidden sm:flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs dark:border-stone-700 dark:bg-stone-800">
                <Building2 className="h-3.5 w-3.5 text-stone-400 shrink-0" />
                <select
                  value={activeTenantId || ''}
                  onChange={(e) => switchTenant(e.target.value)}
                  aria-label="Select Studio Organization"
                  className="max-w-[140px] truncate bg-transparent font-medium text-stone-800 dark:text-stone-100 focus:outline-none cursor-pointer text-xs border-0"
                >
                  {memberships.map((m) => (
                    <option key={m.tenantId} value={m.tenantId}>
                      {m.organizationName}
                    </option>
                  ))}
                </select>
                {activeRole && (
                  <Badge variant={activeRole === 'OWNER' ? 'default' : 'success'} className="text-[10px] px-1.5 py-0">
                    {activeRole}
                  </Badge>
                )}
              </div>
            )}

            {/* Theme Toggle Button */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-700 transition-all hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-800 dark:text-amber-300 dark:hover:bg-stone-700 cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            {isStudentView && studentSession ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => navigateStudentSection('wallet', '/portal?section=wallet')}
                  title="Open Credits Wallet"
                  aria-label="Open Credits Wallet"
                  className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold transition-colors cursor-pointer ${
                    pathname === '/portal' && portalSection === 'wallet'
                      ? 'border-emerald-600 bg-emerald-600 text-white shadow-sm'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900/70 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60'
                  }`}
                >
                  <Wallet className="h-4 w-4 shrink-0" />
                  <span>
                    {studentSession.hasUnlimitedPass ? '∞' : studentSession.walletCredits}
                  </span>
                  <span className="hidden sm:inline font-medium opacity-80">Credits</span>
                </button>
                {user && (
                  <Link href="/dashboard" className="hidden sm:inline-block">
                    <Button variant="outline" size="sm" className="h-9 px-2.5 text-xs">
                      Studio View
                    </Button>
                  </Link>
                )}
                <div className="hidden md:flex items-center gap-1.5 pl-1">
                  <div className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 text-xs font-bold shrink-0">
                    {studentSession.fullName.charAt(0).toUpperCase()}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="max-w-[120px] truncate text-xs font-medium text-stone-700 dark:text-stone-200">
                      {studentSession.fullName}
                    </span>
                    <Badge variant="success" className="text-[10px] px-1.5 py-0">
                      STUDENT
                    </Badge>
                  </div>
                </div>
              </div>
            ) : user ? (
              <div className="flex items-center gap-2">
                <div className="hidden md:flex items-center gap-1.5 pl-1">
                  <div className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 text-xs font-bold shrink-0">
                    {user.fullName ? user.fullName.charAt(0).toUpperCase() : 'U'}
                  </div>
                  <span className="max-w-[110px] truncate text-xs font-medium text-stone-700 dark:text-stone-200">
                    {user.fullName}
                  </span>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Link href="/portal">
                  <Button variant="outline" size="sm" className="h-9 px-3 text-xs">
                    Student Portal
                  </Button>
                </Link>
                <Link href="/login">
                  <Button variant="outline" size="sm" className="h-9 px-3 text-xs">
                    Sign In
                  </Button>
                </Link>
                <Link href="/register">
                  <Button variant="primary" size="sm" className="h-9 px-3 text-xs">
                    Register
                  </Button>
                </Link>
              </div>
            )}
          </div>
        </div>

        {/* Simple 1-Click Quick Navigation Bar (no hunting inside menus) */}
        {(isStudentView && studentSession) || user ? (
          <nav
            aria-label="Quick Navigation"
            className="flex items-center gap-1.5 overflow-x-auto border-t border-stone-200/80 bg-stone-50/75 px-3 py-1.5 sm:px-6 lg:px-8 dark:border-stone-800/80 dark:bg-stone-950/60"
          >
            {isStudentView && studentSession
              ? studentNavItems.map((item) => {
                  const Icon = item.icon;
                  const active = pathname === '/portal' && portalSection === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigateStudentSection(item.id, item.href)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-all duration-150 active:scale-[0.97] cursor-pointer ${
                        active
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'text-stone-600 hover:bg-stone-200/70 hover:text-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 dark:hover:text-white'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })
              : staffQuickLinks.map((item) => {
                  const Icon = item.icon;
                  const active = isRouteActive(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-all duration-150 active:scale-[0.97] ${
                        active
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'text-stone-600 hover:bg-stone-200/70 hover:text-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 dark:hover:text-white'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
          </nav>
        ) : null}
      </header>

      {/* Left Slide-Over Navigation Drawer (Staff Collapsible Submenus OR Student Menu) */}
      {(user || isStudentView) && (
        <div
          className={`fixed inset-0 z-50 ${drawerOpen ? 'pointer-events-auto' : 'pointer-events-none'}`}
          aria-hidden={!drawerOpen}
        >
          {/* Backdrop */}
          <div
            onClick={() => setDrawerOpen(false)}
            className={`fixed inset-0 bg-black/45 backdrop-blur-[1px] transition-opacity duration-200 ease-out ${
              drawerOpen ? 'opacity-100' : 'opacity-0'
            }`}
          />

          {/* Sliding Panel from Left */}
          <aside
            className={`fixed inset-y-0 left-0 flex w-72 sm:w-80 flex-col border-r border-stone-200 bg-white shadow-2xl transform transition-transform duration-200 ease-out dark:border-stone-800 dark:bg-stone-900 ${
              drawerOpen ? 'translate-x-0' : '-translate-x-full'
            }`}
          >
            {/* Drawer Header */}
            <div className="flex h-14 items-center justify-between border-b border-stone-200 px-4 dark:border-stone-800 shrink-0">
              <Link
                href={isStudentView ? '/portal' : '/dashboard'}
                onClick={() => setDrawerOpen(false)}
                className="flex items-center gap-2"
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-600 text-white">
                  <span className="h-2 w-2 rounded-full bg-white" />
                </span>
                <span className="text-base font-bold text-stone-900 dark:text-stone-100">
                  Yoga<span className="text-emerald-600 dark:text-emerald-400">OS</span>
                </span>
              </Link>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close Navigation Menu"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 hover:text-stone-900 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isStudentView && studentSession ? (
              <>
                <div className="border-b border-stone-200 p-3 dark:border-stone-800 shrink-0">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                    Student Portal
                  </div>
                  <div className="mt-1 text-sm font-bold text-stone-900 dark:text-stone-100">
                    {studentSession.fullName}
                  </div>
                  <div className="text-xs text-stone-500 dark:text-stone-400">
                    {studentSession.studioName}
                  </div>
                </div>

                <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1" aria-label="Student Drawer Navigation">
                  {studentNavItems.map((item) => {
                    const Icon = item.icon;
                    const active = pathname === '/portal' && portalSection === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => navigateStudentSection(item.id, item.href)}
                        className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
                          active
                            ? 'bg-emerald-50 text-emerald-800 font-semibold dark:bg-emerald-950/70 dark:text-emerald-300'
                            : 'text-stone-700 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800/80'
                        }`}
                      >
                        <Icon
                          className={`h-4 w-4 shrink-0 ${
                            active ? 'text-emerald-600 dark:text-emerald-400' : 'text-stone-400 dark:text-stone-500'
                          }`}
                        />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </nav>

                <div className="border-t border-stone-200 p-3 pb-4 space-y-2.5 dark:border-stone-800 shrink-0">
                  <button
                    type="button"
                    onClick={toggleTheme}
                    className="flex w-full items-center justify-between rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200 dark:hover:bg-stone-700 cursor-pointer transition-colors"
                  >
                    <span className="flex items-center gap-2">
                      {theme === 'dark' ? (
                        <Moon className="h-3.5 w-3.5 text-amber-300" />
                      ) : (
                        <Sun className="h-3.5 w-3.5 text-amber-500" />
                      )}
                      <span>Theme Mode</span>
                    </span>
                    <span className="rounded bg-white px-2 py-0.5 text-[11px] font-semibold text-stone-700 border border-stone-200 dark:border-stone-600 dark:bg-stone-900 dark:text-stone-200">
                      {theme === 'dark' ? 'Dark' : 'Light'}
                    </span>
                  </button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setDrawerOpen(false);
                      handleStudentSignOut();
                    }}
                    className="w-full text-xs text-red-600 dark:text-red-400"
                  >
                    Sign Out
                  </Button>
                </div>
              </>
            ) : (
              <>
            {/* Active Studio Switcher Inside Drawer */}
            {memberships.length > 0 && (
              <div className="border-b border-stone-200 p-3 dark:border-stone-800 shrink-0">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-400 mb-1.5">
                  Active Studio
                </div>
                <select
                  value={activeTenantId || ''}
                  onChange={(e) => switchTenant(e.target.value)}
                  className="w-full rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1.5 text-xs font-medium text-stone-800 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-100"
                >
                  {memberships.map((m) => (
                    <option key={m.tenantId} value={m.tenantId}>
                      {m.organizationName} ({m.role})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Collapsible Submenu Dropdown Sections */}
            <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1.5" aria-label="Sidebar Navigation">
              {navSections.map((section) => {
                const SectionIcon = section.icon;
                const isOpen = !!openSections[section.id];
                const hasActiveChild = section.items.some((item) => isRouteActive(item.href));

                return (
                  <div key={section.id} className="rounded-lg">
                    <button
                      type="button"
                      onClick={() => toggleSection(section.id)}
                      aria-expanded={isOpen}
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2.5 text-left text-xs font-semibold uppercase tracking-wider transition-colors cursor-pointer ${
                        hasActiveChild
                          ? 'text-emerald-700 bg-emerald-50/60 dark:text-emerald-300 dark:bg-emerald-950/40'
                          : 'text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800/80'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <SectionIcon className="h-4 w-4 shrink-0" />
                        <span>{section.title}</span>
                      </span>
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 transition-transform duration-200 ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>

                    {/* Animated Collapsible Submenu */}
                    <div
                      className={`grid transition-all duration-200 ease-out ${
                        isOpen ? 'grid-rows-[1fr] opacity-100 mt-1' : 'grid-rows-[0fr] opacity-0'
                      }`}
                    >
                      <div className="overflow-hidden">
                        <div className="ml-3 border-l border-stone-200 pl-2.5 space-y-0.5 dark:border-stone-700">
                          {section.items.map((item) => {
                            const Icon = item.icon;
                            const active = isRouteActive(item.href);
                            return (
                              <Link
                                key={item.href}
                                href={item.href}
                                onClick={() => setDrawerOpen(false)}
                                className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors ${
                                  active
                                    ? 'bg-emerald-50 text-emerald-800 font-semibold dark:bg-emerald-950/70 dark:text-emerald-300'
                                    : 'text-stone-700 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800/80'
                                }`}
                              >
                                <Icon
                                  className={`h-4 w-4 shrink-0 ${
                                    active
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-stone-400 dark:text-stone-500'
                                  }`}
                                />
                                <span>{item.label}</span>
                              </Link>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </nav>

            {/* Drawer Footer */}
            <div className="border-t border-stone-200 p-3 pb-4 space-y-2.5 dark:border-stone-800 shrink-0">
              <button
                type="button"
                onClick={toggleTheme}
                className="flex w-full items-center justify-between rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200 dark:hover:bg-stone-700 cursor-pointer transition-colors"
              >
                <span className="flex items-center gap-2">
                  {theme === 'dark' ? (
                    <Moon className="h-3.5 w-3.5 text-amber-300" />
                  ) : (
                    <Sun className="h-3.5 w-3.5 text-amber-500" />
                  )}
                  <span>Theme Mode</span>
                </span>
                <span className="rounded bg-white px-2 py-0.5 text-[11px] font-semibold text-stone-700 border border-stone-200 dark:border-stone-600 dark:bg-stone-900 dark:text-stone-200">
                  {theme === 'dark' ? 'Dark' : 'Light'}
                </span>
              </button>

              <div className="flex items-center justify-between gap-2 pl-8 pr-1">
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-stone-900 dark:text-stone-100">
                    {user?.fullName}
                  </div>
                  <div className="truncate text-[11px] text-stone-500 dark:text-stone-400">
                    {activeOrg ? activeOrg.organizationName : user?.email}
                  </div>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setDrawerOpen(false);
                    void logout();
                    router.push('/login');
                  }}
                  className="text-xs text-red-600 dark:text-red-400 shrink-0"
                >
                  Sign Out
                </Button>
              </div>
            </div>
            </>
            )}
          </aside>
        </div>
      )}
    </>
  );
}
