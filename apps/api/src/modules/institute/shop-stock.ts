import type { Prisma } from '@yogaos/database';
import { prisma } from '@yogaos/database';

type Db = Prisma.TransactionClient | typeof prisma;

/** SALE = sold in the shop, INTERNAL = YTTC/studio use only, BOTH = sold, with `keepForStudio` units held back. */
export const PRODUCT_USAGES = ['SALE', 'INTERNAL', 'BOTH'] as const;

export type StockFigures = {
  /** Units physically in the studio. */
  onHand: number;
  /** Units held for student orders that wait for payment. */
  reserved: number;
};

/** Stock of every product, or only of `productIds`. */
export async function stockFigures(db: Db, tenantId: string, productIds?: string[]): Promise<Map<string, StockFigures>> {
  const only = productIds ? { productId: { in: productIds } } : {};
  const [movements, pending] = await Promise.all([
    db.instituteStockMovement.groupBy({ by: ['productId', 'kind'], where: { tenantId, ...only }, _sum: { quantity: true } }),
    db.instituteStoreOrder.groupBy({ by: ['productId'], where: { tenantId, status: 'PENDING', ...only }, _sum: { quantity: true } }),
  ]);
  const map = new Map<string, StockFigures>();
  const of = (id: string) => { let f = map.get(id); if (!f) map.set(id, (f = { onHand: 0, reserved: 0 })); return f; };
  for (const m of movements) of(m.productId).onHand += (m.kind === 'IN' ? 1 : -1) * (m._sum.quantity ?? 0);
  for (const p of pending) of(p.productId).reserved += p._sum.quantity ?? 0;
  return map;
}

/** Units that can still be sold: not held for an order, and not kept for YTTC/studio use. */
export function sellableUnits(product: { usage: string; keepForStudio: number; status: string }, stock?: StockFigures): number {
  if (!stock || product.status !== 'ACTIVE' || product.usage === 'INTERNAL') return 0;
  return Math.max(0, stock.onHand - stock.reserved - (product.usage === 'BOTH' ? product.keepForStudio : 0));
}

const shopSelect = { id: true, name: true, description: true, imageUrl: true, priceMinor: true, category: true, usage: true, keepForStudio: true, status: true, rel_category: { select: { name: true } } } as const;

/** Products customers may buy, with the units left. Used by the website and the student shop. */
export async function shopProducts(db: Db, tenantId: string) {
  const products = await db.instituteProduct.findMany({ where: { tenantId, status: 'ACTIVE', usage: { not: 'INTERNAL' } }, select: shopSelect, orderBy: { createdAt: 'desc' } });
  const stock = products.length ? await stockFigures(db, tenantId, products.map((p) => p.id)) : new Map<string, StockFigures>();
  return products.map((p) => ({ id: p.id, name: p.name, description: p.description, imageUrl: p.imageUrl, priceMinor: p.priceMinor, category: p.rel_category.name, available: sellableUnits(p, stock.get(p.id)) }));
}
