import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { NotFoundException } from '@nestjs/common';
import { prisma, type PaymentStatus } from '@yogaos/database';
import type { TaxInvoiceDetails } from '@yogaos/contracts';
import { assertBranchAllowed, type BranchScopeContext } from '../../common/utils/branch-scope.util.js';
import { createBillPdf, type BillDocument, type BillPayment } from './invoice-pdf.js';

export type BillFile = { number: string; pdf: Uint8Array };
export type BillKind = 'invoice' | 'fee' | 'shop';
/** One line of the student's Payments page. */
export type StudentBill = {
  kind: BillKind; id: string; number: string; title: string; detail: string; imageUrl: string | null; date: string;
  total: number; paid: number; due: number; refunded: number; status: string; hasInvoice: boolean;
  payments: { receiptNumber: string | null; paymentMode: string; paidAt: string; amount: number }[];
};

/** Payments that were received, also when the money was given back later. */
const RECEIVED: PaymentStatus[] = ['COMPLETED', 'PARTIALLY_REFUNDED', 'REFUNDED'];
export const shopOrderNumber = (checkoutId: string) => `SO-${checkoutId.slice(0, 8).toUpperCase()}`;
const receiptOf = (p: { id: string; receiptNumber: string | null }) => p.receiptNumber ?? `RCPT-${p.id.slice(0, 8).toUpperCase()}`;
const round = (v: number) => Math.round(v * 100) / 100;
const dayText = (v: Date) => v.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const periodText = (p: { periodStart: Date | null; periodEnd: Date | null }) => (p.periodStart && p.periodEnd ? `${dayText(p.periodStart)} to ${dayText(p.periodEnd)}` : null);

/** A stored address is free text or an object with the parts of an address. */
function addressText(value: unknown): string | null {
  if (typeof value === 'string') return value.trim() || null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>, known = ['line1', 'line2', 'street', 'streetAddress', 'address', 'area', 'city', 'state', 'postalCode', 'pincode', 'zip', 'country'];
  return known.map((k) => v[k]).filter((p): p is string => typeof p === 'string' && Boolean(p.trim())).map((p) => p.trim()).join(', ') || null;
}

/** A small JPEG of a photo uploaded to this studio's server. Pictures on other sites are not fetched. */
async function smallPhoto(url: string | null | undefined, size: number): Promise<Uint8Array | null> {
  const name = url?.match(/\/media\/files\/([^/?#]+)$/)?.[1];
  if (!name || !/\.(jpe?g|png|webp)$/i.test(name)) return null;
  try {
    const { default: sharp } = await import('sharp');
    const file = await readFile(path.join(path.resolve(process.cwd(), 'uploads'), path.basename(decodeURIComponent(name))));
    return await sharp(file, { limitInputPixels: 40_000_000 }).rotate().resize(size, size, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 82 }).toBuffer();
  } catch { return null; }
}

/** Name, address, contact and logo of the studio, from its settings, its branch and its website. */
async function sellerOf(tenantId: string, branchId?: string | null) {
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: tenantId }, select: { name: true, legalEntityName: true, billingAddress: true, timezone: true, currency: true } });
  const branch = await prisma.branch.findFirst({ where: { tenantId, deletedAt: null, ...(branchId ? { id: branchId } : {}) }, orderBy: { createdAt: 'asc' } });
  const site = await prisma.studioWebsite.findUnique({ where: { tenantId }, select: { publishedConfig: true } });
  const config = site?.publishedConfig as { branding?: { logoUrl?: string }; contact?: { email?: string; phone?: string; address?: string } } | null | undefined;
  return {
    org,
    seller: {
      name: org.legalEntityName || org.name,
      address: addressText(org.billingAddress) ?? (branch ? [branch.streetAddress, branch.city, branch.state, branch.postalCode].filter(Boolean).join(', ') : config?.contact?.address || null),
      phone: branch?.phone || config?.contact?.phone || null, email: branch?.email || config?.contact?.email || null,
      logo: await smallPhoto(config?.branding?.logoUrl, 240),
    } satisfies BillDocument['seller'],
  };
}

const INVOICE_STATUS: Record<string, BillDocument['status']> = {
  PAID: { label: 'Paid', tone: 'good' }, PARTIALLY_PAID: { label: 'Partly paid', tone: 'wait' }, ISSUED: { label: 'Not paid', tone: 'wait' },
  DRAFT: { label: 'Draft', tone: 'wait' }, VOID: { label: 'Cancelled', tone: 'bad' }, CREDITED: { label: 'Refunded', tone: 'bad' },
};
const taxLines = (i: TaxInvoiceDetails) => ([['Discount', -i.discountAmount], ['CGST', i.cgstAmount], ['SGST', i.sgstAmount], ['IGST', i.igstAmount]] as const).filter(([, v]) => v).map(([label, amount]) => ({ label, amount }));

