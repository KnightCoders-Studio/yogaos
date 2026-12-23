import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@yogaos/database';
import { createDefaultStudioWebsiteConfig, StudioWebsiteConfigSchema, landingOrder } from '@yogaos/contracts';
import { AuditService } from '../src/common/services/audit.service.js';
import { CryptoService } from '../src/common/services/crypto.service.js';
import { InstituteService } from '../src/modules/institute/institute.service.js';
import { deleteRefundPhotos } from '../src/modules/institute/shop-refund-photos.js';
import { ShopService } from '../src/modules/institute/shop.service.js';
import { markYttcTrainee } from '../src/modules/institute/yttc-trainee.js';
import { WebsiteService } from '../src/modules/website/website.service.js';

/** One stock for the public shop and YTTC use: orders hold it, sales and kit take it, returns put it back. */
describe('Shop and inventory', () => {
  const crypto = new CryptoService();
  const shop = new ShopService(crypto);
  const institute = new InstituteService(crypto, {} as any);
  const website = new WebsiteService(new AuditService());
  const stamp = `${Date.now()}`;
  let tenantId = '', ownerId = '', matId = '', manualId = '', studentId = '', traineeId = '';
  const tokens: Record<string, string> = {};
  const owner = (over: object = {}) => ({ id: ownerId, activeTenantId: tenantId, activeRole: 'OWNER', allBranches: true, effectivePermissions: ['billing:record_payment', 'billing:view_financials', 'institute:store_manage'], ...over }) as any;
  const row = async (id: string) => (await institute.inventorySummary(owner())).find((p: any) => p.id === id)!;
  const codeOf = async (id: string) => (await shop.studentShop(`Bearer ${tokens.student}`)).orders.find((o) => o.id === id)?.pickupCode;
  const order = (quantity: number, paymentChoice = 'OFFLINE', who = 'student', productId = matId) => shop.order(`Bearer ${tokens[who]}`, { items: [{ productId, quantity }], paymentChoice });

  beforeAll(async () => {
    tenantId = (await prisma.organization.create({ data: { name: `Shop ${stamp}`, slug: `shop-${stamp}`, timezone: 'Asia/Kolkata' } })).id;
    ownerId = (await prisma.user.create({ data: { email: `shop.${stamp}@example.test`, fullName: 'Owner' } })).id;
    const branchId = (await prisma.branch.create({ data: { tenantId, name: 'B', slug: `shop-b-${stamp}`, streetAddress: '1', city: 'Pune', state: 'MH', stateCode: '27', postalCode: '411001', phone: '9800000004', email: `sb.${stamp}@example.test` } })).id;
    const student = async (fullName: string, prefix: string, journey: string) => {
      const s = await prisma.student.create({ data: { tenantId, homeBranchId: branchId, fullName, mobilePhone: `+91${prefix}${stamp.slice(-8)}`, status: 'ACTIVE', emergencyContactName: 'P', emergencyContactRelation: 'P', emergencyContactPhone: '+919900000003' } });
      tokens[journey] = 'st_' + crypto.generateRandomToken(32);
      await prisma.studentPortalSession.create({ data: { tenantId, studentId: s.id, academyJourney: journey, tokenHash: crypto.hashToken(tokens[journey]!), expiresAt: new Date(Date.now() + 3600000) } });
      return s.id;
    };
    studentId = await student('Asha', '96', 'student');
    traineeId = await student('Tara', '95', 'training');
    await markYttcTrainee(prisma, tenantId, traineeId, ownerId);
    await prisma.instituteProductCategory.create({ data: { tenantId, code: 'MATS', name: 'Yoga mats' } });
    // 10 mats, 3 of them kept for YTTC; 5 manuals for YTTC only.
    const base = { category: 'MATS', reorderLevel: 1, status: 'ACTIVE' };
    matId = (await institute.save(owner(), 'products', { ...base, name: 'Mat', priceMinor: 80000, usage: 'BOTH', keepForStudio: 3, description: 'Soft mat' })).id;
    manualId = (await institute.save(owner(), 'products', { ...base, name: 'YTTC manual', priceMinor: 0, usage: 'INTERNAL' })).id;
    await institute.save(owner(), 'stock', { productId: matId, kind: 'IN', quantity: 10, reason: 'Supplier' });
    await institute.save(owner(), 'stock', { productId: manualId, kind: 'IN', quantity: 5, reason: 'Printed' });
  });

  afterAll(async () => {
    for (const m of ['studentPortalSession', 'instituteRefundRequest', 'instituteOrderPickup', 'instituteKitIssue', 'instituteStoreOrder', 'instituteStockMovement', 'instituteProduct', 'instituteProductCategory', 'studioWebsite', 'auditLog', 'studentActivity', 'student', 'branch']) await (prisma as any)[m].deleteMany({ where: { tenantId } });
    await prisma.organization.deleteMany({ where: { id: tenantId } });
    await prisma.user.deleteMany({ where: { id: ownerId } });
  });

  it('shows only sellable items to students, without the units kept for YTTC', async () => {
    for (const who of ['student', 'training']) {
      const { products } = await shop.studentShop(`Bearer ${tokens[who]}`);
      expect(products.map((p) => [p.name, p.available])).toEqual([['Mat', 7]]);
    }
    await expect(shop.studentShop('Bearer st_wrong')).rejects.toThrow();
    await expect(order(1, 'OFFLINE', 'student', manualId)).rejects.toThrow('not for sale');
  });

  it('holds stock while an order waits and frees it when cancelled', async () => {
    const { id } = await order(6);
    expect(await row(matId)).toMatchObject({ onHand: 10, reserved: 6, sellable: 1 });
    await expect(order(2, 'OFFLINE', 'training')).rejects.toThrow('only 1 left');
    await expect(shop.cancelByStudent(`Bearer ${tokens.training}`, id)).rejects.toThrow('not found');
    await shop.cancelByStudent(`Bearer ${tokens.student}`, id);
    expect(await row(matId)).toMatchObject({ onHand: 10, reserved: 0, sellable: 7 });
  });

  it('takes stock and counts the sale only once the payment is confirmed', async () => {
    const sales = async () => (await institute.reports(owner())).income.storeSalesMinor;
    const { id } = await order(2, 'ONLINE');
    await shop.payOnlineTest(`Bearer ${tokens.student}`, id);
    await expect(shop.cancelByStudent(`Bearer ${tokens.student}`, id)).rejects.toThrow('already paid');
    expect(await sales()).toBe(0);
    await expect(shop.confirm(owner(), id, { paymentMode: 'BITCOIN' })).rejects.toThrow('how the customer paid');
    await expect(shop.confirm(owner({ effectivePermissions: ['institute:store_manage'] }), id, { paymentMode: 'UPI' })).rejects.toThrow('Permission');
    await shop.confirm(owner(), id, { paymentMode: 'UPI' });
    await expect(shop.confirm(owner(), id, { paymentMode: 'UPI' })).rejects.toThrow('already handled');
    expect(await row(matId)).toMatchObject({ onHand: 8, reserved: 0, sellable: 5 });
    expect(await sales()).toBe(160000);
    await shop.handOver(owner(), id, { code: await codeOf(id) });
    expect((await shop.studentShop(`Bearer ${tokens.student}`)).orders[0]).toMatchObject({ id, status: 'HANDED_OVER', totalMinor: 160000 });
    // Returned: stock is back and the sale leaves the report.
    await shop.cancel(owner(), id, { reason: 'Wrong colour' });
    expect(await row(matId)).toMatchObject({ onHand: 10 });
    expect(await sales()).toBe(0);
  });

  it('completes an unpaid order in one step, tells the student and can undo a mistake', async () => {
    const mine = async (id: string) => (await shop.studentShop(`Bearer ${tokens.student}`)).orders.find((o) => o.id === id)!;
    const { id } = await order(2);
    expect(await mine(id)).toMatchObject({ status: 'PENDING', handedOverAt: null });
    await expect(shop.reopen(owner(), id)).rejects.toThrow('completed');
    await shop.confirm(owner(), id, { paymentMode: 'CASH', handOver: true, code: await codeOf(id) });
    expect(await row(matId)).toMatchObject({ onHand: 8, reserved: 0 });
    expect((await mine(id)).handedOverAt).toBeInstanceOf(Date);
    await expect(shop.reopen(owner({ effectivePermissions: [] }), id)).rejects.toThrow('Permission');
    await shop.reopen(owner(), id);
    expect(await mine(id)).toMatchObject({ status: 'CONFIRMED', handedOverAt: null });
    await shop.handOver(owner(), id, { code: await codeOf(id) });
    // The stock went down once only, whatever happened to the status afterwards.
    expect(await row(matId)).toMatchObject({ onHand: 8 });
    await shop.cancel(owner(), id, {});
    expect(await row(matId)).toMatchObject({ onHand: 10 });
  });

  it('needs the code from the student to complete an order and stops guessing', async () => {
    const { id } = await order(1);
    const code = (await codeOf(id))!, wrong = code === '000000' ? '000001' : '000000';
    expect(code).toMatch(/^\d{6}$/);
    // Staff never receive the code, in either list of orders.
    expect(JSON.stringify([await shop.orders(owner()), await institute.list(owner(), 'orders', 1)])).not.toContain(code);
    await expect(shop.confirm(owner(), id, { paymentMode: 'CASH', handOver: true })).rejects.toThrow('6-digit code');
    await shop.confirm(owner(), id, { paymentMode: 'CASH' });
    for (const left of ['4 tries', '3 tries', '2 tries', '1 try']) await expect(shop.handOver(owner(), id, { code: wrong })).rejects.toThrow(left);
    await expect(shop.handOver(owner(), id, { code: wrong })).rejects.toThrow('Too many');
    await expect(shop.handOver(owner(), id, { code })).rejects.toThrow('Too many');
    await prisma.instituteOrderPickup.update({ where: { checkoutId: id }, data: { lockedUntil: new Date(Date.now() - 1000) } });
    await shop.handOver(owner(), id, { code });
    expect(await codeOf(id)).toBeNull();
    // Undo gives a new code, because staff already know the old one.
    await shop.reopen(owner(), id);
    expect((await prisma.instituteOrderPickup.findUniqueOrThrow({ where: { checkoutId: id } })).failedAttempts).toBe(0);
    await shop.cancel(owner(), id, {});
  });

  it('takes a refund request with photos and lets the studio confirm or reject it', async () => {
    const student = `Bearer ${tokens.student}`, png = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]).toString('base64')}`;
    const ask = (id: string, over: object = {}) => shop.askRefund(student, id, { issue: 'The mat is torn', photos: [png], ...over });
    const before = (await row(matId)).onHand;
    const { id } = await order(2);
    await expect(ask(id)).rejects.toThrow('paid order');
    await shop.confirm(owner(), id, { paymentMode: 'CASH', handOver: true, code: await codeOf(id) });
    await expect(shop.askRefund(`Bearer ${tokens.training}`, id, { issue: 'Not mine', photos: [png] })).rejects.toThrow('paid order');
    await expect(ask(id, { photos: [] })).rejects.toThrow('photo');
    await expect(ask(id, { photos: ['data:image/png;base64,' + Buffer.from('<script>').toString('base64')] })).rejects.toThrow('JPG, PNG');
    await expect(ask(id, { issue: ' ' })).rejects.toThrow('what is wrong');
    const first = await ask(id);
    await expect(ask(id)).rejects.toThrow('already looking');
    await expect(shop.cancel(owner(), id, {})).rejects.toThrow('refund request');
    const listed = (await shop.orders(owner())).orders.find((o) => o.id === id)!.refunds[0]!;
    expect(listed).toMatchObject({ id: first.id, status: 'PENDING', issue: 'The mat is torn', photoCount: 1, amountMinor: 160000 });
    expect(await shop.staffRefundPhoto(owner(), first.id, '0')).toEqual({ dataUrl: png });
    await expect(shop.staffRefundPhoto(owner({ activeTenantId: 'other' }), first.id, '0')).rejects.toThrow('not found');
    await expect(shop.staffRefundPhoto(owner(), first.id, '7')).rejects.toThrow('not found');
    await expect(shop.rejectRefund(owner(), first.id, {})).rejects.toThrow('why');
    await shop.rejectRefund(owner(), first.id, { note: 'Used for a month' });
    expect((await shop.studentShop(student)).orders.find((o) => o.id === id)).toMatchObject({ status: 'HANDED_OVER', canAskRefund: true, refunds: [{ status: 'REJECTED', staffNote: 'Used for a month' }] });

    const second = await ask(id);
    await expect(shop.approveRefund(owner({ effectivePermissions: [] }), second.id, { refundMode: 'UPI', restock: false })).rejects.toThrow('Permission');
    await expect(shop.approveRefund(owner(), second.id, { refundMode: 'UPI' })).rejects.toThrow('returned items');
    const sales = async () => (await institute.reports(owner())).income.storeSalesMinor, sold = await sales();
    const both = await Promise.allSettled([1, 2].map(() => shop.approveRefund(owner(), second.id, { refundMode: 'UPI', restock: false })));
    expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    // Damaged: the money leaves the sales, the items do not come back.
    expect(await sales()).toBe(sold - 160000);
    expect((await row(matId)).onHand).toBe(before - 2);
    expect((await shop.studentShop(student)).orders.find((o) => o.id === id)).toMatchObject({ status: 'CANCELLED', canAskRefund: false });
    await institute.adjustStock(owner(), { productId: matId, action: 'RECEIVE', quantity: 2 });
    const { photos } = await prisma.instituteRefundRequest.findUniqueOrThrow({ where: { id: second.id } });
    const all = [...photos, ...(await prisma.instituteRefundRequest.findUniqueOrThrow({ where: { id: first.id } })).photos];
    await deleteRefundPhotos(all);

    // Not collected yet: no photo needed, and good items go back to stock.
    const { id: paid } = await order(1);
    await shop.confirm(owner(), paid, { paymentMode: 'CASH' });
    const third = await ask(paid, { photos: undefined });
    await expect(shop.handOver(owner(), paid, { code: await codeOf(paid) })).rejects.toThrow('refund request');
    await shop.approveRefund(owner(), third.id, { refundMode: 'CASH', restock: true });
    expect((await row(matId)).onHand).toBe(before);
  });

  it('never sells the last units twice', async () => {
    const results = await Promise.allSettled([order(5), order(5, 'OFFLINE', 'training')]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const { orders } = await shop.orders(owner());
    const waiting = orders.filter((o) => o.status === 'PENDING');
    expect(waiting).toHaveLength(1);
    await prisma.instituteStoreOrder.updateMany({ where: { checkoutId: waiting[0]!.id }, data: { createdAt: new Date(Date.now() - 49 * 3600000) } });
    expect((await shop.orders(owner())).orders.find((o) => o.id === waiting[0]!.id)?.late).toBe(true);
    await shop.cancel(owner(), waiting[0]!.id, {});
  });

  it('sells at the counter within the sellable stock', async () => {
    await expect(shop.counterSale(owner(), { items: [{ productId: matId, quantity: 8 }], paymentMode: 'CASH' })).rejects.toThrow('only 7');
    await expect(shop.counterSale(owner(), { items: [{ productId: manualId, quantity: 1 }], paymentMode: 'CASH' })).rejects.toThrow('for sale');
    const { id } = await shop.counterSale(owner(), { items: [{ productId: matId, quantity: 1 }], paymentMode: 'CASH', customerName: 'Ravi' });
    expect((await shop.orders(owner())).orders.find((o) => o.id === id)).toMatchObject({ status: 'HANDED_OVER', source: 'COUNTER', customer: { name: 'Ravi' } });
    expect(await row(matId)).toMatchObject({ onHand: 9, sellable: 6 });
    await expect(institute.save(owner(), 'orders', { productId: matId, quantity: 1, paymentMode: 'CASH' })).rejects.toThrow('Inventory & Shop');
  });

  it('gives YTTC kit to trainees from the kept units and takes it back', async () => {
    const kit = await shop.kit(owner());
    expect(kit.trainees.map((t) => t.name)).toEqual(['Tara']);
    await expect(shop.giveKit(owner(), { studentId, items: [{ productId: matId, quantity: 1 }] })).rejects.toThrow('YTTC trainee');
    await expect(shop.giveKit(owner(), { studentId: traineeId, items: [{ productId: matId, quantity: 1 }, { productId: manualId, quantity: 6 }] })).rejects.toThrow('only 5');
    expect(await row(matId)).toMatchObject({ onHand: 9, keepForStudio: 3 });
    await shop.giveKit(owner(), { studentId: traineeId, items: [{ productId: matId, quantity: 1 }, { productId: manualId, quantity: 1 }] });
    expect(await row(matId)).toMatchObject({ onHand: 8, keepForStudio: 2, sellable: 6 });
    const mat = (await shop.kit(owner())).issues.find((i) => i.productName === 'Mat')!;
    await shop.returnKit(owner(), mat.id);
    await expect(shop.returnKit(owner(), mat.id)).rejects.toThrow('Already returned');
    expect(await row(matId)).toMatchObject({ onHand: 9, keepForStudio: 3, sellable: 6 });
  });

  it('lists shop items on the website, also for a site saved before the shop existed', async () => {
    const config = createDefaultStudioWebsiteConfig(`Shop ${stamp}`, `shop-${stamp}`);
    const { shop: _shop, ...landing } = config.landing!;
    const old = { ...config, landing: { ...landing, order: landing.order.filter((k) => k !== 'shop') } };
    const parsed = StudioWebsiteConfigSchema.parse(old);
    expect(landingOrder(parsed.landing!).indexOf('shop')).toBe(landingOrder(parsed.landing!).indexOf('courses') + 1);
    await website.saveDraft(tenantId, ownerId, old);
    await website.publish(tenantId, ownerId);
    const site = await website.getPublicWebsite(`shop-${stamp}`);
    expect(site.config.landing!.shop.title).toBeTruthy();
    expect(site.products).toEqual([{ id: matId, name: 'Mat', description: 'Soft mat', category: 'Yoga mats', priceMinor: 80000, imageUrl: null, inStock: true }]);
    expect(await website.getPublicShowcase(`shop-${stamp}`)).not.toHaveProperty('products');
  });

  it('gives readable SKUs, accepts own ones and refuses duplicates', async () => {
    const base = { category: 'MATS', priceMinor: 100, reorderLevel: 1, status: 'ACTIVE' };
    expect((await row(matId)).sku).toMatch(/^MAT-MAT-\d{4}$/);
    const { sku } = await institute.suggestSku(owner(), 'MATS', 'Cork block');
    expect(sku).toMatch(/^MAT-COR-\d{4}$/);
    const own = await institute.save(owner(), 'products', { ...base, name: 'Strap', sku: ' strap-01 ' });
    expect(own.sku).toBe('STRAP-01');
    await expect(institute.save(owner(), 'products', { ...base, name: 'Other', sku: 'STRAP-01' })).rejects.toThrow('already used by Strap');
    await expect(institute.save(owner(), 'products', { ...base, name: 'Other', sku: 'bad sku!' })).rejects.toThrow('SKU can have');
    expect((await institute.save(owner(), 'products', { priceMinor: 200 }, own.id)).sku).toBe('STRAP-01');
    await institute.inventoryBulk(owner(), { type: 'PRODUCTS', rows: [{ ...base, name: 'Bulk A', openingStock: 2, costMinor: 50 }, { ...base, name: 'Bulk B', sku: 'BULK-B' }] });
    const all = (await institute.inventorySummary(owner())).map((p) => p.sku);
    expect(new Set(all).size).toBe(all.length);
    expect(all).toContain('BULK-B');
  });

  it('receives, writes off and counts stock with an average cost', async () => {
    const { id } = await institute.save(owner(), 'products', { name: 'Bolster', category: 'MATS', priceMinor: 90000, reorderLevel: 1, status: 'ACTIVE' });
    const adjust = (action: string, quantity: number, more = {}) => institute.adjustStock(owner(), { productId: id, action, quantity, ...more });
    await adjust('RECEIVE', 10, { unitCostMinor: 40000 });
    await adjust('RECEIVE', 10, { unitCostMinor: 60000, note: 'Bill 12' });
    expect(await row(id)).toMatchObject({ onHand: 20, costMinor: 50000 });
    await adjust('DAMAGE', 2);
    await expect(adjust('DAMAGE', 100)).rejects.toThrow('Only 18');
    expect((await adjust('COUNT', 15)).onHand).toBe(15);
    expect((await adjust('COUNT', 15)).message).toContain('matches');
    const { movements } = await institute.stockLedger(owner(), { productId: id });
    expect(movements.map((m) => [m.type, m.kind, m.quantity, m.by])).toEqual([['COUNT', 'OUT', 3, 'Owner'], ['DAMAGE', 'OUT', 2, 'Owner'], ['PURCHASE', 'IN', 10, 'Owner'], ['PURCHASE', 'IN', 10, 'Owner']]);
    expect(JSON.stringify((await shop.studentShop(`Bearer ${tokens.student}`)).products)).not.toContain('cost');
  });

  it('sells a whole cart in one order and takes back a single product', async () => {
    const bolster = (await institute.inventorySummary(owner())).find((p) => p.name === 'Bolster')!;
    const before = (await row(matId)).onHand;
    const items = [{ productId: matId, quantity: 2 }, { productId: bolster.id, quantity: 1 }];
    const cart = (more = {}) => shop.order(`Bearer ${tokens.student}`, { items, paymentChoice: 'OFFLINE', ...more });
    await expect(cart({ items: [items[0], { productId: bolster.id, quantity: 20 }] })).rejects.toThrow('Bolster: only 15');
    expect(await row(matId)).toMatchObject({ reserved: 0 });
    await expect(cart({ expectedTotalMinor: 1 })).rejects.toThrow('price changed');
    const { id } = await cart({ expectedTotalMinor: 250000 });
    const mine = (await shop.studentShop(`Bearer ${tokens.student}`)).orders.find((o) => o.id === id)!;
    expect(mine).toMatchObject({ status: 'PENDING', totalMinor: 250000 });
    expect(mine.lines).toHaveLength(2);
    await shop.confirm(owner(), id, { paymentMode: 'UPI', handOver: true, code: await codeOf(id) });
    expect((await row(matId)).onHand).toBe(before - 2);
    expect((await row(bolster.id)).onHand).toBe(14);
    const line = (await shop.orders(owner())).orders.find((o) => o.id === id)!.lines.find((l) => l.name === 'Bolster')!;
    await shop.cancel(owner(), id, { lineId: line.id });
    expect((await shop.orders(owner())).orders.find((o) => o.id === id)).toMatchObject({ status: 'HANDED_OVER', totalMinor: 160000 });
    expect((await row(bolster.id)).onHand).toBe(15);
    await shop.cancel(owner(), id, {});
    expect((await row(matId)).onHand).toBe(before);
  });
});
