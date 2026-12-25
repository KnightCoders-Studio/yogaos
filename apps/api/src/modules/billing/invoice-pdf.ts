import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';

type Tone = 'good' | 'wait' | 'bad';
export type BillPayment = { receiptNumber: string | null; paidAt: Date; amount: number; paymentMode: string; reference: string | null };
/** Everything printed on one invoice, whatever was sold: a course, a class fee or shop products. */
export type BillDocument = {
  title: string;
  number: string;
  status: { label: string; tone: Tone };
  issuedAt: Date;
  dueAt?: Date | null;
  timezone: string;
  currency: string;
  seller: { name: string; address?: string | null; phone?: string | null; email?: string | null; gstin?: string | null; logo?: Uint8Array | null };
  buyer: { name: string; address?: string | null; phone?: string | null; email?: string | null; gstin?: string | null };
  /** `image` is a small JPEG; `note` marks a product that came back. */
  items: { name: string; detail?: string | null; note?: string | null; image?: Uint8Array | null; quantity: number; unitPrice: number; taxRatePercent?: number; amount: number }[];
  /** Lines between the items and the total: subtotal, discount, taxes. */
  sums: { label: string; amount: number }[];
  total: number;
  /** Lines after the total: refunds, paid, balance. */
  settled: { label: string; amount: number; strong?: boolean }[];
  payments: BillPayment[];
  notes?: string | null;
};

// The bundled PDF fonts use WinAnsi. Replace unsupported glyphs so one unusual
// customer name cannot prevent an invoice from being downloaded.
const PRINTABLE = /[^\x20-\x7E\xA0-\xFF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026]/g;
const safe = (value: unknown) => String(value ?? '').normalize('NFC').replace(/₹\s*/g, 'Rs. ').replace(/\s+/g, ' ').replace(PRINTABLE, (c) => c.normalize('NFKD').replace(/[^\x20-\x7E]/g, '') || '?').trim();
const words = (value: string) => (value === 'UPI' ? value : value.toLowerCase().replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase()));

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
function spell(n: number): string {
  if (n < 20) return ONES[n]!;
  if (n < 100) return `${TENS[Math.floor(n / 10)]} ${ONES[n % 10]}`.trim();
  for (const [size, name] of [[10_000_000, 'Crore'], [100_000, 'Lakh'], [1000, 'Thousand'], [100, 'Hundred']] as const) {
    if (n >= size) return `${spell(Math.floor(n / size))} ${name} ${spell(n % size)}`.trim();
  }
  return '';
}
/** "Rupees One Thousand Five Hundred and Fifty Paise Only", as printed on Indian invoices. */
export function rupeesInWords(amount: number): string {
  const paise = Math.round(amount * 100), whole = Math.floor(paise / 100), rest = paise % 100;
  return `Rupees ${whole ? spell(whole) : 'Zero'}${rest ? ` and ${spell(rest)} Paise` : ''} Only`;
}

const INK = rgb(0.11, 0.1, 0.09), MUTED = rgb(0.42, 0.4, 0.38), GREEN = rgb(0.016, 0.47, 0.34), PALE = rgb(0.93, 0.98, 0.95), LINE = rgb(0.88, 0.87, 0.85), WHITE = rgb(1, 1, 1);
const TONES: Record<Tone, [back: ReturnType<typeof rgb>, text: ReturnType<typeof rgb>]> = {
  good: [rgb(0.82, 0.98, 0.9), rgb(0.02, 0.37, 0.27)],
  wait: [rgb(1, 0.95, 0.78), rgb(0.57, 0.25, 0.05)],
  bad: [rgb(1, 0.89, 0.9), rgb(0.62, 0.07, 0.22)],
};
const WIDTH = 595, HEIGHT = 842, LEFT = 40, RIGHT = WIDTH - LEFT, BOTTOM = 70;

/** Breaks text into lines; a single word longer than the line is cut. */
function wrap(value: unknown, font: PDFFont, size: number, max: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (let word of safe(value).split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= max) { line = next; continue; }
    if (line) lines.push(line);
    while (font.widthOfTextAtSize(word, size) > max) {
      let cut = word.length - 1;
      while (cut > 1 && font.widthOfTextAtSize(word.slice(0, cut), size) > max) cut--;
      lines.push(word.slice(0, cut));
      word = word.slice(cut);
    }
    line = word;
  }
  if (line) lines.push(line);
  return lines;
}

