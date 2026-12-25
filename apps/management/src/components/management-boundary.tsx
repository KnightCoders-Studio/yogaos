'use client';
import { Loader } from '@yogaos/ui';
import { canOpenStaffPath, staffAccess, staffHome } from '../lib/staff-access';
import { useAuth } from '../context/auth-context';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import Link from 'next/link';
const publicRoutes = [
  '/',
  '/login',
  '/forgot-password',
  '/reset-password',
  '/verify-sign-in',
  '/unauthorized',
];
const teachingRoutes = [
  '/instructor',
  '/teaching',
  '/face-attendance',
  '/classes/schedule',
  '/classes',
  '/classes/sessions',
  '/bookings/roster',
  '/conductor-v2',
  '/live',
  '/sequences-v2',
  '/asana-library',
  '/media-library',
  '/chats',
  '/reminders',
  '/follow-ups',
];
export function ManagementBoundary({ children }: { children: React.ReactNode }) {
  const { user, activeTenantId, activeRole, isLoading, memberships, switchTenant } = useAuth();
  const path = usePathname();
  const router = useRouter();
  const teaching = activeRole === 'INSTRUCTOR' || activeRole === 'THERAPIST';
  const admin = ['OWNER', 'MANAGER', 'ACCOUNTANT', 'RECEPTIONIST'].includes(activeRole || '');
  const allowedTeaching = teachingRoutes.some((p) => path === p || path.startsWith(p + '/'));
  const access = staffAccess(memberships.find((m) => m.tenantId === activeTenantId));
  const allowedAdmin = admin && canOpenStaffPath(activeRole, access, path);
  const isSequenceEditor = /^\/sequences-v2\/[^/]+$/.test(path) || /^\/asana-library\/timeline\/[^/]+$/.test(path);
  const mainClass = isSequenceEditor ? 'w-full p-0' : 'w-full px-3 py-4 sm:px-6 lg:px-8 sm:py-6';
  // The superadmin has one page and no studio of their own.
  const home = user?.isSuperAdmin && !activeRole ? '/superadmin' : staffHome(activeRole);
  const superadmin = !!user?.isSuperAdmin && path === '/superadmin';
  const redirect = home === '/superadmin' ? !superadmin && !publicRoutes.includes(path) : path === '/dashboard' && home !== '/dashboard';
  useEffect(() => {
    if (!isLoading && redirect) router.replace(home);
  }, [isLoading, redirect, home, router]);
  if (publicRoutes.includes(path)) return <main className={mainClass}>{children}</main>;
  if (isLoading) return <Loader label="Loading secure workspace…" page />;
  if (!user)
    return (
      <main className={mainClass}>
        <div className="mx-auto max-w-lg rounded-2xl border p-8">
          <h1 className="text-2xl font-bold">Staff sign-in required</h1>
          <p className="my-3 text-sm">This website is only for authorized staff and approved instructors.</p>
          <Link className="underline" href="/login">
            Sign in
          </Link>
        </div>
      </main>
    );
  if (redirect) return <p>Opening workspace…</p>;
  if (superadmin || allowedAdmin || (teaching && allowedTeaching))
    return <main key={activeTenantId} className={mainClass}>{children}</main>;
  return (
    <main className={mainClass}>
      <div className="mx-auto max-w-lg space-y-4 rounded-2xl border p-8">
      <h1 className="text-2xl font-bold">Access restricted</h1>
      <p className="text-sm">Your current role does not have access to this page.</p>
      {teaching && (
        <Link className="block underline" href="/instructor">
          Return to instructor dashboard
        </Link>
      )}
      {admin && (
        <Link className="block underline" href={staffHome(activeRole)}>
          Return to your workspace
        </Link>
      )}
      {!activeRole && (
        <Link className="block underline" href="/accept-invite">
          Accept a staff invitation
        </Link>
      )}
      {memberships
        .filter((m) => m.tenantId !== activeTenantId && ['OWNER', 'MANAGER', 'ACCOUNTANT', 'RECEPTIONIST'].includes(m.role))
        .map((m) => (
          <button key={m.id} className="block underline" onClick={() => void switchTenant(m.tenantId)}>
            Switch to {m.organizationName}
          </button>
        ))}
      </div>
    </main>
  );
}
