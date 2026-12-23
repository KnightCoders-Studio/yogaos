import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Prisma } from '@yogaos/database';
import { prisma } from '@yogaos/database';

type Db = Prisma.TransactionClient | typeof prisma;

export function normalizeSku(value: string): string {
  const sku = value.trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9._/-]{1,39}$/.test(sku)) throw new BadRequestException('SKU can have 2 to 40 letters, numbers and - . _ /');
  return sku;
}

export async function assertSkuFree(db: Db, tenantId: string, sku: string): Promise<void> {
  const used = await db.instituteProduct.findFirst({ where: { tenantId, sku }, select: { name: true } });
  if (used) throw new ConflictException(`SKU ${sku} is already used by ${used.name}`);
}

/** Three letters that remind people of the word; "yoga" says nothing in a yoga shop. */
function part(text: string, fallback: string): string {
  const words = text.normalize('NFKD').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
  return (words.find((w) => w !== 'YOGA' && w.length > 1) ?? words[0] ?? fallback).slice(0, 3).padEnd(3, 'X');
}

/** Readable SKUs such as MAT-COT-0001; the number goes up across the whole studio, so it is never repeated. */
export async function skuMaker(db: Db, tenantId: string, taken: Iterable<string> = []): Promise<(category: string, name: string) => string> {
  const rows = await db.instituteProduct.findMany({ where: { tenantId }, select: { sku: true } });
  let last = 0;
  for (const sku of [...rows.map((r) => r.sku), ...taken]) last = Math.max(last, Number(/^[A-Z0-9]{3}-[A-Z0-9]{3}-(\d{4,6})$/.exec(sku)?.[1] ?? 0));
  return (category, name) => `${part(category, 'GEN')}-${part(name, 'ITM')}-${String(++last).padStart(4, '0')}`;
}
