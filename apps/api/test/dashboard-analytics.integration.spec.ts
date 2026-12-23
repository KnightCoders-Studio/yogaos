import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@yogaos/database';
import { AuditService } from '../src/common/services/audit.service.js';
import { BatchFeesService } from '../src/modules/classes/batch-fees.service.js';
import { analyticsPeriod, DashboardAnalyticsService } from '../src/modules/dashboard/dashboard-analytics.service.js';
import { ReportsService } from '../src/modules/reports/reports.service.js';
import { FinanceService } from '../src/modules/finance/finance.service.js';

describe('dashboard analytics', () => {
  const stamp = `${Date.now()}`, audit = new AuditService(), svc = new DashboardAnalyticsService(), finance = new FinanceService(audit, new BatchFeesService(audit));
  const now = new Date('2026-11-15T12:00:00+05:30'), at = (s: string) => new Date(`2026-${s}:00+05:30`);
  let tenantId = '', ownerId = '', main = '', other = '';
  const user = (over = {}) => ({ id: ownerId, activeTenantId: tenantId, activeRole: 'OWNER', allBranches: true, effectivePermissions: [], ...over }) as any;
  const get = (range: any = 'month', branchId?: string, u = user()) => svc.get(tenantId, { range, branchId }, u, now);

  beforeAll(async () => {
    tenantId = (await prisma.organization.create({ data: { name: `DA ${stamp}`, slug: `da-${stamp}`, timezone: 'Asia/Kolkata' } })).id;
    ownerId = (await prisma.user.create({ data: { email: `da.${stamp}@example.test`, fullName: 'Owner' } })).id;
    const branch = async (n: string) => (await prisma.branch.create({ data: { tenantId, name: n, slug: `da-${n}-${stamp}`, streetAddress: '1', city: 'Pune', state: 'MH', stateCode: '27', postalCode: '411001', phone: '9800000004', email: `da${n}.${stamp}@example.test` } })).id;
    main = await branch('main'); other = await branch('other');
    const student = async (n: number, homeBranchId: string, createdAt: Date) => (await prisma.student.create({ data: { tenantId, homeBranchId, fullName: `S${n}`, mobilePhone: `+919${n}${stamp.slice(-8)}`, status: 'ACTIVE', createdAt, emergencyContactName: 'P', emergencyContactRelation: 'P', emergencyContactPhone: '+919900000003' } })).id;
    // 1 November 02:00 in India is still October in UTC.
    const a = await student(1, main, at('11-01T02:00')), b = await student(2, other, at('10-05T10:00'));
    const batchId = (await prisma.classBatch.create({ data: { tenantId, branchId: main, name: 'Morning', capacity: 10, startDate: new Date('2026-01-01'), instructorId: ownerId } as any })).id;
    const enrollment = await prisma.batchEnrollment.create({ data: { tenantId, branchId: main, batchId, studentId: a, status: 'ACTIVE' } as any });
    const pay = (studentId: string, branchId: string, amount: number, paidAt: Date, over = {}) => prisma.paymentTransaction.create({ data: { tenantId, branchId, studentId, amount, paymentMode: 'CASH', status: 'COMPLETED', paidAt, ...over } as any });
    await pay(a, main, 2000, at('11-01T02:30'), { batchEnrollmentId: enrollment.id });
    const course = await pay(b, other, 9000, at('11-10T10:00'), { status: 'PARTIALLY_REFUNDED', refundedAmount: 1000, gatewayResponse: { coursePurchase: true, courseId: 'x' } });
    await prisma.refundRecord.create({ data: { tenantId, paymentTransactionId: course.id, studentId: b, refundNumber: `R${stamp}`, amount: 1000, reason: 'x', refundMode: 'CASH', createdAt: at('11-12T10:00') } });
    await pay(a, main, 500, at('11-11T10:00'), { status: 'PENDING' });
    await pay(a, main, 4000, at('10-10T10:00')); await pay(a, main, 700, at('10-20T10:00'));
    await prisma.teacherPayout.create({ data: { tenantId, instructorId: ownerId, periodStart: at('10-01T00:00'), periodEnd: at('10-31T23:00'), payModelSnapshot: 'FIXED_MONTHLY', rateSnapshot: 3000, baseAmount: 3000, netAmount: 3000, status: 'PAID', paidAt: at('11-02T10:00'), createdByUserId: ownerId } });
    await prisma.instituteExpense.create({ data: { tenantId, title: 'Rent', category: 'RENT', amountMinor: 150000, expenseDate: '2026-11-05' } });
    for (const [day, status] of [['11-03', 'PRESENT'], ['11-04', 'LATE'], ['11-05', 'ABSENT'], ['11-06', 'EXCUSED'], ['10-06', 'ABSENT']] as const) {
      const s = await prisma.classSessionInstance.create({ data: { tenantId, branchId: main, batchId, instructorId: ownerId, sessionDate: at(`${day}T00:00`), startTimestamp: at(`${day}T06:00`), endTimestamp: at(`${day}T07:00`), status: 'COMPLETED' } });
      await prisma.sessionAttendance.create({ data: { tenantId, sessionInstanceId: s.id, studentId: a, status } });
    }
    await prisma.lead.create({ data: { tenantId, branchId: main, fullName: 'L', phone: '1', status: 'NEW', createdAt: at('11-02T10:00') } });
  });

  afterAll(async () => {
    for (const m of ['refundRecord', 'paymentTransaction', 'sessionAttendance', 'classSessionInstance', 'batchEnrollment', 'classBatch', 'teacherPayout', 'instituteExpense', 'lead', 'auditLog', 'student', 'branch'] as const) await (prisma as any)[m].deleteMany({ where: { tenantId } });
    await prisma.organization.deleteMany({ where: { id: tenantId } });
    await prisma.user.deleteMany({ where: { id: ownerId } });
  });

  it('works out the period and the one before it, also around short months', () => {
    expect(analyticsPeriod('month', '2026-03-31')).toMatchObject({ from: '2026-03-01', to: '2026-03-31', prevFrom: '2026-02-01', prevTo: '2026-02-28' });
    expect(analyticsPeriod('6m', '2026-02-10')).toMatchObject({ from: '2025-09-01', to: '2026-02-28', prevFrom: '2025-03-01', prevTo: '2025-08-10', keys: ['2025-09', '2025-10', '2025-11', '2025-12', '2026-01', '2026-02'] });
    expect(analyticsPeriod('7d', '2026-01-03')).toMatchObject({ from: '2025-12-28', prevFrom: '2025-12-21', prevTo: '2025-12-27' });
    expect(analyticsPeriod('12m', '2026-11-15').keys).toHaveLength(12);
  });

  it('adds up in studio days and agrees with the Finance summary', async () => {
    const d = await get();
    expect(d.totals).toEqual({ moneyIn: 10000, moneyOut: 4500, newStudents: 1, present: 2, absent: 1 });
    // Only the part of October up to the 15th is compared.
    expect(d.previous).toEqual({ moneyIn: 4000, moneyOut: 0, newStudents: 1, present: 0, absent: 1 });
    expect(d.buckets).toHaveLength(30);
    expect(d.buckets[0]).toMatchObject({ key: '2026-11-01', moneyIn: 2000, newStudents: 1 });
    expect(d.buckets.find((b) => b.key === '2026-11-12')).toMatchObject({ moneyIn: -1000 });
    expect(Object.fromEntries(d.sources!.map((s) => [s.key, s.amount]))).toEqual({ CLASSES: 2000, YTTC: 8000, SHOP: 0, OTHER: 0 });
    expect(d.classes).toMatchObject([{ name: 'Morning', present: 2, absent: 1 }]);
    expect(d.leads).toEqual([{ status: 'NEW', count: 1 }]);
    const { totals } = await finance.getDashboard(tenantId, { dateFrom: d.from, dateTo: d.to });
    expect(totals.netCollectedRevenue + totals.storeSalesTotal).toBe(d.totals.moneyIn);
    expect(totals.netOperatingCashPosition).toBe(d.totals.moneyIn! - d.totals.moneyOut!);
    expect((await get('6m')).buckets.map((b) => b.moneyIn)).toEqual([0, 0, 0, 0, 4700, 10000]);
  });

  it('keeps to the branch, and shows money only to those who may see it', async () => {
    expect(await get('month', main)).toMatchObject({ activeStudents: 1, totals: { moneyIn: 2000, moneyOut: null, present: 2 } });
    expect(await get('month', other)).toMatchObject({ totals: { moneyIn: 8000, moneyOut: null, newStudents: 0, present: 0 } });
    const desk = await get('month', undefined, user({ activeRole: 'RECEPTIONIST' }));
    expect(desk).toMatchObject({ sources: null, totals: { moneyIn: null, moneyOut: null, present: 2 } });
    expect(desk.buckets.every((b) => b.moneyIn === null)).toBe(true);
    expect((await get('month', undefined, user({ activeRole: 'MANAGER' }))).sources).toBeNull();
    expect((await get('month', undefined, user({ activeRole: 'MANAGER', effectivePermissions: ['billing:view_financials'], allBranches: false, allowedBranchIds: [main] }))).totals).toMatchObject({ moneyIn: 2000, moneyOut: null });
  });

  describe('reports', () => {
    const reports = new ReportsService(new BatchFeesService(audit)), november = { dateFrom: '2026-11-01', dateTo: '2026-11-30' };
    const stats = async (query: any = november, u = user()) => Object.fromEntries((await reports.overview(u, query)).cards.map((c) => [c.key, { ...Object.fromEntries(c.stats.map((s) => [s.label, s.value])), rows: c.rows }]));
    const lines = (csv: string) => csv.replace('\uFEFF', '').split('\r\n');

    it('agrees with the Finance summary and counts in studio days', async () => {
      const s = await stats(), { totals } = await finance.getDashboard(tenantId, november);
      expect(s.payments).toEqual({ Received: 11000, Refunded: 1000, 'After refunds': 10000, rows: 3 });
      expect(s.payments!['After refunds']).toBe(totals.netCollectedRevenue);
      expect(s.expenses).toMatchObject({ Spent: totals.studioExpensesTotal, rows: 1 });
      expect(s.salary).toMatchObject({ Paid: totals.teacherPayoutsPaid, 'Still to pay': 0 });
      expect(s['fees-due']!['To collect']).toBe(totals.outstandingDuesAmount);
      expect(s.attendance).toMatchObject({ Attendance: 67, Present: 2, Absent: 1, rows: 4 });
      expect(s.classes).toMatchObject({ Done: 4, rows: 4 });
      expect(s.students).toMatchObject({ Active: 2, 'New in these dates': 1, rows: 2 });
      expect(s.enquiries).toMatchObject({ Received: 1, rows: 1 });
      expect((await stats({})).payments).toMatchObject({ Received: 15700, rows: 5 });
    });

    it('writes the same rows to the CSV files, with refunds as negative numbers', async () => {
      const csv = await reports.export(user(), 'payments', november), rows = lines(csv);
      expect(csv.startsWith('\uFEFFDate,Entry,')).toBe(true);
      expect(rows).toHaveLength(4);
      expect(rows[1]).toContain('2026-11-12,Refund,');
      expect(rows[1]).toContain(',YTTC course,-1000,');
      expect(rows[3]).toContain('2026-11-01,Payment,');
      expect(csv).not.toContain("'+");
      const all = await reports.exportAll(user(), november);
      for (const c of (await reports.overview(user(), november)).cards) if (c.rows) expect(all).toContain((await reports.export(user(), c.key, november)).slice(1));
      expect(all).toContain('PAYMENTS RECEIVED,2026-11-01 to 2026-11-30');
    });

    it('leaves out what the user may not see', async () => {
      const at = async (query: any, u?: any) => (await reports.overview(u ?? user(), query)).cards.map((c) => c.key);
      expect(await at({})).toHaveLength(12);
      expect(await at({ branchId: main })).toEqual(['students', 'attendance', 'classes', 'yttc', 'enquiries', 'payments', 'fees-due', 'teachers']);
      expect((await stats({ ...november, branchId: main })).payments).toMatchObject({ Received: 2000, Refunded: 0 });
      const manager = user({ activeRole: 'MANAGER' }), local = user({ activeRole: 'MANAGER', effectivePermissions: ['billing:view_financials', 'payroll:view'], allBranches: false, allowedBranchIds: [main] });
      expect(await at({}, manager)).toEqual(['students', 'attendance', 'classes', 'yttc', 'enquiries', 'teachers', 'stock']);
      await expect(reports.export(manager, 'payments')).rejects.toThrow('You cannot see this report');
      expect(await reports.exportAll(manager)).not.toContain('PAYMENTS RECEIVED');
      expect((await stats(november, local)).payments).toMatchObject({ Received: 2000 });
      await expect(reports.export(local, 'expenses')).rejects.toThrow('whole studio');
      await expect(reports.overview(local, { branchId: other })).rejects.toThrow('branch');
    });
  });
});
