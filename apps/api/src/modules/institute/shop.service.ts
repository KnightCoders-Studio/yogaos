import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { prisma, type Prisma } from '@yogaos/database';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
import { assertStudentSessionOrigin } from '../../common/security/student-session-policy.js';
import { CryptoService } from '../../common/services/crypto.service.js';
import { assertAllBranchesAccess, extractUserBranchScope } from '../../common/utils/branch-scope.util.js';
import { serializableTransaction } from '../../common/utils/serializable-transaction.js';
import { shopBill, shopOrderNumber } from '../billing/bill-documents.js';
import { checkPickupCode, issuePickupCode } from './shop-pickup.js';
import { deleteRefundPhotos, parseRefundPhotos, readRefundPhoto, saveRefundPhotos } from './shop-refund-photos.js';
import { sellableUnits, shopProducts, stockFigures } from './shop-stock.js';
import { yttcTraineeIds } from './yttc-trainee.js';

type Tx = Prisma.TransactionClient;
type Body = Record<string, unknown>;
const bad = (m: string): never => { throw new BadRequestException(m); };
const asBody = (raw: unknown): Body => (raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Body) : {});
const quantityOf = (v: unknown, max = 100000): number => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 1 && v <= max ? v : bad(`Enter a quantity from 1 to ${max}`));
const textOf = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const PAYMENT_MODES = ['CASH', 'UPI', 'CARD', 'BANK_TRANSFER'];
const paymentModeOf = (v: unknown): string => (typeof v === 'string' && PAYMENT_MODES.includes(v) ? v : bad('Choose how the customer paid'));
/** Short number people can read out at the counter. */
const orderNumber = shopOrderNumber;
type Line = { productId: string; quantity: number };
/** The products of a cart: every product once, each with its own quantity. */
function linesOf(raw: unknown, maxUnits: number): Line[] {
  const lines = Array.isArray(raw) ? raw.map((i) => ({ productId: String(asBody(i).productId ?? ''), quantity: quantityOf(asBody(i).quantity, maxUnits) })) : [];
  if (!lines.length) bad('Add at least one product');
  if (lines.length > MAX_LINES) bad(`Up to ${MAX_LINES} different products fit in one order`);
  if (new Set(lines.map((l) => l.productId)).size !== lines.length) bad('Each product can be listed only once');
  return lines;
}
/** Order rows of one checkout, kept in the order they were found. */
function byCheckout<T extends { checkoutId: string }>(rows: T[]): T[][] {
  const map = new Map<string, T[]>();
  for (const row of rows) { const group = map.get(row.checkoutId); if (group) group.push(row); else map.set(row.checkoutId, [row]); }
  return [...map.values()];
}
/** A returned line does not change the state of the rest of its order. */
const mainRow = <T extends { status: string }>(rows: T[]): T => rows.find((r) => r.status !== 'CANCELLED') ?? rows[0]!;
const totalOf = (rows: { status: string; totalMinor: number }[]) => {
  const active = rows.filter((r) => r.status !== 'CANCELLED');
  return (active.length ? active : rows).reduce((sum, r) => sum + r.totalMinor, 0);
};
/** A student cannot hold more unpaid orders than this, so stock is not blocked by abandoned orders. */
const MAX_PENDING = 5;
const MAX_UNITS = 20;
const MAX_LINES = 30;
const LATE_HOURS = 48;
/** How often a student may ask again for the same order after a refusal. */
const MAX_REFUND_REQUESTS = 3;
type RefundRow = Prisma.InstituteRefundRequestGetPayload<object>;
/** A refund as both sides see it; photos are fetched one by one with a signed-in request. */
const refundView = (r: RefundRow) => ({
  id: r.id, createdAt: r.createdAt, status: r.status, issue: r.issue, photoCount: r.photos.length, lineIds: r.lineIds, amountMinor: r.amountMinor,
  refundMode: r.refundMode, reference: r.reference, staffNote: r.staffNote, restocked: r.restocked, decidedAt: r.decidedAt,
});

/**
 * Shop: students order products from their dashboard and pay online or at the studio; the studio confirms the
 * payment (stock goes down) and hands the item over. Staff also sell at the counter and give YTTC kit to trainees.
 */
@Injectable()
export class ShopService {
  constructor(private readonly crypto: CryptoService) {}