/** The photo and length of the YTTC course an invoice line is for. */
async function coursesOf(tenantId: string, lines: { id: string; metadata: unknown }[]) {
  const courseIds = new Map(lines.flatMap((l) => { const id = (l.metadata as { courseId?: unknown } | null)?.courseId; return typeof id === 'string' ? [[l.id, id] as const] : []; }));
  const courses = courseIds.size ? await prisma.instituteCourse.findMany({ where: { tenantId, id: { in: [...new Set(courseIds.values())] } }, select: { id: true, hours: true, imageUrl: true } }) : [];
  return (lineId: string) => courses.find((c) => c.id === courseIds.get(lineId));
}

export async function invoiceBill(invoice: TaxInvoiceDetails): Promise<BillFile> {
  const { tenantId, id } = invoice;
  const [{ org, seller }, rows, lines] = await Promise.all([
    sellerOf(tenantId, invoice.branchId),
    prisma.paymentTransaction.findMany({ where: { tenantId, invoiceId: id, status: { in: RECEIVED } }, orderBy: { paidAt: 'asc' } }),
    prisma.invoiceLineItem.findMany({ where: { invoiceId: id }, select: { id: true, metadata: true } }),
  ]);
  const courseOf = await coursesOf(tenantId, lines), refunded = round(rows.reduce((sum, p) => sum + Number(p.refundedAmount), 0));
  const items = await Promise.all(invoice.lineItems.map(async (l) => {
    const course = courseOf(l.id!);
    return {
      name: l.description, detail: [course && `${course.hours} hours`, invoice.supplierGstin && l.sacCode && `SAC ${l.sacCode}`].filter(Boolean).join(' \u2022 '), image: await smallPhoto(course?.imageUrl, 160),
      quantity: l.quantity, unitPrice: l.unitPrice, taxRatePercent: l.taxRatePercent, amount: round(l.quantity * l.unitPrice),
    };
  }));
  return { number: invoice.invoiceNumber, pdf: await createBillPdf({
    title: invoice.supplierGstin ? 'TAX INVOICE' : 'INVOICE', number: invoice.invoiceNumber, status: INVOICE_STATUS[invoice.status] ?? { label: invoice.status.replaceAll('_', ' '), tone: 'wait' },
    issuedAt: new Date(invoice.issueDate), dueAt: invoice.dueDate && invoice.balanceDue > 0 ? new Date(invoice.dueDate) : null, timezone: org.timezone, currency: invoice.currency,
    // The name, address and GSTIN are the ones the invoice was issued with.
    seller: { ...seller, name: invoice.supplierLegalName || seller.name, address: addressText(invoice.supplierAddress) ?? seller.address, gstin: invoice.supplierGstin },
    buyer: { name: invoice.customerName, address: addressText(invoice.customerAddress), phone: invoice.customerPhone, email: invoice.customerEmail, gstin: invoice.customerGstin },
    items, sums: [{ label: 'Subtotal', amount: invoice.subtotal }, ...taxLines(invoice)], total: invoice.totalAmount,
    settled: [...(refunded ? [{ label: 'Refunded', amount: refunded }] : []), { label: 'Paid', amount: invoice.amountPaid }, { label: 'Balance due', amount: invoice.balanceDue, strong: true }],
    payments: rows.map((p): BillPayment => ({ receiptNumber: p.receiptNumber, paidAt: p.paidAt, amount: Number(p.amount), paymentMode: p.paymentMode, reference: p.utrReference })), notes: invoice.notes,
  }) };
}

const feeInclude = { student: true, batchEnrollment: { select: { batch: { select: { name: true } } } }, studentMembership: { select: { planNameSnapshot: true } } } as const;
const feeName = (p: { batchEnrollment: { batch: { name: string } } | null; studentMembership: { planNameSnapshot: string } | null }) => p.batchEnrollment?.batch.name ?? p.studentMembership?.planNameSnapshot ?? 'Studio fee';
const feeDetail = (p: { batchEnrollmentId: string | null; periodStart: Date | null; periodEnd: Date | null }) => [p.batchEnrollmentId ? 'Class fee' : 'Fee', periodText(p)].filter(Boolean).join(' \u2022 ');

