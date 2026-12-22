import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MemberStatus, UserRole, prisma } from '@yogaos/database';
import { AuditService } from '../src/common/services/audit.service.js';
import { BatchFeesService, addDays, localDay } from '../src/modules/classes/batch-fees.service.js';
import { RemindersService } from '../src/modules/reminders/reminders.service.js';
import type { AuthenticatedUser } from '../src/common/decorators/current-user.decorator.js';

/** Fees for regular (monthly) and fixed-duration batches, against the real database. */
describe('Batch fees: regular and fixed-duration classes', () => {
  const stamp = Date.now();
  const fees = new BatchFeesService(new AuditService());
  let tenantId = '';
  let owner: AuthenticatedUser;
  const userIds: string[] = [];
  let branchId = '';
  let regularBatch = '';
  let fixedBatch = '';
  let monthlyPkg = '';
  let coursePkg = '';
  const enr: Record<string, string> = {};
  const today = localDay(new Date(), 'Asia/Kolkata');
  const day = (n: number) => new Date(`${addDays(today, n)}T00:00:00.000Z`);

  beforeAll(async () => {
    const org = await prisma.organization.create({ data: { name: `Fees Studio ${stamp}`, slug: `fees-${stamp}`, currency: 'INR', timezone: 'Asia/Kolkata' } });
    tenantId = org.id;
    const u = await prisma.user.create({ data: { fullName: 'Fee Owner', email: `fees.owner.${stamp}@example.test` } });
    userIds.push(u.id);
    await prisma.organizationMember.create({ data: { tenantId, userId: u.id, role: UserRole.OWNER, status: MemberStatus.ACTIVE } });
    owner = { id: u.id, email: u.email!, fullName: 'Fee Owner', portal: 'MANAGEMENT', activeTenantId: tenantId, activeRole: 'OWNER', effectivePermissions: [], allBranches: true, allowedBranchIds: [] } as unknown as AuthenticatedUser;

    const br = await prisma.branch.create({ data: { tenantId, name: 'Fee Branch', slug: `fee-br-${stamp}`, streetAddress: '1 Road', city: 'Pune', state: 'MH', stateCode: '27', postalCode: '411001', phone: '9800000000', email: `fee.br.${stamp}@example.test` } });
    branchId = br.id;
    regularBatch = (await prisma.classBatch.create({ data: { tenantId, branchId, name: 'Regular Morning Yoga', status: 'ACTIVE', startDate: day(-60), batchModelVersion: 2 } })).id;
    fixedBatch = (await prisma.classBatch.create({ data: { tenantId, branchId, name: '21-Day Program', status: 'ACTIVE', startDate: day(0), endDate: day(20), batchModelVersion: 2 } })).id;
    monthlyPkg = (await prisma.batchPricingPackage.create({ data: { tenantId, batchId: regularBatch, name: 'Monthly', intervalType: 'MONTHLY', durationDays: 30, price: 2000, effectivePrice: 2000 } })).id;
    coursePkg = (await prisma.batchPricingPackage.create({ data: { tenantId, batchId: fixedBatch, name: 'Full program', intervalType: 'CUSTOM', durationDays: 90, price: 5000, effectivePrice: 5000 } })).id;

    const mk = async (key: string, batchId: string, pkg: string, start: number, end?: number) => {
      const st = await prisma.student.create({ data: { tenantId, homeBranchId: branchId, fullName: `Student ${key}`, mobilePhone: `+9198000${stamp % 10000}${Object.keys(enr).length}`, emergencyContactName: 'Ma', emergencyContactPhone: '9811100002', emergencyContactRelation: 'mother', status: 'ACTIVE' } });
      // Like the enroll form: the end date may be filled even though nothing is paid yet.
      enr[key] = (await prisma.batchEnrollment.create({ data: { tenantId, branchId, batchId, studentId: st.id, pricingPackageId: pkg, status: 'ACTIVE', startDate: day(start), endDate: end == null ? null : day(end) } })).id;
    };
    await mk('A', regularBatch, monthlyPkg, -35, -6);
    await mk('B', regularBatch, monthlyPkg, -27);
    await mk('C', fixedBatch, coursePkg, 0, 20);
  });

  afterAll(async () => {
    await prisma.reminderDeliveryLog.deleteMany({ where: { tenantId } });
    await prisma.reminder.deleteMany({ where: { tenantId } });
    await prisma.auditLog.deleteMany({ where: { tenantId } });
    await prisma.paymentTransaction.deleteMany({ where: { tenantId } });
    await prisma.batchEnrollment.deleteMany({ where: { tenantId } });
    await prisma.batchPricingPackage.deleteMany({ where: { tenantId } });
    await prisma.classBatch.deleteMany({ where: { tenantId } });
    await prisma.student.deleteMany({ where: { tenantId } });
    await prisma.branch.deleteMany({ where: { tenantId } });
    await prisma.organizationMember.deleteMany({ where: { tenantId } });
    await prisma.organization.deleteMany({ where: { id: tenantId } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  });

  it('shows students as unpaid until a fee is recorded, even with an enrollment end date', async () => {
    const s = await fees.batchFees(tenantId, regularBatch);
    expect(s.rows.map((r) => r.feeStatus)).toEqual(['NOT_SET', 'NOT_SET']);
    expect(s.rows.every((r) => !r.fixedDuration)).toBe(true);
  });

  it('records monthly fees that continue from paid-until', async () => {
    const first = await fees.recordPayment(tenantId, enr.A!, { paymentMode: 'CASH', idempotencyKey: `a1-${stamp}` }, owner.id);
    expect(first.payment.periodStart).toBe(addDays(today, -35));
    expect(first.payment.periodEnd).toBe(addDays(today, -6));
    expect(first.payment.amount).toBe(2000);
    expect(first.fee.feeStatus).toBe('OVERDUE');
    expect(first.fee.daysLeft).toBe(-6);

    const second = await fees.recordPayment(tenantId, enr.A!, { paymentMode: 'UPI', utrReference: 'UTR123', idempotencyKey: `a2-${stamp}` }, owner.id);
    expect(second.payment.periodStart).toBe(addDays(today, -5));
    expect(second.fee.paidUntil).toBe(addDays(today, 24));
    expect(second.fee.feeStatus).toBe('PAID');
    // The enrollment's own end date is stretched to cover the paid month.
    const e = await prisma.batchEnrollment.findUniqueOrThrow({ where: { id: enr.A! } });
    expect(e.endDate?.toISOString().slice(0, 10)).toBe(addDays(today, 24));

    // Same idempotency key: no duplicate payment.
    await fees.recordPayment(tenantId, enr.A!, { paymentMode: 'UPI', idempotencyKey: `a2-${stamp}` }, owner.id);
    expect(await prisma.paymentTransaction.count({ where: { batchEnrollmentId: enr.A! } })).toBe(2);
    expect((await fees.listPayments(tenantId, enr.A!)).length).toBe(2);
  });

  it('lists students due soon studio-wide and keeps regular enrollments open', async () => {
    const r = await fees.recordPayment(tenantId, enr.B!, { paymentMode: 'CASH', amount: 1800, idempotencyKey: `b1-${stamp}` }, owner.id);
    expect(r.fee.paidUntil).toBe(addDays(today, 2));
    expect(r.fee.feeStatus).toBe('DUE_SOON');
    expect((await prisma.batchEnrollment.findUniqueOrThrow({ where: { id: enr.B! } })).endDate).toBeNull();

    const due = await fees.feesDue(tenantId);
    expect(due.rows.map((x) => x.enrollmentId)).toContain(enr.B!);
    expect(due.rows.map((x) => x.enrollmentId)).not.toContain(enr.A!);
    expect(due.counts.DUE_SOON).toBe(1);
    expect(due.collectedThisMonth).toBeGreaterThan(0);
  });

  it('caps a fixed-duration batch at its end date and then stops', async () => {
    const r = await fees.recordPayment(tenantId, enr.C!, { paymentMode: 'CARD', idempotencyKey: `c1-${stamp}` }, owner.id);
    expect(r.payment.periodEnd).toBe(addDays(today, 20));
    expect(r.fee.feeStatus).toBe('COMPLETE');
    await expect(fees.recordPayment(tenantId, enr.C!, { paymentMode: 'CASH', idempotencyKey: `c2-${stamp}` }, owner.id)).rejects.toThrow(/already paid until the end/);
  });

  it('rejects a plan from another batch', async () => {
    await expect(fees.recordPayment(tenantId, enr.A!, { paymentMode: 'CASH', pricingPackageId: coursePkg, idempotencyKey: `x-${stamp}` }, owner.id)).rejects.toThrow(/does not belong/);
  });

  it('shows an enrolled student every class (regular and fixed) with plans, and their own fees', async () => {
    const a = await prisma.batchEnrollment.findUniqueOrThrow({ where: { id: enr.A! } });
    const view = await fees.studentClasses(tenantId, a.studentId);
    expect(view.batches.map((b) => b.name).sort()).toEqual(['21-Day Program', 'Regular Morning Yoga']);
    const regular = view.batches.find((b) => b.id === regularBatch)!;
    expect(regular.enrolled).toBe(true);
    expect(regular.endDate).toBeNull();
    expect(regular.pricingPackages.map((p) => p.name)).toEqual(['Monthly']);
    const fixed = view.batches.find((b) => b.id === fixedBatch)!;
    expect(fixed.enrolled).toBe(false);
    expect(fixed.endDate).not.toBeNull();
    expect(fixed.pricingPackages[0]!.effectivePrice).toBe(5000);
    expect(view.myFees).toHaveLength(1);
    expect(view.myFees[0]!.feeStatus).toBe('PAID');
    expect(view.myPayments).toHaveLength(2);
    expect(view.myPayments[0]!.batchName).toBe('Regular Morning Yoga');
  });

  it('creates one fee reminder per due period', async () => {
    const reminders = new RemindersService();
    await reminders.syncAutoReminders(owner);
    const rows = await prisma.reminder.findMany({ where: { tenantId, category: 'FEE' } });
    expect(rows.map((x) => x.title).join('|')).toContain('Student B');
    expect(rows.some((x) => x.title.includes('Student A') || x.title.includes('Student C'))).toBe(false);
    const again = await reminders.syncAutoReminders(owner);
    expect(again.created.finance).toBe(0);
  });
});
