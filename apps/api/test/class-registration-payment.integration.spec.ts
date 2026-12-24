import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MemberStatus, UserRole, prisma } from '@yogaos/database';
import { AuditService } from '../src/common/services/audit.service.js';
import { PublicRegistrationService } from '../src/modules/website/public-registration.service.js';
import { BatchFeesService, addDays, localDay } from '../src/modules/classes/batch-fees.service.js';

/** Joining a class from the website: pay online or at the studio, then the owner confirms. Real database. */
describe('Class registration: online or pay-at-studio, owner confirms', () => {
  const stamp = Date.now();
  const audit = new AuditService();
  const regs = new PublicRegistrationService(audit);
  const fees = new BatchFeesService(audit);
  const slug = `joinpay-${stamp}`;
  const today = localDay(new Date(), 'Asia/Kolkata');
  let tenantId = '';
  let ownerId = '';
  let batchId = '';
  let pkgId = '';
  const phone = (n: number) => `+9197${String(stamp).slice(-6)}${n}`;

  beforeAll(async () => {
    const org = await prisma.organization.create({ data: { name: `Join Pay ${stamp}`, slug, currency: 'INR', timezone: 'Asia/Kolkata' } });
    tenantId = org.id;
    const u = await prisma.user.create({ data: { fullName: 'Join Owner', email: `join.owner.${stamp}@example.test` } });
    ownerId = u.id;
    await prisma.organizationMember.create({ data: { tenantId, userId: u.id, role: UserRole.OWNER, status: MemberStatus.ACTIVE } });
    const br = await prisma.branch.create({ data: { tenantId, name: 'Main', slug: `join-br-${stamp}`, streetAddress: '1 Road', city: 'Pune', state: 'MH', stateCode: '27', postalCode: '411001', phone: '9800000001', email: `join.br.${stamp}@example.test` } });
    batchId = (await prisma.classBatch.create({ data: { tenantId, branchId: br.id, name: 'Morning Regular', status: 'ACTIVE', startDate: new Date(`${addDays(today, -10)}T00:00:00Z`), batchModelVersion: 2 } })).id;
    pkgId = (await prisma.batchPricingPackage.create({ data: { tenantId, batchId, name: 'Monthly', intervalType: 'MONTHLY', durationDays: 30, price: 2000, effectivePrice: 2000 } })).id;
  });

  afterAll(async () => {
    await prisma.webhookEvent.deleteMany({ where: { tenantId } });
    await prisma.publicBatchRegistration.deleteMany({ where: { tenantId } });
    await prisma.auditLog.deleteMany({ where: { tenantId } });
    await prisma.paymentTransaction.deleteMany({ where: { tenantId } });
    await prisma.batchEnrollment.deleteMany({ where: { tenantId } });
    await prisma.batchPricingPackage.deleteMany({ where: { tenantId } });
    await prisma.classBatch.deleteMany({ where: { tenantId } });
    await prisma.student.deleteMany({ where: { tenantId } });
    await prisma.branch.deleteMany({ where: { tenantId } });
    await prisma.organizationMember.deleteMany({ where: { tenantId } });
    await prisma.organization.deleteMany({ where: { id: tenantId } });
    await prisma.user.deleteMany({ where: { id: ownerId } });
  });

  it('pay at studio: pending until the owner records the payment, then enrolled and paid for a month', async () => {
    const res = await regs.createRegistration(slug, batchId, { fullName: 'Asha Rao', mobilePhone: phone(1), pricingPackageId: pkgId, paymentChoice: 'OFFLINE', idempotencyKey: `off-${stamp}` });
    expect(res.status).toBe('PENDING_APPROVAL');
    expect(res.paymentChoice).toBe('OFFLINE');
    expect(res.paymentStatus).toBe('PENDING');

    // Pending payments are not yet in the batch fees.
    expect((await fees.batchFees(tenantId, batchId)).rows).toHaveLength(0);

    const list = await regs.listOwnerRegistrations(tenantId);
    expect(list[0]!.paymentChoice).toBe('OFFLINE');

    await expect(regs.reviewOwnerRegistration(tenantId, res.registrationId, ownerId, 'APPROVE')).rejects.toThrow(/how the student paid/i);

    await regs.reviewOwnerRegistration(tenantId, res.registrationId, ownerId, 'APPROVE', undefined, { paymentMode: 'UPI', utrReference: 'UTR777' });
    const reg = await prisma.publicBatchRegistration.findUniqueOrThrow({ where: { id: res.registrationId } });
    expect(reg.registrationStatus).toBe('APPROVED_ENROLLED');
    const pay = await prisma.paymentTransaction.findUniqueOrThrow({ where: { id: reg.paymentTransactionId! } });
    expect(pay.status).toBe('COMPLETED');
    expect(pay.paymentMode).toBe('UPI');
    expect(pay.utrReference).toBe('UTR777');
    expect(pay.receiptNumber).toMatch(/^RCPT-/);
    expect(pay.batchEnrollmentId).toBe(reg.batchEnrollmentId);

    const row = (await fees.batchFees(tenantId, batchId)).rows.find((r) => r.enrollmentId === reg.batchEnrollmentId)!;
    expect(row.feeStatus).toBe('PAID');
    expect(row.paidUntil).toBe(addDays(today, 29));
  });

  it('pay online: pending after payment, enrolled only when the owner approves', async () => {
    const res = await regs.createRegistration(slug, batchId, { fullName: 'Ravi Kumar', mobilePhone: phone(2), pricingPackageId: pkgId, paymentChoice: 'ONLINE', idempotencyKey: `on-${stamp}` });
    expect(res.status).toBe('PENDING_PAYMENT');
    expect(res.paymentChoice).toBe('ONLINE');

    const paid = await regs.submitSandboxCheckoutOutcome(slug, res.registrationReference, { outcome: 'SUCCEEDED' });
    expect(paid.status).toBe('PENDING_APPROVAL');
    expect(paid.paymentStatus).toBe('COMPLETED');

    await regs.reviewOwnerRegistration(tenantId, res.registrationId, ownerId, 'APPROVE');
    const reg = await prisma.publicBatchRegistration.findUniqueOrThrow({ where: { id: res.registrationId } });
    expect(reg.registrationStatus).toBe('APPROVED_ENROLLED');
    const row = (await fees.batchFees(tenantId, batchId)).rows.find((r) => r.enrollmentId === reg.batchEnrollmentId)!;
    expect(row.feeStatus).toBe('PAID');
  });

  it('a signed-in student joins as themself, and a visitor is matched with or without +91', async () => {
    const branchId = (await prisma.branch.findFirstOrThrow({ where: { tenantId } })).id;
    const make = (n: number) => prisma.student.create({ data: { tenantId, homeBranchId: branchId, fullName: `Member ${n}`, mobilePhone: `${phone(n)}0`, status: 'ACTIVE', emergencyContactName: '', emergencyContactPhone: '', emergencyContactRelation: '' } });
    const [me, other] = [await make(7), await make(8)];
    const before = await prisma.student.count({ where: { tenantId } });
    const join = { pricingPackageId: pkgId, paymentChoice: 'OFFLINE' as const };
    const studentOf = async (registrationId: string) => (await prisma.publicBatchRegistration.findUniqueOrThrow({ where: { id: registrationId } })).studentId;

    const mine = await regs.createRegistration(slug, batchId, { ...join, idempotencyKey: `self-${stamp}` }, { tenantId, studentId: me.id });
    expect(await studentOf(mine.registrationId)).toBe(me.id);
    const visitor = await regs.createRegistration(slug, batchId, { ...join, fullName: 'Member 8', mobilePhone: `${phone(8)}0`.slice(3), idempotencyKey: `visit-${stamp}` });
    expect(await studentOf(visitor.registrationId)).toBe(other.id);
    expect(await prisma.student.count({ where: { tenantId } })).toBe(before);

    await expect(regs.createRegistration(slug, batchId, { ...join, idempotencyKey: `else-${stamp}` }, { tenantId: 'another-studio', studentId: me.id })).rejects.toThrow(/another studio/i);
    await expect(regs.createRegistration(slug, batchId, { ...join, idempotencyKey: `none-${stamp}` })).rejects.toThrow(/name and mobile/i);
  });

  it('rejecting a pay-at-studio request closes its pending payment', async () => {
    const res = await regs.createRegistration(slug, batchId, { fullName: 'Neha Shah', mobilePhone: phone(3), pricingPackageId: pkgId, paymentChoice: 'OFFLINE', idempotencyKey: `rej-${stamp}` });
    await regs.reviewOwnerRegistration(tenantId, res.registrationId, ownerId, 'REJECT', 'Batch full');
    const reg = await prisma.publicBatchRegistration.findUniqueOrThrow({ where: { id: res.registrationId } });
    expect(reg.registrationStatus).toBe('REJECTED');
    const pay = await prisma.paymentTransaction.findUniqueOrThrow({ where: { id: reg.paymentTransactionId! } });
    expect(pay.status).toBe('FAILED');
    expect(reg.batchEnrollmentId).toBeNull();
  });
});
