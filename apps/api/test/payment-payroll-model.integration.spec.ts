import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@yogaos/database';
import { AuditService } from '../src/common/services/audit.service.js';
import { CryptoService } from '../src/common/services/crypto.service.js';
import { BatchFeesService } from '../src/modules/classes/batch-fees.service.js';
import { FinanceService } from '../src/modules/finance/finance.service.js';
import { InstituteService } from '../src/modules/institute/institute.service.js';
import { PayrollService } from '../src/modules/payroll/payroll.service.js';

describe('payment and payroll model', () => {
  const stamp = `${Date.now()}`, audit = new AuditService();
  const payroll = new PayrollService(audit, {} as any, {} as any), finance = new FinanceService(audit, new BatchFeesService(audit));
  const institute = new (InstituteService as any)(new CryptoService(), {}) as InstituteService;
  let tenantId = '', ownerId = '', teacherId = '', branchId = '', batchId = '';
  const users: string[] = [];
  const month = (m: string, last: string) => ({ periodStart: `2026-${m}-01T00:00:00.000Z`, periodEnd: `2026-${m}-${last}T23:59:59.999Z` });
  const oct = month('10', '31'), nov = month('11', '30');
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const make = (p = nov, over = {}) => payroll.createTeacherPayout(tenantId, { instructorId: teacherId, ...p, ...over }, ownerId);
  const row = async (p = nov) => { const o = await payroll.getOverview(tenantId, p.periodStart, p.periodEnd); return { summary: o.summary, teacher: o.teachers.find((t) => t.instructorId === teacherId)! }; };

  beforeAll(async () => {
    tenantId = (await prisma.organization.create({ data: { name: `PM ${stamp}`, slug: `pm-${stamp}`, timezone: 'Asia/Kolkata' } })).id;
    for (const role of ['OWNER', 'INSTRUCTOR'] as const) {
      const u = await prisma.user.create({ data: { email: `pm.${role.toLowerCase()}.${stamp}@example.test`, fullName: role } });
      users.push(u.id);
      await prisma.organizationMember.create({ data: { tenantId, userId: u.id, role, status: 'ACTIVE', allBranches: true } });
    }
    [ownerId, teacherId] = users as [string, string];
    await prisma.instructorProfile.create({ data: { tenantId, userId: teacherId, displayName: 'T', payModel: 'PER_SESSION', perSessionRate: 500 } });
    branchId = (await prisma.branch.create({ data: { tenantId, name: 'B', slug: `pm-b-${stamp}`, streetAddress: '1', city: 'Pune', state: 'MH', stateCode: '27', postalCode: '411001', phone: '9800000004', email: `pmb.${stamp}@example.test` } })).id;
    // 1 November 05:00 in India is still 31 October in UTC.
    for (const start of ['2026-11-01T05:00:00+05:30', '2026-11-10T06:00:00+05:30']) {
      const at = new Date(start);
      await prisma.classSessionInstance.create({ data: { tenantId, branchId, instructorId: teacherId, title: 'C', sessionDate: at, startTimestamp: at, endTimestamp: new Date(at.getTime() + 3_600_000), status: 'COMPLETED' } });
    }
    const studentId = (await prisma.student.create({ data: { tenantId, homeBranchId: branchId, fullName: 'Late Payer', mobilePhone: `+9193${stamp.slice(-8)}`, status: 'ACTIVE', emergencyContactName: 'P', emergencyContactRelation: 'P', emergencyContactPhone: '+919900000003' } })).id;
    batchId = (await prisma.classBatch.create({ data: { tenantId, branchId, name: 'Morning', capacity: 10, startDate: new Date('2026-01-01'), instructorId: teacherId } as any })).id;
    const pkg = await prisma.batchPricingPackage.create({ data: { tenantId, batchId, name: 'Monthly', durationDays: 30, intervalType: 'MONTHLY', price: 1500, effectivePrice: 1500 } as any });
    const enrollment = await prisma.batchEnrollment.create({ data: { tenantId, branchId, batchId, studentId, pricingPackageId: pkg.id, status: 'ACTIVE' } as any });
    await prisma.paymentTransaction.create({ data: { tenantId, branchId, studentId, batchEnrollmentId: enrollment.id, amount: 1500, paymentMode: 'CASH', status: 'COMPLETED', paidAt: new Date('2026-01-05T06:00:00Z'), periodStart: new Date('2026-01-05'), periodEnd: new Date('2026-02-03') } });
  });

  afterAll(async () => {
    for (const m of ['paymentTransaction', 'batchEnrollment', 'classSessionInstance', 'classBatch', 'teacherPayout', 'instituteExpense', 'auditLog', 'instructorProfile', 'student', 'branch', 'organizationMember'] as const) await (prisma as any)[m].deleteMany({ where: { tenantId } });
    await prisma.organization.deleteMany({ where: { id: tenantId } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  });

  it('counts an early class on the first of the month in that month', async () => {
    expect((await row(oct)).teacher.periodSessionsCount).toBe(0);
    expect((await row()).teacher).toMatchObject({ periodSessionsCount: 2, estimatedPayAmount: 1000, pendingPayoutAmount: 1000, payslip: null });
  });

  it('makes one payslip per teacher and month, also for two clicks at once', async () => {
    const tries = await Promise.allSettled([make(), make(), make()]);
    expect(tries.filter((t) => t.status === 'fulfilled')).toHaveLength(1);
    await expect(make()).rejects.toThrow(/already exists/);
    // Part of the month overlaps too.
    await expect(make({ periodStart: '2026-11-10T00:00:00.000Z', periodEnd: '2026-11-20T23:59:59.999Z' })).rejects.toThrow(/already exists/);
    await expect(make(oct, { bonusAmount: 100 })).resolves.toMatchObject({ netAmount: 100 });
  });

  it('lets an unpaid payslip be cancelled and made again, and never pays twice', async () => {
    const first = (await row()).teacher.payslip!;
    expect(await payroll.cancelPayout(tenantId, first.id, ownerId)).toMatchObject({ status: 'CANCELLED' });
    const second = await make(nov, { bonusAmount: 200 });
    expect((await row()).teacher).toMatchObject({ pendingPayoutAmount: 1200, paidThisPeriodAmount: 0, payslip: { id: second.id, status: 'APPROVED' } });
    const paid = await Promise.allSettled([1, 2].map(() => payroll.markPayoutPaid(tenantId, second.id, { paymentMode: 'UPI' }, ownerId)));
    expect(paid.filter((p) => p.status === 'fulfilled')).toHaveLength(1);
    await expect(payroll.cancelPayout(tenantId, second.id, ownerId)).rejects.toThrow(/Only an unpaid/);
    await expect(make()).rejects.toThrow(/already paid/);
    // October's payslip does not leak into November's figures.
    expect((await row()).summary).toMatchObject({ totalPaidToTeachers: 1200, totalPendingTeacherPayouts: 0 });
    expect((await row(oct)).summary).toMatchObject({ totalPaidToTeachers: 0, totalPendingTeacherPayouts: 100 });
  });

  it('shows the same salary in Finance and the institute report, by payment date', async () => {
    await prisma.instituteExpense.create({ data: { tenantId, title: 'Rent', category: 'RENT', amountMinor: 50000, expenseDate: today } });
    const { totals } = await finance.getDashboard(tenantId, { dateFrom: today, dateTo: today });
    expect(totals).toMatchObject({ grossCollections: 0, teacherPayoutsPaid: 1200, teacherPayoutsPending: 100, studioExpensesTotal: 500, netOperatingCashPosition: -1700 });
    const user = { id: ownerId, activeTenantId: tenantId, activeRole: 'OWNER', allBranches: true, effectivePermissions: ['institute:reports_view', 'billing:view_financials'] } as any;
    expect(await institute.reports(user, today, today)).toMatchObject({ moneyOutMinor: 170000, outgoings: { salariesPaidMinor: 120000, salariesPaidCount: 1, salariesPendingMinor: 10000 } });
    expect((await finance.getDashboard(tenantId, { dateFrom: '2026-01-05', dateTo: '2026-01-05' })).totals).toMatchObject({ grossCollections: 1500, teacherPayoutsPaid: 0 });
  });

  it('never pays a class that has not taken place, though the estimate shows it', async () => {
    const at = new Date(Date.now() + 40 * 86_400_000), month = at.toISOString().slice(0, 7), end = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
    await prisma.classSessionInstance.create({ data: { tenantId, branchId, instructorId: teacherId, title: 'Planned', sessionDate: at, startTimestamp: at, endTimestamp: new Date(at.getTime() + 3_600_000) } });
    const ahead = { periodStart: `${month}-01T00:00:00.000Z`, periodEnd: `${end}T23:59:59.999Z` };
    expect((await row(ahead)).teacher.estimatedPayAmount).toBe(500);
    const slip = await make(ahead);
    expect(slip).toMatchObject({ sessionsCount: 0, netAmount: 0 });
    await payroll.cancelPayout(tenantId, slip.id, ownerId);
  });

  it('lists an overdue class fee as due, per branch', async () => {
    const all = await finance.getDashboard(tenantId, {});
    expect(all.studentDues).toMatchObject([{ studentName: 'Late Payer', batchId, balanceDue: 1500, status: 'OVERDUE', source: 'BATCH_ENROLLMENT' }]);
    expect(all.totals.outstandingDuesAmount).toBe(1500);
    expect((await finance.getDashboard(tenantId, { branchId: crypto.randomUUID() })).studentDues).toEqual([]);
    expect(await finance.exportDuesCsv(tenantId)).toMatch(/Morning/);
  });
});