/** Invoice of a fee that was collected without a separate invoice, such as a monthly class fee. */
export async function feeBill(tenantId: string, paymentId: string, who: { studentId?: string; branchScope?: BranchScopeContext } = {}): Promise<BillFile> {
  const p = await prisma.paymentTransaction.findFirst({ where: { id: paymentId, tenantId, invoiceId: null, status: { in: RECEIVED }, ...(who.studentId ? { studentId: who.studentId } : {}) }, include: feeInclude });
  if (!p) throw new NotFoundException('Payment not found');
  if (!who.studentId) assertBranchAllowed(p.branchId, who.branchScope);
  const { org, seller } = await sellerOf(tenantId, p.branchId), amount = Number(p.amount), refunded = Number(p.refundedAmount), number = receiptOf(p);
  return { number, pdf: await createBillPdf({
    title: 'INVOICE', number, status: !refunded ? { label: 'Paid', tone: 'good' } : { label: refunded >= amount ? 'Refunded' : 'Partly refunded', tone: 'bad' },
    issuedAt: p.paidAt, timezone: org.timezone, currency: p.currency, seller,
    buyer: { name: p.student.fullName, address: addressText(p.student.billingAddress), phone: p.student.mobilePhone, email: p.student.email },
    items: [{ name: feeName(p), detail: feeDetail(p), quantity: 1, unitPrice: amount, amount }], sums: [], total: amount,
    settled: [...(refunded ? [{ label: 'Refunded', amount: refunded }] : []), { label: 'Paid', amount: round(amount - refunded), strong: true }],
    payments: [{ receiptNumber: p.receiptNumber, paidAt: p.paidAt, amount, paymentMode: p.paymentMode, reference: p.utrReference }],
  }) };
}

/** Invoice of a paid shop order, with every product in it. */
export async function shopBill(tenantId: string, checkoutId: string, studentId?: string): Promise<BillFile> {
  const rows = await prisma.instituteStoreOrder.findMany({
    where: { tenantId, checkoutId, paymentMode: { not: null }, ...(studentId ? { studentId } : {}) }, orderBy: { id: 'asc' },
    include: { rel_productId: { select: { name: true, sku: true, imageUrl: true, rel_category: { select: { name: true } } } }, rel_studentId: true },
  });
  const first = rows[0];
  if (!first) throw new NotFoundException('The invoice is ready once the studio has confirmed the payment');
  const { org, seller } = await sellerOf(tenantId, first.rel_studentId?.homeBranchId), number = shopOrderNumber(checkoutId), student = first.rel_studentId;
  const total = rows.reduce((sum, r) => sum + r.totalMinor, 0) / 100, returned = rows.filter((r) => r.status === 'CANCELLED').reduce((sum, r) => sum + r.totalMinor, 0) / 100, paidAt = first.paidAt ?? first.createdAt;
  return { number, pdf: await createBillPdf({
    title: 'INVOICE', number, status: !returned ? { label: 'Paid', tone: 'good' } : { label: returned >= total ? 'Returned' : 'Partly returned', tone: 'bad' },
    issuedAt: paidAt, timezone: org.timezone, currency: 'INR', seller,
    buyer: { name: student?.fullName ?? first.customerName ?? 'Walk-in customer', address: addressText(student?.billingAddress), phone: student?.mobilePhone, email: student?.email },
    items: await Promise.all(rows.map(async (r) => ({
      name: r.rel_productId.name, detail: `${r.rel_productId.rel_category.name} \u2022 SKU ${r.rel_productId.sku}`, note: r.status === 'CANCELLED' ? 'Returned' : null,
      image: await smallPhoto(r.rel_productId.imageUrl, 160), quantity: r.quantity, unitPrice: r.unitPriceMinor / 100, amount: r.totalMinor / 100,
    }))),
    sums: [{ label: 'Subtotal', amount: total }], total,
    settled: [...(returned ? [{ label: 'Returned products', amount: -returned }] : []), { label: 'Paid', amount: round(total - returned), strong: true }],
    payments: [{ receiptNumber: null, paidAt, amount: total, paymentMode: first.paymentMode!, reference: first.reference }],
  }) };
}

