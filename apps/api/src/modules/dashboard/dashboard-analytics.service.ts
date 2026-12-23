import { Injectable } from '@nestjs/common';
import { PayrollStatus, PaymentStatus, prisma, RefundStatus, type Prisma } from '@yogaos/database';
import { studioInstant, studioLocalDate, type DashboardAnalytics, type DashboardAnalyticsQuery, type DashboardAnalyticsTotals } from '@yogaos/contracts';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
import { applyBranchFilter, extractUserBranchScope, resolveEffectiveBranchScope } from '../../common/utils/branch-scope.util.js';

type Range = DashboardAnalyticsQuery['range'];
type Source = NonNullable<DashboardAnalytics['sources']>[number]['key'];

const cents = (n: number) => Math.round(n * 100) / 100;
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** The month `n` months away, as YYYY-MM. */
const addMonths = (month: string, n: number) => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y!, m! - 1 + n, 1)).toISOString().slice(0, 7); };
const lastDay = (month: string) => addDays(`${addMonths(month, 1)}-01`, -1);

/** Days of the range, and the equally long stretch before it, up to the same day of the month. */
export function analyticsPeriod(range: Range, today: string) {
  if (range === '7d') return { from: addDays(today, -6), to: today, prevFrom: addDays(today, -13), prevTo: addDays(today, -7), keys: Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)) };
  const month = today.slice(0, 7), count = range === 'month' ? 1 : range === '6m' ? 6 : 12;
  const from = `${addMonths(month, 1 - count)}-01`, to = lastDay(month), prevMonth = addMonths(month, -count);
  const sameDay = `${prevMonth}-${today.slice(8)}`, prevTo = sameDay < lastDay(prevMonth) ? sameDay : lastDay(prevMonth);
  const keys = range === 'month' ? Array.from({ length: Number(to.slice(8)) }, (_, i) => addDays(from, i)) : Array.from({ length: count }, (_, i) => addMonths(month, i + 1 - count));
  return { from, to, prevFrom: `${addMonths(month, 1 - 2 * count)}-01`, prevTo, keys };
}

export const PAYMENT_SOURCE = {
  batchEnrollmentId: true, gatewayResponse: true,
  invoice: { select: { academyCourseApplicationId: true, lineItems: { select: { metadata: true } } } },
} satisfies Prisma.PaymentTransactionSelect;

/** What a payment was for. `registered` holds the payments of batch registrations from the website. */
export function paymentSource(p: { id: string } & Prisma.PaymentTransactionGetPayload<{ select: typeof PAYMENT_SOURCE }>, registered: Set<string | null>): Source {
  if (p.batchEnrollmentId || registered.has(p.id)) return 'CLASSES';
  const has = (json: unknown, key: string) => !!json && typeof json === 'object' && !!(json as Record<string, unknown>)[key];
  return p.invoice?.academyCourseApplicationId || has(p.gatewayResponse, 'coursePurchase') || p.invoice?.lineItems.some((l) => has(l.metadata, 'courseId')) ? 'YTTC' : 'OTHER';
}