  private async transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    try { return await serializableTransaction(fn); } catch (e) {
      if ((e as { code?: string })?.code === 'P2034') throw new ConflictException('Someone else changed this stock just now. Please try again.');
      throw e;
    }
  }
  private move(tx: Tx, tenantId: string, productId: string, kind: 'IN' | 'OUT', quantity: number, type: 'SALE' | 'RETURN' | 'KIT' | 'DAMAGE', reason: string, userId: string) {
    return tx.instituteStockMovement.create({ data: { tenantId, productId, kind, quantity, type, reason, userId } });
  }
  private log(tx: Tx, tenantId: string, userId: string | null, action: string, resourceType: string, resourceId: string) {
    return tx.auditLog.create({ data: { tenantId, userId, action, resourceType, resourceId } });
  }

  /** Checks every line against the sellable stock and returns the products with today's price. */
  private async priced(tx: Tx, tenantId: string, lines: Line[]) {
    const ids = lines.map((l) => l.productId);
    const [products, stock] = [
      await tx.instituteProduct.findMany({ where: { id: { in: ids }, tenantId, status: 'ACTIVE', usage: { not: 'INTERNAL' } } }),
      await stockFigures(tx, tenantId, ids),
    ];
    return lines.map((line) => {
      const product = products.find((p) => p.id === line.productId);
      if (!product) throw new NotFoundException('A product in this order is not for sale any more');
      const left = sellableUnits(product, stock.get(product.id));
      if (left < line.quantity) bad(left ? `${product.name}: only ${left} left in stock` : `${product.name} is out of stock`);
      return { product, quantity: line.quantity };
    });
  }

  // ── Student side ───────────────────────────────────────────────────────────

  private async student(auth?: string) {
    if (!auth?.startsWith('Bearer ')) throw new UnauthorizedException('Student sign-in required');
    const s = await prisma.studentPortalSession.findUnique({ where: { tokenHash: this.crypto.hashToken(auth.slice(7)) }, include: { student: true, organization: true } });
    if (!s || s.revokedAt || s.expiresAt < new Date() || s.student.deletedAt || s.student.status !== 'ACTIVE' || s.organization.deletedAt || s.student.tenantId !== s.tenantId) throw new UnauthorizedException('Student session expired or inactive');
    await assertStudentSessionOrigin(s);
    return s;
  }

  async studentShop(auth?: string) {
    const s = await this.student(auth);
    const [products, orders, pickups, refunds] = await Promise.all([
      shopProducts(prisma, s.tenantId),
      prisma.instituteStoreOrder.findMany({ where: { tenantId: s.tenantId, studentId: s.studentId }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: 200, include: { rel_productId: { select: { name: true, imageUrl: true } } } }),
      prisma.instituteOrderPickup.findMany({ where: { tenantId: s.tenantId, checkoutId: { in: await this.openCheckouts(s.tenantId, s.studentId) } }, select: { checkoutId: true, code: true } }),
      prisma.instituteRefundRequest.findMany({ where: { tenantId: s.tenantId, studentId: s.studentId }, orderBy: { createdAt: 'desc' }, take: 200 }),
    ]);
    const codes = new Map(pickups.map((p) => [p.checkoutId, p.code]));
    return {
      studentId: s.studentId,
      products,
      orders: byCheckout(orders).slice(0, 50).map((rows) => {
        const o = mainRow(rows), asked = refunds.filter((r) => r.checkoutId === o.checkoutId);
        return {
          id: o.checkoutId, number: orderNumber(o.checkoutId), createdAt: o.createdAt, status: o.status, totalMinor: totalOf(rows),
          /** Only the student sees this code; the studio has to ask for it. */
          pickupCode: codes.get(o.checkoutId) ?? null,
          refunds: asked.map(refundView),
          canAskRefund: (o.status === 'CONFIRMED' || o.status === 'HANDED_OVER') && asked.length < MAX_REFUND_REQUESTS && !asked.some((r) => r.status === 'PENDING'),
          paymentChoice: o.paymentChoice, onlineTestPaid: o.onlineTestPaid, cancelReason: o.cancelReason, paidAt: o.paidAt, handedOverAt: o.handedOverAt,
          lines: rows.map((l) => ({ id: l.id, productName: l.rel_productId.name, imageUrl: l.rel_productId.imageUrl, quantity: l.quantity, totalMinor: l.totalMinor, returned: l.status === 'CANCELLED' && o.status !== 'CANCELLED' })),
        };
      }),
    };
  }

  private async openCheckouts(tenantId: string, studentId: string): Promise<string[]> {
    const rows = await prisma.instituteStoreOrder.findMany({ where: { tenantId, studentId, source: 'STUDENT', status: { in: ['PENDING', 'CONFIRMED'] } }, select: { checkoutId: true }, distinct: ['checkoutId'] });
    return rows.map((r) => r.checkoutId);
  }

  /** Asks the studio to refund a paid order, or some of its products, with the reason and photos. */
  async askRefund(auth: string | undefined, id: string, raw: unknown) {
    const s = await this.student(auth), body = asBody(raw), issue = textOf(body.issue, 1000);
    if (!issue || issue.length < 5) return bad('Tell the studio what is wrong');
    const photos = parseRefundPhotos(body.photos), wanted = Array.isArray(body.lineIds) ? [...new Set(body.lineIds.map(String))] : null;
    if (wanted && !wanted.length) bad('Choose at least one product');
    const saved = await this.transaction(async (tx) => {
      const rows = await tx.instituteStoreOrder.findMany({ where: { checkoutId: id, tenantId: s.tenantId, studentId: s.studentId, status: { in: ['CONFIRMED', 'HANDED_OVER'] } } });
      if (!rows.length) throw new NotFoundException('Only a paid order can be refunded');
      const lines = wanted ? rows.filter((r) => wanted.includes(r.id)) : rows;
      if (wanted && lines.length !== wanted.length) bad('One of these products was already returned. Refresh the page.');
      if (rows[0]!.status === 'HANDED_OVER' && !photos.length) bad('Add at least one photo of the product');
      const earlier = await tx.instituteRefundRequest.findMany({ where: { tenantId: s.tenantId, checkoutId: id }, select: { status: true } });
      if (earlier.some((r) => r.status === 'PENDING')) bad('The studio is already looking at a refund for this order');
      if (earlier.length >= MAX_REFUND_REQUESTS) bad('You cannot ask again for this order. Please talk to the studio.');
      const request = await tx.instituteRefundRequest.create({ data: { tenantId: s.tenantId, checkoutId: id, studentId: s.studentId, lineIds: lines.map((l) => l.id), issue, photos: photos.map((p) => p.name), amountMinor: lines.reduce((sum, l) => sum + l.totalMinor, 0) } });
      await this.log(tx, s.tenantId, null, 'SHOP_REFUND_REQUESTED', 'InstituteRefundRequest', request.id);
      return { id: request.id, message: 'Refund request sent. You will see the answer here.' };
    });
    try { await saveRefundPhotos(photos); } catch (e) {
      await deleteRefundPhotos(photos.map((p) => p.name));
      await prisma.instituteRefundRequest.deleteMany({ where: { id: saved.id, tenantId: s.tenantId, status: 'PENDING' } });
      throw e;
    }
    return saved;
  }

  /** Places an order for the whole cart and holds its stock until the studio confirms the payment or it is cancelled. */
  async order(auth: string | undefined, raw: unknown) {
    const s = await this.student(auth), body = asBody(raw), lines = linesOf(body.items, MAX_UNITS), choice = body.paymentChoice;
    if (choice !== 'ONLINE' && choice !== 'OFFLINE') bad('Choose to pay online or at the studio');
    const checkoutId = randomUUID();
    await this.transaction(async (tx) => {
      const waiting = await tx.instituteStoreOrder.groupBy({ by: ['checkoutId'], where: { tenantId: s.tenantId, studentId: s.studentId, status: 'PENDING' } });
      if (waiting.length >= MAX_PENDING) bad(`You already have ${MAX_PENDING} orders waiting. Pay for or cancel one first.`);
      const items = await this.priced(tx, s.tenantId, lines);
      const total = items.reduce((sum, i) => sum + i.product.priceMinor * i.quantity, 0);
      if (typeof body.expectedTotalMinor === 'number' && body.expectedTotalMinor !== total) throw new ConflictException('A price changed. Check your cart and order again.');
      await tx.instituteStoreOrder.createMany({ data: items.map(({ product, quantity }) => ({
        tenantId: s.tenantId, checkoutId, productId: product.id, studentId: s.studentId, quantity, unitPriceMinor: product.priceMinor, totalMinor: product.priceMinor * quantity,
        status: 'PENDING', source: 'STUDENT', paymentChoice: choice as string, paidAt: null,
      })) });
      await issuePickupCode(tx, s.tenantId, checkoutId);
      await this.log(tx, s.tenantId, null, 'SHOP_ORDER_PLACED', 'InstituteStoreOrder', checkoutId);
    });
    return { id: checkoutId, message: choice === 'ONLINE' ? 'Order placed. Pay online now; the studio then confirms it.' : 'Order placed. Pay at the studio and collect your items there.' };
  }

  private async ownPending(tx: Tx, auth: string | undefined, id: string) {
    const s = await this.student(auth);
    const order = await tx.instituteStoreOrder.findFirst({ where: { checkoutId: id, tenantId: s.tenantId, studentId: s.studentId, status: 'PENDING' } });
    if (!order) throw new NotFoundException('Order not found or already handled');
    return { s, order };
  }

  /** Test checkout (no real money): records that the student paid online; the studio still confirms. */
  async payOnlineTest(auth: string | undefined, id: string) {
    return this.transaction(async (tx) => {
      const { s, order } = await this.ownPending(tx, auth, id);
      if (order.paymentChoice !== 'ONLINE') bad('This order is set to pay at the studio');
      await tx.instituteStoreOrder.updateMany({ where: { checkoutId: id, tenantId: s.tenantId, status: 'PENDING' }, data: { onlineTestPaid: true, reference: `TEST-${id.slice(0, 8).toUpperCase()}` } });
      await this.log(tx, s.tenantId, null, 'SHOP_ORDER_ONLINE_TEST_PAID', 'InstituteStoreOrder', id);
      return { message: 'Payment received (test). The studio will confirm your order.' };
    });
  }

  async cancelByStudent(auth: string | undefined, id: string) {
    return this.transaction(async (tx) => {
      const { s, order } = await this.ownPending(tx, auth, id);
      if (order.onlineTestPaid) bad('You already paid for this order. Ask the studio to cancel it.');
      await tx.instituteStoreOrder.updateMany({ where: { checkoutId: id, tenantId: s.tenantId, status: 'PENDING' }, data: { status: 'CANCELLED', cancelReason: 'Cancelled by student' } });
      await this.log(tx, s.tenantId, null, 'SHOP_ORDER_CANCELLED', 'InstituteStoreOrder', id);
      return { message: 'Order cancelled.' };
    });
  }

  // ── Studio side ────────────────────────────────────────────────────────────

  private staff(u: AuthenticatedUser, permission: 'billing:record_payment' | 'institute:store_manage') {
    if (!u.activeTenantId || !u.activeRole) throw new ForbiddenException('Select an institute');
    assertAllBranchesAccess(extractUserBranchScope(u), 'Institute-wide management');
    if (!u.effectivePermissions?.some((p) => p === permission)) throw new ForbiddenException(`Permission required: ${permission}`);
    return u.activeTenantId;
  }

  /** Orders (waiting ones first in the UI) plus the products and students needed for a counter sale. */
  async orders(u: AuthenticatedUser) {
    const tenantId = this.staff(u, 'billing:record_payment');
    const include = { rel_productId: { select: { name: true, sku: true, imageUrl: true } }, rel_studentId: { select: { id: true, fullName: true, mobilePhone: true } } } as const;
    const asked = await prisma.instituteRefundRequest.findMany({ where: { tenantId, status: 'PENDING' }, select: { checkoutId: true } }), refunding = asked.map((r) => r.checkoutId);
    // Orders that need an answer are always listed in full; finished ones are limited to the latest rows.
    const [open, closed, products] = await Promise.all([
      prisma.instituteStoreOrder.findMany({ where: { tenantId, OR: [{ status: { in: ['PENDING', 'CONFIRMED'] } }, { checkoutId: { in: refunding } }] }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], include }),
      prisma.instituteStoreOrder.findMany({ where: { tenantId, status: { in: ['HANDED_OVER', 'CANCELLED'] }, checkoutId: { notIn: refunding } }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: 400, include }),
      shopProducts(prisma, tenantId),
    ]);
    const refunds = await prisma.instituteRefundRequest.findMany({ where: { tenantId, checkoutId: { in: [...new Set([...open, ...closed].map((o) => o.checkoutId))] } }, orderBy: { createdAt: 'desc' } });
    const late = Date.now() - LATE_HOURS * 3600_000;
    return {
      products,
      orders: byCheckout([...open, ...closed]).map((rows) => {
        const o = mainRow(rows);
        return {
          id: o.checkoutId, number: orderNumber(o.checkoutId), createdAt: o.createdAt, status: o.status, source: o.source, totalMinor: totalOf(rows),
          paymentChoice: o.paymentChoice, onlineTestPaid: o.onlineTestPaid, paymentMode: o.paymentMode, reference: o.reference, paidAt: o.paidAt, handedOverAt: o.handedOverAt, cancelReason: o.cancelReason,
          refunds: refunds.filter((r) => r.checkoutId === o.checkoutId).map(refundView),
          late: o.status === 'PENDING' && o.createdAt.getTime() < late,
          lines: rows.map((l) => ({ id: l.id, name: l.rel_productId.name, sku: l.rel_productId.sku, imageUrl: l.rel_productId.imageUrl, quantity: l.quantity, unitPriceMinor: l.unitPriceMinor, totalMinor: l.totalMinor, returned: l.status === 'CANCELLED' && o.status !== 'CANCELLED' })),
          customer: o.rel_studentId ? { studentId: o.rel_studentId.id, name: o.rel_studentId.fullName, phone: o.rel_studentId.mobilePhone } : { studentId: null, name: o.customerName ?? 'Walk-in customer', phone: null },
        };
      }),
    };
  }

  /** Invoice of a paid order or counter sale. */
  async invoice(u: AuthenticatedUser, id: string) { return shopBill(this.staff(u, 'billing:record_payment'), id); }

  /** The student proves the hand-over with the code from the dashboard. A wrong try is saved before the error is shown. */
  private async requireCode(tenantId: string, id: string, status: 'PENDING' | 'CONFIRMED', code: unknown) {
    const problem = await this.transaction(async (tx) => {
      const order = await tx.instituteStoreOrder.findFirst({ where: { checkoutId: id, tenantId, status }, select: { source: true } });
      if (!order) throw new NotFoundException('This order was already handled. Refresh the list.');
      return order.source === 'STUDENT' ? checkPickupCode(tx, tenantId, id, code) : null;
    });
    if (problem) bad(problem);
  }
  private async noOpenRefund(tx: Tx, tenantId: string, id: string) {
    if (await tx.instituteRefundRequest.count({ where: { tenantId, checkoutId: id, status: 'PENDING' } })) bad('Answer the refund request of this order first');
  }

  /** The studio received the money: the items leave the stock and wait for collection. */
  async confirm(u: AuthenticatedUser, id: string, raw: unknown) {
    const tenantId = this.staff(u, 'billing:record_payment'), body = asBody(raw), paymentMode = paymentModeOf(body.paymentMode), handOver = body.handOver === true;
    if (handOver) await this.requireCode(tenantId, id, 'PENDING', body.code);
    return this.transaction(async (tx) => {
      const rows = await tx.instituteStoreOrder.findMany({ where: { checkoutId: id, tenantId, status: 'PENDING' }, include: { rel_productId: { select: { name: true } } } });
      if (!rows.length) throw new NotFoundException('This order was already handled. Refresh the list.');
      const stock = await stockFigures(tx, tenantId, rows.map((o) => o.productId)), now = new Date();
      for (const row of rows) {
        const onHand = stock.get(row.productId)?.onHand ?? 0;
        if (onHand < row.quantity) bad(`Only ${onHand} of ${row.rel_productId.name} in stock. Receive stock or cancel the order.`);
        await this.move(tx, tenantId, row.productId, 'OUT', row.quantity, 'SALE', `Sold · ${orderNumber(id)}`, u.id);
      }
      await tx.instituteStoreOrder.updateMany({ where: { checkoutId: id, tenantId, status: 'PENDING' }, data: { status: handOver ? 'HANDED_OVER' : 'CONFIRMED', paymentMode, reference: textOf(body.reference, 64), paidAt: now, handedOverAt: handOver ? now : null } });
      await this.log(tx, tenantId, u.id, 'SHOP_ORDER_CONFIRMED', 'InstituteStoreOrder', id);
      return { message: handOver ? 'Order complete. Stock is updated and the student can see that the items were received.' : 'Payment confirmed. The student can now collect the order.' };
    });
  }

  async handOver(u: AuthenticatedUser, id: string, raw: unknown) {
    const tenantId = this.staff(u, 'billing:record_payment');
    await this.requireCode(tenantId, id, 'CONFIRMED', asBody(raw).code);
    return this.transaction(async (tx) => {
      await this.noOpenRefund(tx, tenantId, id);
      const { count } = await tx.instituteStoreOrder.updateMany({ where: { checkoutId: id, tenantId, status: 'CONFIRMED' }, data: { status: 'HANDED_OVER', handedOverAt: new Date() } });
      if (!count) throw new NotFoundException('This order was already handled. Refresh the list.');
      await this.log(tx, tenantId, u.id, 'SHOP_ORDER_HANDED_OVER', 'InstituteStoreOrder', id);
      return { message: 'Order complete. The student can see that the items were received.' };
    });
  }

  /** Undo for an order marked complete by mistake: it is paid and waits for collection again. Stock stays as it is. */
  async reopen(u: AuthenticatedUser, id: string) {
    const tenantId = this.staff(u, 'billing:record_payment');
    return this.transaction(async (tx) => {
      await this.noOpenRefund(tx, tenantId, id);
      const { count } = await tx.instituteStoreOrder.updateMany({ where: { checkoutId: id, tenantId, status: 'HANDED_OVER', source: 'STUDENT' }, data: { status: 'CONFIRMED', handedOverAt: null } });
      if (!count) throw new NotFoundException('Only a completed student order can go back. Refresh the list.');
      await issuePickupCode(tx, tenantId, id);
      await this.log(tx, tenantId, u.id, 'SHOP_ORDER_REOPENED', 'InstituteStoreOrder', id);
      return { message: 'Order is waiting for collection again.' };
    });
  }

  /**
   * Cancels an order. If it was already paid, the items return to the stock and the sale leaves the reports.
   * With `lineId`, only that product of a paid order is returned.
   */
  async cancel(u: AuthenticatedUser, id: string, raw: unknown) {
    const tenantId = this.staff(u, 'billing:record_payment'), body = asBody(raw), reason = textOf(body.reason, 200) ?? 'Cancelled by studio', lineId = textOf(body.lineId, 64);
    return this.transaction(async (tx) => {
      const rows = await tx.instituteStoreOrder.findMany({ where: { checkoutId: id, tenantId, status: { not: 'CANCELLED' }, ...(lineId ? { id: lineId } : {}) } });
      if (!rows.length) throw new NotFoundException('This order was already cancelled. Refresh the list.');
      await this.noOpenRefund(tx, tenantId, id);
      const sold = rows[0]!.status !== 'PENDING';
      if (lineId && !sold) bad('Only a paid order can be returned in part. Cancel the whole order instead.');
      await tx.instituteStoreOrder.updateMany({ where: { id: { in: rows.map((o) => o.id) }, tenantId }, data: { status: 'CANCELLED', cancelReason: reason } });
      if (sold) for (const row of rows) await this.move(tx, tenantId, row.productId, 'IN', row.quantity, 'RETURN', `Returned · ${orderNumber(id)}`, u.id);
      await this.log(tx, tenantId, u.id, sold ? 'SHOP_ORDER_RETURNED' : 'SHOP_ORDER_CANCELLED', 'InstituteStoreOrder', id);
      if (sold) return { message: 'Returned to stock. Give the money back to the customer yourself.' };
      return { message: rows[0]!.onlineTestPaid ? 'Order cancelled. If you received any money for it, give it back yourself.' : 'Order cancelled.' };
    });
  }

  /** The studio gave the money back: the refunded products leave the sales, and go back on the shelf unless damaged. */
  async approveRefund(u: AuthenticatedUser, id: string, raw: unknown) {
    const tenantId = this.staff(u, 'billing:record_payment'), body = asBody(raw), refundMode = paymentModeOf(body.refundMode), restock = body.restock;
    if (typeof restock !== 'boolean') return bad('Choose what happens to the returned items');
    return this.transaction(async (tx) => {
      const request = await tx.instituteRefundRequest.findFirst({ where: { id, tenantId, status: 'PENDING' } });
      if (!request) throw new NotFoundException('This refund was already answered. Refresh the list.');
      const rows = await tx.instituteStoreOrder.findMany({ where: { tenantId, id: { in: request.lineIds }, status: { in: ['CONFIRMED', 'HANDED_OVER'] } } });
      if (rows.length !== request.lineIds.length) bad('These products were already returned. Reject this request.');
      await tx.instituteStoreOrder.updateMany({ where: { tenantId, id: { in: request.lineIds } }, data: { status: 'CANCELLED', cancelReason: 'Refunded' } });
      const number = orderNumber(request.checkoutId);
      for (const row of rows) {
        await this.move(tx, tenantId, row.productId, 'IN', row.quantity, 'RETURN', `Refunded · ${number}`, u.id);
        if (!restock) await this.move(tx, tenantId, row.productId, 'OUT', row.quantity, 'DAMAGE', `Refunded as damaged · ${number}`, u.id);
      }
      await tx.instituteRefundRequest.update({ where: { id }, data: { status: 'APPROVED', refundMode, reference: textOf(body.reference, 64), staffNote: textOf(body.note, 500), restocked: restock, decidedAt: new Date(), decidedByUserId: u.id } });
      await this.log(tx, tenantId, u.id, 'SHOP_REFUND_APPROVED', 'InstituteRefundRequest', id);
      return { message: 'Refund confirmed. The student can see it.' };
    });
  }

  async rejectRefund(u: AuthenticatedUser, id: string, raw: unknown) {
    const tenantId = this.staff(u, 'billing:record_payment'), staffNote = textOf(asBody(raw).note, 500);
    if (!staffNote) bad('Tell the student why the refund is not possible');
    return this.transaction(async (tx) => {
      const { count } = await tx.instituteRefundRequest.updateMany({ where: { id, tenantId, status: 'PENDING' }, data: { status: 'REJECTED', staffNote, decidedAt: new Date(), decidedByUserId: u.id } });
      if (!count) throw new NotFoundException('This refund was already answered. Refresh the list.');
      await this.log(tx, tenantId, u.id, 'SHOP_REFUND_REJECTED', 'InstituteRefundRequest', id);
      return { message: 'Refund rejected. The student can see your reason.' };
    });
  }

  async staffRefundPhoto(u: AuthenticatedUser, id: string, index: string) {
    const tenantId = this.staff(u, 'billing:record_payment');
    const request = await prisma.instituteRefundRequest.findFirst({ where: { id, tenantId }, select: { photos: true } }), name = /^\d$/.test(index) ? request?.photos[Number(index)] : undefined;
    if (!name) throw new NotFoundException('Photo not found');
    return { dataUrl: await readRefundPhoto(name) };
  }

  /** Direct sale at the studio: paid and handed over at once. */
  async counterSale(u: AuthenticatedUser, raw: unknown) {
    const tenantId = this.staff(u, 'billing:record_payment'), body = asBody(raw);
    const lines = linesOf(body.items, 100000), paymentMode = paymentModeOf(body.paymentMode), studentId = textOf(body.studentId, 64), checkoutId = randomUUID();
    return this.transaction(async (tx) => {
      if (studentId && !(await tx.student.count({ where: { id: studentId, tenantId, deletedAt: null } }))) throw new NotFoundException('Student not found');
      const items = await this.priced(tx, tenantId, lines), now = new Date();
      for (const { product, quantity } of items) {
        await tx.instituteStoreOrder.create({ data: {
          tenantId, checkoutId, productId: product.id, studentId, customerName: studentId ? null : textOf(body.customerName, 120), quantity, unitPriceMinor: product.priceMinor, totalMinor: product.priceMinor * quantity,
          paymentMode, reference: textOf(body.reference, 64), status: 'HANDED_OVER', source: 'COUNTER', paidAt: now, handedOverAt: now,
        } });
        await this.move(tx, tenantId, product.id, 'OUT', quantity, 'SALE', `Counter sale · ${orderNumber(checkoutId)}`, u.id);
      }
      await this.log(tx, tenantId, u.id, 'SHOP_COUNTER_SALE', 'InstituteStoreOrder', checkoutId);
      return { id: checkoutId, message: `Sale ${orderNumber(checkoutId)} saved.` };
    });
  }

  // ── YTTC kit ───────────────────────────────────────────────────────────────

  async kit(u: AuthenticatedUser) {
    const tenantId = this.staff(u, 'institute:store_manage');
    const [issues, students, products, stock] = await Promise.all([
      prisma.instituteKitIssue.findMany({ where: { tenantId }, orderBy: { createdAt: 'desc' }, take: 500, include: { product: { select: { name: true, sku: true } }, student: { select: { fullName: true } } } }),
      prisma.student.findMany({ where: { tenantId, deletedAt: null, status: 'ACTIVE' }, select: { id: true, fullName: true }, orderBy: { fullName: 'asc' } }),
      prisma.instituteProduct.findMany({ where: { tenantId, status: 'ACTIVE', usage: { not: 'SALE' } }, select: { id: true, name: true, sku: true, usage: true, keepForStudio: true }, orderBy: { name: 'asc' } }),
      stockFigures(prisma, tenantId),
    ]);
    const trainees = await yttcTraineeIds(prisma, tenantId, students.map((s) => s.id));
    return {
      trainees: students.filter((s) => trainees.has(s.id)).map((s) => ({ id: s.id, name: s.fullName })),
      products: products.map((p) => { const f = stock.get(p.id); return { id: p.id, name: p.name, sku: p.sku, available: f ? Math.max(0, f.onHand - f.reserved) : 0 }; }),
      issues: issues.map((i) => ({ id: i.id, createdAt: i.createdAt, studentId: i.studentId, studentName: i.student.fullName, productName: i.product.name, quantity: i.quantity, note: i.note, returnedAt: i.returnedAt })),
    };
  }

  /** Gives one or more items to a trainee; units kept for the studio are used up first. */
  async giveKit(u: AuthenticatedUser, raw: unknown) {
    const tenantId = this.staff(u, 'institute:store_manage'), body = asBody(raw), studentId = String(body.studentId ?? ''), note = textOf(body.note, 200);
    const items = Array.isArray(body.items) ? body.items.map((i) => ({ productId: String(asBody(i).productId ?? ''), quantity: quantityOf(asBody(i).quantity, 1000) })) : [];
    if (!items.length || items.length > 50) bad('Choose at least one item to give');
    if (new Set(items.map((i) => i.productId)).size !== items.length) bad('Each item can be listed only once');
    return this.transaction(async (tx) => {
      const student = await tx.student.findFirst({ where: { id: studentId, tenantId, deletedAt: null }, select: { fullName: true } });
      if (!student || !(await yttcTraineeIds(tx, tenantId, [studentId])).has(studentId)) throw new NotFoundException('Choose a YTTC trainee');
      const stock = await stockFigures(tx, tenantId, items.map((i) => i.productId));
      for (const item of items) {
        const product = await tx.instituteProduct.findFirst({ where: { id: item.productId, tenantId, status: 'ACTIVE', usage: { not: 'SALE' } } });
        if (!product) throw new NotFoundException('Choose an item kept for YTTC or studio use');
        const f = stock.get(product.id), left = f ? f.onHand - f.reserved : 0;
        if (left < item.quantity) bad(`${product.name}: only ${Math.max(0, left)} available`);
        const issue = await tx.instituteKitIssue.create({ data: { tenantId, productId: product.id, studentId, quantity: item.quantity, note, issuedByUserId: u.id } });
        await this.move(tx, tenantId, product.id, 'OUT', item.quantity, 'KIT', `YTTC kit · ${student.fullName}`, u.id);
        if (product.usage === 'BOTH') await tx.instituteProduct.update({ where: { id: product.id }, data: { keepForStudio: Math.max(0, product.keepForStudio - item.quantity) } });
        await this.log(tx, tenantId, u.id, 'SHOP_KIT_GIVEN', 'InstituteKitIssue', issue.id);
      }
      return { message: `Given to ${student.fullName}.` };
    });
  }

  async returnKit(u: AuthenticatedUser, id: string) {
    const tenantId = this.staff(u, 'institute:store_manage');
    return this.transaction(async (tx) => {
      const issue = await tx.instituteKitIssue.findFirst({ where: { id, tenantId, returnedAt: null }, include: { student: { select: { fullName: true } }, product: { select: { usage: true, keepForStudio: true } } } });
      if (!issue) throw new NotFoundException('Already returned. Refresh the list.');
      await tx.instituteKitIssue.update({ where: { id }, data: { returnedAt: new Date() } });
      await this.move(tx, tenantId, issue.productId, 'IN', issue.quantity, 'KIT', `YTTC kit returned · ${issue.student.fullName}`, u.id);
      if (issue.product.usage === 'BOTH') await tx.instituteProduct.update({ where: { id: issue.productId }, data: { keepForStudio: issue.product.keepForStudio + issue.quantity } });
      await this.log(tx, tenantId, u.id, 'SHOP_KIT_RETURNED', 'InstituteKitIssue', id);
      return { message: 'Item returned to stock.' };
    });
  }
}
