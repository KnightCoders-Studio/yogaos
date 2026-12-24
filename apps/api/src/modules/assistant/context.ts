// The caller as Leo sees it: tenant, role, permissions and branch scope. Every tool and action runs with this.
import { ForbiddenException } from '@nestjs/common';
import { prisma } from '@yogaos/database';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
import { extractUserBranchScope, type BranchScopeContext } from '../../common/utils/branch-scope.util.js';

export type AssistantCtx = {
  user: AuthenticatedUser;
  tenantId: string;
  role: string;
  org: { name: string; timezone: string; currency: string };
  branchScope: BranchScopeContext;
  /** name of the page open on the user's screen, from the page catalog */
  page?: string;
  /** has this permission (owners have all) */
  can: (permission: string) => boolean;
  /** role is one of these */
  isRole: (...roles: string[]) => boolean;
};

export async function buildAssistantCtx(user: AuthenticatedUser): Promise<AssistantCtx> {
  if (!user.activeTenantId || !user.activeRole) throw new ForbiddenException('Select an organization first');
  if (user.portal && user.portal !== 'MANAGEMENT') throw new ForbiddenException('Leo is available in the management console');
  const org = await prisma.organization.findUnique({ where: { id: user.activeTenantId }, select: { name: true, timezone: true, currency: true } });
  if (!org) throw new ForbiddenException('Organization not found');
  const role = user.activeRole;
  const perms = new Set(user.effectivePermissions ?? []);
  return {
    user,
    tenantId: user.activeTenantId,
    role,
    org: { name: org.name, timezone: org.timezone || 'Asia/Kolkata', currency: org.currency || 'INR' },
    branchScope: extractUserBranchScope(user),
    can: (p) => role === 'OWNER' || perms.has(p as never),
    isRole: (...roles) => roles.includes(role),
  };
}

/** Office roles that see front-desk data (students, bookings, enquiries). */
export const FRONT_DESK = ['OWNER', 'MANAGER', 'RECEPTIONIST'] as const;
export const SCHEDULE_ROLES = ['OWNER', 'MANAGER', 'RECEPTIONIST', 'INSTRUCTOR', 'THERAPIST'] as const;

/** YYYY-MM-DD for "now" in the studio's time zone. */
export function todayInTz(tz: string, d = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** UTC instants for the start and end of a calendar day in the studio's time zone. */
export function dayBounds(day: string, tz: string): { start: Date; end: Date } {
  const [y, m, d] = day.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d);
  // offset of tz at that day (minutes): format the UTC instant in tz and compare
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(guess));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
  const offset = asUtc - guess;
  const start = new Date(guess - offset);
  return { start, end: new Date(start.getTime() + 86_400_000) };
}

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function fmtTime(d: Date, tz: string): string {
  return d.toLocaleString('en-IN', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}
