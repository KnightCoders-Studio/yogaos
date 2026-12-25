import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import { prisma } from '@yogaos/database';
import { AuditService } from '../src/common/services/audit.service.js';
import { CryptoService } from '../src/common/services/crypto.service.js';
import { feeBill, shopBill } from '../src/modules/billing/bill-documents.js';
import { InvoicesService } from '../src/modules/billing/invoices.service.js';
import { NumberingService } from '../src/modules/billing/numbering.service.js';
import { TaxSettingsService } from '../src/modules/billing/tax-settings.service.js';
import { ShopService } from '../src/modules/institute/shop.service.js';
import { StudentPortalService } from '../src/modules/students/student-portal.service.js';

/** Payments page of a student: invoices, class fees and shop orders in one list, each with its own PDF. */
describe('Student bills', () => {
  const crypto = new CryptoService(), audit = new AuditService(), shop = new ShopService(crypto);
  const invoices = new InvoicesService(new NumberingService(), new TaxSettingsService(audit), audit);
  const portal = new StudentPortalService(crypto, null as never, invoices, null as never, audit);
  const stamp = `${Date.now()}`, paidOrder = randomUUID(), openOrder = randomUUID(), droppedOrder = randomUUID();
  let tenantId = '', ownerId = '', studentId = '', feeId = '', invoiceId = '', mine = '', other = '';
  const title = async (pdf: Uint8Array) => (await PDFDocument.load(pdf)).getTitle();

  beforeAll(async () => {
    tenantId = (await prisma.organization.create({ data: { name: `Bills ${stamp}`, slug: `bills-${stamp}`, timezone: 'Asia/Kolkata' } })).id;
    ownerId = (await prisma.user.create({ data: { email: `bills.${stamp}@example.test`, fullName: 'Owner' } })).id;
    const branchId = (await prisma.branch.create({ data: { tenantId, name: 'B', slug: `bills-${stamp}`, streetAddress: '1', city: 'Pune', state: 'MH', stateCode: '27', postalCode: '411001', phone: '9800000004', email: `b.${stamp}@example.test` } })).id;
    const student = async (fullName: string, prefix: string) => {
      const s = await prisma.student.create({ data: { tenantId, homeBranchId: branchId, fullName, mobilePhone: `+91${prefix}${stamp.slice(-8)}`, status: 'ACTIVE', emergencyContactName: 'P', emergencyContactRelation: 'P', emergencyContactPhone: '+919900000002' } });
      const token = 'st_' + crypto.generateRandomToken(32);
      await prisma.studentPortalSession.create({ data: { tenantId, studentId: s.id, academyJourney: 'student', tokenHash: crypto.hashToken(token), expiresAt: new Date(Date.now() + 3600000) } });
      return { id: s.id, token };
    };
    const asha = await student('Asha', '94'); studentId = asha.id; mine = asha.token; other = (await student('Other', '93')).token;
    invoiceId = (await invoices.createInvoice(tenantId, { studentId, branchId, discountAmount: 0, lineItems: [{ description: 'Training: Basics', quantity: 1, unitPrice: 5000, discountAmount: 0 }] }, ownerId)).id;
    feeId = (await prisma.paymentTransaction.create({ data: { tenantId, branchId, studentId, amount: 1500, paymentMode: 'UPI', receiptNumber: `RCPT-${stamp}`, status: 'PARTIALLY_REFUNDED', refundedAmount: 500 } })).id;
    await prisma.paymentTransaction.create({ data: { tenantId, branchId, studentId, amount: 9, paymentMode: 'UPI', status: 'PENDING' } });
    const category = await prisma.instituteProductCategory.create({ data: { tenantId, code: 'MATS', name: 'Yoga mats' } });
    const product = await prisma.instituteProduct.create({ data: { tenantId, category: category.code, name: 'Cork Mat', sku: `MAT-${stamp}`, priceMinor: 120000, reorderLevel: 1, status: 'ACTIVE' } });
    const row = { tenantId, studentId, productId: product.id, source: 'STUDENT', unitPriceMinor: 120000 };
    await prisma.instituteStoreOrder.createMany({ data: [
      { ...row, checkoutId: paidOrder, quantity: 2, totalMinor: 240000, status: 'HANDED_OVER', paymentMode: 'CASH' },
      { ...row, checkoutId: paidOrder, quantity: 1, totalMinor: 120000, status: 'CANCELLED', paymentMode: 'CASH' },
      { ...row, checkoutId: openOrder, quantity: 1, totalMinor: 120000, status: 'PENDING', paidAt: null },
      { ...row, checkoutId: droppedOrder, quantity: 1, totalMinor: 120000, status: 'CANCELLED', paidAt: null },
    ] });
  });

  afterAll(async () => {
    const where = { tenantId };
    await prisma.instituteStoreOrder.deleteMany({ where });
    await prisma.instituteProduct.deleteMany({ where });
    await prisma.instituteProductCategory.deleteMany({ where });
    await prisma.paymentTransaction.deleteMany({ where });
    await prisma.taxInvoice.deleteMany({ where });
    await prisma.studentPortalSession.deleteMany({ where });
    await prisma.student.deleteMany({ where });
    await prisma.auditLog.deleteMany({ where });
    await prisma.branch.deleteMany({ where });
    await prisma.organization.deleteMany({ where: { id: tenantId } });
    await prisma.user.deleteMany({ where: { id: ownerId } });
  });

  it('lists what was billed and leaves out unpaid tries', async () => {
    const { bills, hasMore } = await portal.getBillingHistory(mine, 1);
    expect(hasMore).toBe(false);
    expect(bills).toHaveLength(4);
    expect(bills.find((b) => b.id === invoiceId)).toMatchObject({ kind: 'invoice', title: 'Training: Basics', total: 5000, due: 5000, status: 'ISSUED', hasInvoice: true });
    expect(bills.find((b) => b.id === feeId)).toMatchObject({ kind: 'fee', total: 1500, paid: 1000, refunded: 500, status: 'PARTIALLY_REFUNDED' });
    expect(bills.find((b) => b.id === paidOrder)).toMatchObject({ kind: 'shop', total: 3600, paid: 2400, refunded: 1200, hasInvoice: true });
    expect(bills.find((b) => b.id === openOrder)).toMatchObject({ kind: 'shop', due: 1200, status: 'ISSUED', hasInvoice: false });
    expect((await portal.getBillingHistory(other, 1)).bills).toEqual([]);
  });

  it('makes a PDF of every paid bill', async () => {
    expect(await title((await portal.getBillPdf(mine, 'invoice', invoiceId)).pdf)).toMatch(/^INVOICE INV/);
    expect(await title((await portal.getBillPdf(mine, 'fee', feeId)).pdf)).toBe(`INVOICE RCPT-${stamp}`);
    expect(await title((await portal.getBillPdf(mine, 'shop', paidOrder)).pdf)).toMatch(/^INVOICE SO-/);
    await expect(portal.getBillPdf(mine, 'shop', openOrder)).rejects.toThrow('once the studio has confirmed');
    await expect(portal.getBillPdf(mine, 'other', invoiceId)).rejects.toThrow('not found');
  });

  it('never gives one student or studio the bills of another', async () => {
    for (const [kind, id] of [['invoice', invoiceId], ['fee', feeId], ['shop', paidOrder]] as const) await expect(portal.getBillPdf(other, kind, id)).rejects.toThrow();
    await expect(feeBill(randomUUID(), feeId)).rejects.toThrow('not found');
    await expect(shopBill(randomUUID(), paidOrder)).rejects.toThrow();
    const staff = (effectivePermissions: string[]) => ({ id: ownerId, activeTenantId: tenantId, activeRole: 'OWNER', allBranches: true, effectivePermissions }) as never;
    await expect(shop.invoice(staff([]), paidOrder)).rejects.toThrow('Permission required');
    expect((await shop.invoice(staff(['billing:record_payment']), paidOrder)).number).toMatch(/^SO-/);
  });
});
