import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { TaxInvoiceDetails } from '@yogaos/contracts';

type InvoicePayment = {
  receiptNumber: string | null;
  paidAt: Date;
  amount: unknown;
  paymentMode: string;
  utrReference: string | null;
};

// The bundled PDF font uses WinAnsi. Replace unsupported glyphs so one unusual
// customer name cannot prevent an invoice from being downloaded.
const safe = (value: unknown) => String(value ?? '').normalize('NFKD').replace(/[^\x20-\x7E]/g, '?');
const money = (value: number, currency: string) => `${safe(currency)} ${value.toFixed(2)}`;
const date = (value: string | Date) => new Date(value).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' });

export async function createInvoicePdf(invoice: TaxInvoiceDetails, payments: InvoicePayment[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.13, 0.17, 0.16);
  const accent = rgb(0.02, 0.48, 0.35);
  const muted = rgb(0.37, 0.4, 0.39);
  const width = 595;
  const left = 44;
  const right = width - left;
  let page = pdf.addPage([595, 842]);
  let y = 792;

  const newPage = () => { page = pdf.addPage([595, 842]); y = 792; };
  const line = (label: string, opts: { size?: number; strong?: boolean; color?: typeof ink; indent?: number } = {}) => {
    const size = opts.size ?? 10;
    const font = opts.strong ? bold : regular;
    const maxWidth = right - left - (opts.indent ?? 0);
    const words = safe(label).split(/\s+/);
    let text = '';
    const flush = () => {
      if (y < 56) newPage();
      page.drawText(text, { x: left + (opts.indent ?? 0), y, size, font, color: opts.color ?? ink });
      y -= size + 5;
      text = '';
    };
    for (const word of words) {
      const candidate = text ? `${text} ${word}` : word;
      if (text && font.widthOfTextAtSize(candidate, size) > maxWidth) flush();
      text = text ? `${text} ${word}` : word;
    }
    if (text) flush();
  };
  const rule = () => { y -= 4; page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 0.7, color: rgb(0.83, 0.86, 0.84) }); y -= 14; };
  const gap = (amount = 8) => { y -= amount; };

  line('TAX INVOICE', { size: 18, strong: true, color: accent });
  line(invoice.supplierLegalName || 'YogaOS Studio', { size: 13, strong: true });
  if (invoice.supplierAddress) line(invoice.supplierAddress, { color: muted });
  if (invoice.supplierGstin) line(`GSTIN: ${invoice.supplierGstin}`);
  rule();
  line(`Invoice: ${invoice.invoiceNumber}    Status: ${invoice.status.replaceAll('_', ' ')}`, { strong: true });
  line(`Issued: ${date(invoice.issueDate)}${invoice.dueDate ? `    Due: ${date(invoice.dueDate)}` : ''}`);
  gap();
  line('BILL TO', { size: 9, strong: true, color: accent });
  line(invoice.customerName, { strong: true });
  if (invoice.customerAddress) line(invoice.customerAddress);
  if (invoice.customerPhone) line(`Phone: ${invoice.customerPhone}`);
  if (invoice.customerEmail) line(`Email: ${invoice.customerEmail}`);
  if (invoice.customerGstin) line(`GSTIN: ${invoice.customerGstin}`);
  rule();
  line('ITEMS', { size: 9, strong: true, color: accent });
  for (const item of invoice.lineItems) {
    line(item.description, { strong: true });
    line(`${item.quantity} x ${money(item.unitPrice, invoice.currency)}   Tax ${item.taxRatePercent}%   Total ${money(item.totalAmount, invoice.currency)}`, { indent: 10, color: muted });
    if (item.sacCode) line(`SAC: ${item.sacCode}`, { indent: 10, color: muted });
    gap(4);
  }
  rule();
  line(`Subtotal: ${money(invoice.subtotal, invoice.currency)}`);
  if (invoice.discountAmount) line(`Discount: ${money(invoice.discountAmount, invoice.currency)}`);
  if (invoice.cgstAmount) line(`CGST: ${money(invoice.cgstAmount, invoice.currency)}`);
  if (invoice.sgstAmount) line(`SGST: ${money(invoice.sgstAmount, invoice.currency)}`);
  if (invoice.igstAmount) line(`IGST: ${money(invoice.igstAmount, invoice.currency)}`);
  line(`Invoice total: ${money(invoice.totalAmount, invoice.currency)}`, { strong: true, size: 12 });
  line(`Paid: ${money(invoice.amountPaid, invoice.currency)}    Balance due: ${money(invoice.balanceDue, invoice.currency)}`, { strong: true });
  if (payments.length) {
    rule();
    line('PAYMENTS RECORDED', { size: 9, strong: true, color: accent });
    for (const payment of payments) {
      line(`${date(payment.paidAt)}  ${safe(payment.receiptNumber || 'Receipt pending')}  ${safe(payment.paymentMode)}  ${money(Number(payment.amount), invoice.currency)}`);
      if (payment.utrReference) line(`Reference: ${payment.utrReference}`, { indent: 10, color: muted });
    }
  }
  if (invoice.notes) { rule(); line(`Notes: ${invoice.notes}`); }
  for (const [index, sheet] of pdf.getPages().entries()) {
    sheet.drawText(`${safe(invoice.invoiceNumber)}  |  Page ${index + 1} of ${pdf.getPageCount()}`, { x: left, y: 30, size: 8, font: regular, color: muted });
  }
  return pdf.save();
}
