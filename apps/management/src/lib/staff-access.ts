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
  const financials = allowed('billing:view_financials');
  return {
    manager,
    admissions,
    academics,
    recruitment,
    collect,
    financials,
    invoices: collect || financials,
    voidInvoice: allowed('billing:issue_refund'),
  };
}