/** Everything a student was billed for, newest first: invoices, fees collected without an invoice and shop orders. */
export async function studentBills(tenantId: string, studentId: string, page: number, size: number): Promise<{ bills: StudentBill[]; hasMore: boolean }> {
  const take = page * size + 1;
  const [invoices, fees, checkouts] = await Promise.all([
    prisma.taxInvoice.findMany({ where: { tenantId, studentId }, include: { lineItems: true, payments: { where: { status: { in: RECEIVED } }, orderBy: { paidAt: 'asc' } } }, orderBy: [{ issueDate: 'desc' }, { id: 'desc' }], take }),
    prisma.paymentTransaction.findMany({ where: { tenantId, studentId, invoiceId: null, status: { in: RECEIVED } }, include: feeInclude, orderBy: [{ paidAt: 'desc' }, { id: 'desc' }], take }),
    // A cancelled order that was never paid is not a bill.
    prisma.instituteStoreOrder.groupBy({ by: ['checkoutId'], where: { tenantId, studentId, NOT: { status: 'CANCELLED', paymentMode: null } }, _max: { createdAt: true }, orderBy: [{ _max: { createdAt: 'desc' } }, { checkoutId: 'asc' }], take }),
  ]);
  const orders = await prisma.instituteStoreOrder.findMany({ where: { tenantId, studentId, checkoutId: { in: checkouts.map((c) => c.checkoutId) } }, orderBy: { id: 'asc' }, include: { rel_productId: { select: { name: true, imageUrl: true } } } });
  const courseOf = await coursesOf(tenantId, invoices.flatMap((i) => i.lineItems));
  const receipt = (p: { id: string; receiptNumber: string | null; paymentMode: string; paidAt: Date; amount: unknown }) => ({ receiptNumber: receiptOf(p), paymentMode: p.paymentMode, paidAt: p.paidAt.toISOString(), amount: Number(p.amount) });
  const bills: StudentBill[] = [
    ...invoices.map((i): StudentBill => ({
      kind: 'invoice', id: i.id, number: i.invoiceNumber, title: i.lineItems.map((l) => l.description).join(', ') || 'Invoice', detail: 'Invoice', imageUrl: i.lineItems.map((l) => courseOf(l.id)?.imageUrl).find(Boolean) ?? null, date: i.issueDate.toISOString(),
      total: Number(i.totalAmount), paid: Number(i.amountPaid), due: ['VOID', 'CREDITED'].includes(i.status) ? 0 : Number(i.balanceDue), refunded: round(i.payments.reduce((sum, p) => sum + Number(p.refundedAmount), 0)), status: i.status, hasInvoice: true, payments: i.payments.map(receipt),
    })),
    ...fees.map((p): StudentBill => {
      const amount = Number(p.amount), refunded = Number(p.refundedAmount);
      return { kind: 'fee', id: p.id, number: receiptOf(p), title: feeName(p), detail: feeDetail(p), imageUrl: null, date: p.paidAt.toISOString(), total: amount, paid: round(amount - refunded), due: 0, refunded, status: !refunded ? 'PAID' : refunded >= amount ? 'REFUNDED' : 'PARTIALLY_REFUNDED', hasInvoice: true, payments: [receipt(p)] };
    }),
    ...checkouts.map(({ checkoutId }): StudentBill => {
      const rows = orders.filter((o) => o.checkoutId === checkoutId), o = rows[0]!, paidFor = o.paymentMode !== null;
      const total = rows.reduce((sum, r) => sum + r.totalMinor, 0) / 100, returned = paidFor ? rows.filter((r) => r.status === 'CANCELLED').reduce((sum, r) => sum + r.totalMinor, 0) / 100 : 0;
      return {
        kind: 'shop', id: checkoutId, number: shopOrderNumber(checkoutId), title: rows.map((r) => `${r.quantity} \u00d7 ${r.rel_productId.name}`).join(', '), detail: 'Shop order', imageUrl: rows.map((r) => r.rel_productId.imageUrl).find(Boolean) ?? null, date: (o.paidAt ?? o.createdAt).toISOString(),
        total, paid: paidFor ? round(total - returned) : 0, due: paidFor ? 0 : total, refunded: returned, status: !paidFor ? 'ISSUED' : !returned ? 'PAID' : returned >= total ? 'REFUNDED' : 'PARTIALLY_REFUNDED', hasInvoice: paidFor,
        payments: paidFor ? [{ receiptNumber: null, paymentMode: o.paymentMode!, paidAt: (o.paidAt ?? o.createdAt).toISOString(), amount: total }] : [],
      };
    }),
  ].sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  return { bills: bills.slice((page - 1) * size, page * size), hasMore: bills.length > page * size };
}
