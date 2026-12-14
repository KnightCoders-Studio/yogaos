import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import type { TaxInvoiceDetails } from '@yogaos/contracts';
import { createInvoicePdf } from './invoice-pdf.js';

describe('invoice PDF', () => {
  it('produces a readable multi-page PDF when a name contains unsupported glyphs', async () => {
    const invoice = {
      invoiceNumber: 'INV/2026-27/00042', status: 'PARTIALLY_PAID', currency: 'INR',
      supplierLegalName: 'YogaOS Academy', supplierAddress: 'Pune, Maharashtra', supplierGstin: null,
      customerName: 'आनंद Kumar', customerAddress: null, customerPhone: '9999999999', customerEmail: null, customerGstin: null,
      issueDate: '2026-12-15T00:00:00.000Z', dueDate: null,
      lineItems: Array.from({ length: 70 }, (_, n) => ({ description: `Yoga course session ${n + 1}`, quantity: 1, unitPrice: 100, taxRatePercent: 0, totalAmount: 100, sacCode: null })),
      subtotal: 7000, discountAmount: 0, cgstAmount: 0, sgstAmount: 0, igstAmount: 0,
      totalAmount: 7000, amountPaid: 100, balanceDue: 6900, notes: null,
    } as unknown as TaxInvoiceDetails;
    const bytes = await createInvoicePdf(invoice, [{ receiptNumber: 'REC-1', paidAt: new Date('2026-12-15'), amount: 100, paymentMode: 'UPI', utrReference: null }]);
    expect(Buffer.from(bytes.subarray(0, 5)).toString()).toBe('%PDF-');
    const document = await PDFDocument.load(bytes);
    expect(document.getPageCount()).toBeGreaterThan(1);
  });
});