/** Numbers behind the dashboard charts. Money follows the same rules as the Finance summary. */
@Injectable()
export class DashboardAnalyticsService {
  async get(tenantId: string, query: DashboardAnalyticsQuery, user: AuthenticatedUser, now = new Date()): Promise<DashboardAnalytics> {
    const org = await prisma.organization.findUniqueOrThrow({ where: { id: tenantId }, select: { timezone: true, currency: true } });
    const zone = org.timezone, today = studioLocalDate(now, zone), period = analyticsPeriod(query.range, today);
    const scope = resolveEffectiveBranchScope(extractUserBranchScope(user));
    const branch = applyBranchFilter('branchId', query.branchId, scope), home = applyBranchFilter('homeBranchId', query.branchId, scope);
    const seesMoney = user.activeRole === 'OWNER' || (user.activeRole === 'MANAGER' && !!user.effectivePermissions?.includes('billing:view_financials'));
    // Shop, salary and expenses carry no branch, so they only make sense for the whole studio.
    const wholeStudio = scope.allBranches && !query.branchId;
    const at = { gte: studioInstant(period.prevFrom, '00:00', zone), lt: studioInstant(addDays(period.to, 1), '00:00', zone) };

    const [activeStudents, students, sessions, lessons, leads, payments, refunds, registrations, orders, payslips, expenses] = await Promise.all([
      prisma.student.count({ where: { tenantId, deletedAt: null, status: 'ACTIVE', ...home } }),
      prisma.student.findMany({ where: { tenantId, deletedAt: null, status: { not: 'LEAD' }, createdAt: at, ...home }, select: { createdAt: true } }),
      prisma.sessionAttendance.findMany({
        where: { tenantId, status: { in: ['PRESENT', 'LATE', 'ABSENT'] }, session: { startTimestamp: at, status: { not: 'CANCELLED' }, ...branch } },
        select: { status: true, session: { select: { startTimestamp: true, title: true, batchId: true, batch: { select: { name: true } }, classType: { select: { id: true, name: true } } } } },
      }),
      prisma.courseLessonProgress.findMany({
        where: {
          tenantId, attendance: { in: ['PRESENT', 'ABSENT'] }, attendedOn: { gte: period.prevFrom, lte: period.to },
          ...(Object.keys(branch).length ? { enrollment: { OR: [{ rel_batchId: branch }, { batchId: null, rel_studentId: home }] } } : {}),
        },
        select: { attendance: true, attendedOn: true, lesson: { select: { course: { select: { id: true, name: true } } } } },
      }),
      prisma.lead.groupBy({ by: ['status'], where: { tenantId, createdAt: { ...at, gte: studioInstant(period.from, '00:00', zone) }, ...branch }, _count: { _all: true } }),
      seesMoney ? prisma.paymentTransaction.findMany({
        where: { tenantId, status: { in: [PaymentStatus.COMPLETED, PaymentStatus.PARTIALLY_REFUNDED, PaymentStatus.REFUNDED] }, paidAt: at, ...branch },
        select: { id: true, amount: true, paidAt: true, ...PAYMENT_SOURCE },
      }) : [],
      seesMoney ? prisma.refundRecord.findMany({
        where: { tenantId, status: RefundStatus.COMPLETED, createdAt: at, ...(Object.keys(branch).length ? { payment: branch } : {}) },
        select: { amount: true, createdAt: true, payment: { select: { id: true, ...PAYMENT_SOURCE } } },
      }) : [],
      seesMoney ? prisma.publicBatchRegistration.findMany({ where: { tenantId, paymentTransactionId: { not: null } }, select: { paymentTransactionId: true } }) : [],
      seesMoney && wholeStudio ? prisma.instituteStoreOrder.findMany({ where: { tenantId, status: { in: ['CONFIRMED', 'HANDED_OVER'] }, paidAt: at }, select: { totalMinor: true, paidAt: true } }) : [],
      seesMoney && wholeStudio ? prisma.teacherPayout.findMany({ where: { tenantId, status: PayrollStatus.PAID, paidAt: at }, select: { netAmount: true, paidAt: true } }) : [],
      seesMoney && wholeStudio ? prisma.instituteExpense.findMany({ where: { tenantId, expenseDate: { gte: period.prevFrom, lte: period.to } }, select: { amountMinor: true, expenseDate: true } }) : [],
    ]);

    const empty = (): DashboardAnalyticsTotals => ({ moneyIn: seesMoney ? 0 : null, moneyOut: seesMoney && wholeStudio ? 0 : null, newStudents: 0, present: 0, absent: 0 });
    const totals = empty(), previous = empty(), byKey = new Map(period.keys.map((key) => [key, { key, ...empty() }]));
    const monthly = period.keys[0]!.length === 7;
    /** Adds to the range or to the stretch before it; false when the day is in neither or in the past stretch. */
    const add = (day: string, field: keyof DashboardAnalyticsTotals, n: number) => {
      if (day >= period.from && day <= period.to) {
        const bucket = byKey.get(monthly ? day.slice(0, 7) : day)!;
        totals[field] = cents((totals[field] ?? 0) + n); bucket[field] = cents((bucket[field] ?? 0) + n);
        return true;
      }
      if (day >= period.prevFrom && day <= period.prevTo) previous[field] = cents((previous[field] ?? 0) + n);
      return false;
    };
    const dayOf = (d: Date) => studioLocalDate(d, zone);

    const registered = new Set(registrations.map((r) => r.paymentTransactionId)), sources: Record<Source, number> = { CLASSES: 0, YTTC: 0, SHOP: 0, OTHER: 0 };
    for (const p of payments) if (add(dayOf(p.paidAt), 'moneyIn', Number(p.amount))) sources[paymentSource(p, registered)] += Number(p.amount);
    for (const r of refunds) if (add(dayOf(r.createdAt), 'moneyIn', -Number(r.amount))) sources[paymentSource(r.payment, registered)] -= Number(r.amount);
    for (const o of orders) if (add(dayOf(o.paidAt!), 'moneyIn', o.totalMinor / 100)) sources.SHOP += o.totalMinor / 100;
    for (const p of payslips) add(dayOf(p.paidAt!), 'moneyOut', Number(p.netAmount));
    for (const e of expenses) add(e.expenseDate, 'moneyOut', e.amountMinor / 100);
    for (const s of students) add(dayOf(s.createdAt), 'newStudents', 1);

    const classes = new Map<string, DashboardAnalytics['classes'][number]>();
    const attend = (day: string, present: boolean, key: string, name: string) => {
      const field = present ? 'present' : 'absent';
      if (!add(day, field, 1)) return;
      const row = classes.get(key) ?? { key, name, present: 0, absent: 0 };
      row[field] += 1; classes.set(key, row);
    };
    for (const { status, session: s } of sessions) attend(dayOf(s.startTimestamp), status !== 'ABSENT', s.batchId ?? s.classType?.id ?? `t:${s.title ?? ''}`, s.batch?.name ?? s.classType?.name ?? s.title ?? 'Class');
    for (const { attendance, attendedOn, lesson: { course } } of lessons) attend(attendedOn!, attendance === 'PRESENT', course.id, course.name);

    return {
      range: query.range, from: period.from, to: period.to, currency: org.currency, activeStudents, totals, previous, buckets: [...byKey.values()],
      sources: seesMoney ? (Object.entries(sources) as [Source, number][]).map(([key, amount]) => ({ key, amount: cents(amount) })) : null,
      classes: [...classes.values()].sort((a, b) => b.present - a.present || a.name.localeCompare(b.name)).slice(0, 6),
      leads: leads.map((l) => ({ status: l.status, count: l._count._all })),
    };
  }
}
