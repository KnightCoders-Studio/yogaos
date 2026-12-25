import type { FastifyReply } from 'fastify';
import type { BillFile } from './bill-documents.js';

/** Sends an invoice as a file to download; it is private, so nothing on the way may keep a copy. */
export function sendBill(reply: FastifyReply, { number, pdf }: BillFile) {
  return reply.header('Content-Type', 'application/pdf')
    .header('Content-Disposition', `attachment; filename="invoice-${number.replace(/[^A-Za-z0-9._-]/g, '-')}.pdf"`)
    .header('Cache-Control', 'private, no-store')
    .send(Buffer.from(pdf));
}
