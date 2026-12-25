import type { MembershipSummary } from '@yogaos/contracts';

export function staffHome(role?: string | null) {
  if (role === 'INSTRUCTOR' || role === 'THERAPIST') return '/instructor';
  if (role === 'ACCOUNTANT') return '/billing/invoices';
  return '/dashboard';
}

export function staffAccess(member?: MembershipSummary) {
  const owner = member?.role === 'OWNER';
  const manager = owner || member?.role === 'MANAGER';
  const instituteWide = owner || !!member?.allBranches;
  const allowed = (permission: string) => owner || !!member?.effectivePermissions?.includes(permission);
  const admissions = instituteWide && allowed('institute:admissions_manage');
  const academics = admissions && allowed('institute:academics_manage');
  const recruitment = instituteWide && allowed('staff:invite');
  const collect = allowed('billing:record_payment');
  const store = instituteWide && allowed('institute:store_manage');
  const financials = allowed('billing:view_financials');
  return {
    manager,
    admissions,
    academics,
    recruitment,
    collect,
    store,
    shopOrders: instituteWide && collect,
    financials,
    invoices: collect || financials,
    voidInvoice: allowed('billing:issue_refund'),
  };
}

type StaffAccess = ReturnType<typeof staffAccess>;
const isUnder = (path: string, base: string) => path === base || path.startsWith(`${base}/`);

/** Pages each limited office role may open. Owners and managers may open every staff page. */
const limitedRolePaths: Record<string, readonly string[]> = {
  ACCOUNTANT: ['/billing', '/payroll', '/institute', '/inventory', '/chats', '/reminders'],
  RECEPTIONIST: ['/dashboard', '/students', '/billing/invoices', '/classes', '/admissions', '/bookings', '/leads', '/kiosk', '/face-attendance', '/chats', '/reminders', '/follow-ups'],
};

/**
 * Single source of truth for which office pages a role may open.
 * Used by the navigation menu and by the route boundary, so a hidden menu item
 * is also blocked when its URL is typed directly.
 */
export function canOpenStaffPath(role: string | null | undefined, access: StaffAccess, path: string): boolean {
  if (!role || isUnder(path, '/superadmin')) return false;
  if (role !== 'OWNER' && role !== 'MANAGER') {
    const allowed = limitedRolePaths[role];
    if (!allowed?.some((base) => isUnder(path, base))) return false;
  }
  if (isUnder(path, '/inventory')) return access.store || access.shopOrders;
  if (isUnder(path, '/yttc')) return access.academics;
  if (isUnder(path, '/admissions')) return access.admissions || access.recruitment;
  if (isUnder(path, '/billing/invoices')) return access.invoices;
  if (isUnder(path, '/billing')) return access.financials;
  return true;
}