export async function createBillPdf(bill: BillDocument): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${safe(bill.title)} ${safe(bill.number)}`);
  pdf.setAuthor(safe(bill.seller.name));
  const regular = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const picture = async (bytes?: Uint8Array | null): Promise<PDFImage | null> => (bytes ? pdf.embedJpg(bytes).catch(() => null) : null);
  const money = (v: number) => `${v < 0 ? '- ' : ''}${bill.currency === 'INR' ? 'Rs.' : safe(bill.currency)} ${Math.abs(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const day = (v: Date) => v.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: bill.timezone });

  let page!: PDFPage, y = 0;
  const newPage = () => { page = pdf.addPage([WIDTH, HEIGHT]); page.drawRectangle({ x: 0, y: HEIGHT - 8, width: WIDTH, height: 8, color: GREEN }); y = HEIGHT - 48; };
  type Style = { size?: number; font?: PDFFont; color?: typeof INK };
  const text = (value: unknown, x: number, at: number, s: Style = {}) => page.drawText(safe(value), { x, y: at, size: s.size ?? 9.5, font: s.font ?? regular, color: s.color ?? INK });
  const textRight = (value: unknown, right: number, at: number, s: Style = {}) => text(value, right - (s.font ?? regular).widthOfTextAtSize(safe(value), s.size ?? 9.5), at, s);
  /** Draws wrapped text and returns the height below it. */
  const block = (value: unknown, x: number, at: number, max: number, s: Style = {}) => { const size = s.size ?? 9.5; for (const l of wrap(value, s.font ?? regular, size, max)) { text(l, x, at, s); at -= size + 4; } return at; };
  const rule = (at: number, x = LEFT, to = RIGHT) => page.drawLine({ start: { x, y: at }, end: { x: to, y: at }, thickness: 0.7, color: LINE });
  const room = (height: number) => { if (y - height < BOTTOM) newPage(); };
  newPage();

  // Studio on the left, document on the right
  const logo = await picture(bill.seller.logo);
  let x = LEFT;
  if (logo) { const { width, height } = logo.scaleToFit(56, 56); page.drawImage(logo, { x, y: y + 12 - height, width, height }); x += 68; }
  let sellerY = block(bill.seller.name, x, y - 4, 300 - (x - LEFT), { size: 15, font: bold }) - 1;
  const { address, phone, email, gstin } = bill.seller;
  for (const part of [address, [phone, email].filter(Boolean).join('  \u2022  '), gstin && `GSTIN: ${gstin}`]) if (part) sellerY = block(part, x, sellerY, 300 - (x - LEFT), { size: 9, color: MUTED });
  textRight(bill.title, RIGHT, y - 8, { size: 21, font: bold, color: GREEN });
  textRight(bill.number, RIGHT, y - 25, { size: 10, font: bold });
  const label = safe(bill.status.label).toUpperCase(), pill = bold.widthOfTextAtSize(label, 8.5) + 18, [back, ink] = TONES[bill.status.tone];
  page.drawRectangle({ x: RIGHT - pill, y: y - 51, width: pill, height: 17, color: back });
  text(label, RIGHT - pill + 9, y - 45.5, { size: 8.5, font: bold, color: ink });
  y = Math.min(sellerY, y - 62, logo ? y - 56 : y) - 10;

  // Customer and dates
  const half = (RIGHT - LEFT) / 2, buyerLines = [bill.buyer.address, bill.buyer.phone, bill.buyer.email, bill.buyer.gstin && `GSTIN: ${bill.buyer.gstin}`].filter((v): v is string => Boolean(v));
  const facts: [string, string][] = [['Invoice number', bill.number], ['Invoice date', day(bill.issuedAt)], ...(bill.dueAt ? [['Due date', day(bill.dueAt)] as [string, string]] : []), ...(bill.payments.length ? [['Paid by', [...new Set(bill.payments.map((p) => words(p.paymentMode)))].join(', ')] as [string, string]] : [])];
  const nameLines = wrap(bill.buyer.name, bold, 11.5, half - 34);
  const boxHeight = Math.max(30 + nameLines.length * 15.5 + buyerLines.reduce((sum, l) => sum + wrap(l, regular, 9, half - 34).length * 13, 0), 32 + facts.length * 16) + 8;
  page.drawRectangle({ x: LEFT, y: y - boxHeight, width: RIGHT - LEFT, height: boxHeight, color: PALE });
  text('BILLED TO', LEFT + 14, y - 18, { size: 8, font: bold, color: GREEN });
  let at = block(bill.buyer.name, LEFT + 14, y - 34, half - 34, { size: 11.5, font: bold });
  for (const l of buyerLines) at = block(l, LEFT + 14, at, half - 34, { size: 9, color: MUTED });
  text('DETAILS', LEFT + half + 6, y - 18, { size: 8, font: bold, color: GREEN });
  facts.forEach(([k, v], i) => { text(k, LEFT + half + 6, y - 34 - i * 16, { size: 9, color: MUTED }); textRight(v, RIGHT - 14, y - 34 - i * 16, { size: 9, font: bold }); });
  y -= boxHeight + 22;

  // Items
  const taxed = bill.items.some((i) => i.taxRatePercent), pictures = await Promise.all(bill.items.map((i) => picture(i.image)));
  const AMOUNT = RIGHT - 12, TAX = AMOUNT - 92, RATE = taxed ? TAX - 42 : AMOUNT - 96, QTY = RATE - 84, itemX = LEFT + 12 + (pictures.some(Boolean) ? 48 : 0), itemWidth = QTY - 34 - itemX;
  const head = () => {
    page.drawRectangle({ x: LEFT, y: y - 22, width: RIGHT - LEFT, height: 22, color: GREEN });
    const s = { size: 8.5, font: bold, color: WHITE };
    text('ITEM', LEFT + 12, y - 14.5, s); textRight('QTY', QTY, y - 14.5, s); textRight('PRICE', RATE, y - 14.5, s); if (taxed) textRight('GST', TAX, y - 14.5, s); textRight('AMOUNT', AMOUNT, y - 14.5, s);
    y -= 22;
  };
  room(80); head();
  bill.items.forEach((item, i) => {
    const name = wrap(item.name, bold, 10, itemWidth), detail = item.detail ? wrap(item.detail, regular, 8.5, itemWidth) : [], image = pictures[i];
    const lines = name.length * 14 + detail.length * 12.5 + (item.note ? 12.5 : 0), height = Math.max(lines + 16, image ? 52 : 0);
    if (y - height < BOTTOM) { newPage(); head(); }
    if (image) { const { width, height: h } = image.scaleToFit(38, 38); page.drawImage(image, { x: LEFT + 12, y: y - 7 - h, width, height: h }); }
    let line = y - (image && lines < 40 ? (height - lines) / 2 + 10 : 18);
    const first = line;
    for (const l of name) { text(l, itemX, line, { size: 10, font: bold }); line -= 14; }
    for (const l of detail) { text(l, itemX, line, { size: 8.5, color: MUTED }); line -= 12.5; }
    if (item.note) text(item.note, itemX, line, { size: 8.5, font: bold, color: TONES.bad[1] });
    textRight(String(item.quantity), QTY, first); textRight(money(item.unitPrice), RATE, first); if (taxed) textRight(`${item.taxRatePercent ?? 0}%`, TAX, first); textRight(money(item.amount), AMOUNT, first, { font: bold });
    y -= height; rule(y);
  });

  // Payments on the left, totals on the right
  const paymentText = bill.payments.map((p) => [`${words(p.paymentMode)}  \u2022  ${day(p.paidAt)}`, [p.receiptNumber && `Receipt ${p.receiptNumber}`, p.reference && `Ref. ${p.reference}`].filter(Boolean).join('  \u2022  ')] as const);
  const sumsHeight = bill.sums.length * 17 + 40 + bill.settled.length * 17 + 24;
  room(sumsHeight);
  y -= 22;
  const sumsX = LEFT + half + 6;
  let sumY = y;
  for (const s of bill.sums) { text(s.label, sumsX, sumY, { color: MUTED }); textRight(money(s.amount), AMOUNT, sumY); sumY -= 17; }
  if (bill.sums.length) sumY -= 6;
  page.drawRectangle({ x: sumsX - 10, y: sumY - 13, width: RIGHT - sumsX + 10, height: 27, color: GREEN });
  text('Total', sumsX, sumY - 4, { size: 11.5, font: bold, color: WHITE }); textRight(money(bill.total), AMOUNT, sumY - 4, { size: 11.5, font: bold, color: WHITE });
  sumY -= 32;
  for (const s of bill.settled) { text(s.label, sumsX, sumY, { color: s.strong ? INK : MUTED, font: s.strong ? bold : regular }); textRight(money(s.amount), AMOUNT, sumY, { font: s.strong ? bold : regular }); sumY -= 17; }
  if (bill.currency === 'INR') { text('AMOUNT IN WORDS', LEFT, y, { size: 8, font: bold, color: GREEN }); y = block(rupeesInWords(bill.total), LEFT, y - 14, half - 30, { size: 9.5 }) - 8; }
  const sumsPage = page;
  if (paymentText.length) {
    room(44);
    text('PAYMENTS RECEIVED', LEFT, y, { size: 8, font: bold, color: GREEN }); y -= 15;
    paymentText.forEach(([line, more], i) => {
      room(30);
      text(line, LEFT, y, { size: 9 }); textRight(money(bill.payments[i]!.amount), LEFT + half - 24, y, { size: 9, font: bold }); y -= 12;
      if (more) y = block(more, LEFT, y, half - 30, { size: 8, color: MUTED });
      y -= 5;
    });
  }
  if (page === sumsPage) y = Math.min(y, sumY);
  if (bill.notes) {
    const lines = wrap(bill.notes, regular, 9, RIGHT - LEFT);
    y -= 10; room(Math.min(lines.length, 3) * 13 + 20);
    text('NOTES', LEFT, y, { size: 8, font: bold, color: GREEN }); y -= 14;
    for (const l of lines) { room(13); text(l, LEFT, y, { size: 9, color: MUTED }); y -= 13; }
  }

  const sheets = pdf.getPages();
  sheets.forEach((sheet, i) => {
    page = sheet;
    rule(50);
    text(`Thank you for choosing ${safe(bill.seller.name)}.`.slice(0, 90), LEFT, 36, { size: 8.5, font: bold, color: GREEN });
    text('This is a computer-generated invoice and needs no signature.', LEFT, 24, { size: 8, color: MUTED });
    textRight(`${bill.number}  \u2022  Page ${i + 1} of ${sheets.length}`, RIGHT, 24, { size: 8, color: MUTED });
  });
  return pdf.save();
}
