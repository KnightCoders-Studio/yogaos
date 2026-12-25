import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { createBillPdf, rupeesInWords, type BillDocument } from './invoice-pdf.js';

const bill = (over: Partial<BillDocument> = {}): BillDocument => ({
  title: 'TAX INVOICE', number: 'INV/2026-27/00042', status: { label: 'Partly paid', tone: 'wait' }, issuedAt: new Date('2026-12-15'), timezone: 'Asia/Kolkata', currency: 'INR',
  seller: { name: 'YogaOS Academy', address: 'Pune, Maharashtra' }, buyer: { name: 'आनंद Kumar', phone: '9999999999' },
  items: [{ name: 'Yoga mat', quantity: 1, unitPrice: 100, amount: 100 }], sums: [{ label: 'Subtotal', amount: 100 }], total: 100, settled: [{ label: 'Paid', amount: 100 }],
  payments: [{ receiptNumber: 'REC-1', paidAt: new Date('2026-12-15'), amount: 100, paymentMode: 'UPI', reference: null }], ...over,
});

describe('invoice PDF', () => {
  it('produces a readable multi-page PDF when a name contains unsupported glyphs', async () => {
    const bytes = await createBillPdf(bill({ items: Array.from({ length: 70 }, (_, n) => ({ name: `Yoga course session ${n + 1}`, detail: 'SAC 9992', quantity: 1, unitPrice: 100, taxRatePercent: 18, amount: 100 })) }));
    expect(Buffer.from(bytes.subarray(0, 5)).toString()).toBe('%PDF-');
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(1);
  });

  it('keeps going with a very long word, a broken photo and empty fields', async () => {
    const bytes = await createBillPdf(bill({ buyer: { name: 'x'.repeat(300) }, notes: 'y'.repeat(900), items: [{ name: 'z'.repeat(300), image: new Uint8Array([1, 2, 3]), quantity: 1, unitPrice: 1, amount: 1 }] }));
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });

  it('writes amounts in Indian words', () => {
    expect(rupeesInWords(1500)).toBe('Rupees One Thousand Five Hundred Only');
    expect(rupeesInWords(1234567.5)).toBe('Rupees Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven and Fifty Paise Only');
    expect(rupeesInWords(20_000_000)).toBe('Rupees Two Crore Only');
    expect(rupeesInWords(0)).toBe('Rupees Zero Only');
  });
});
