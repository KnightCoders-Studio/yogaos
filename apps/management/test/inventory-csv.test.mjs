import test from 'node:test';
import assert from 'node:assert/strict';
import { parseInventoryCsv } from '../src/lib/inventory-csv.ts';

test('product import handles quoted names and INR amounts', () => {
  const rows = parseInventoryCsv('name,category,price_inr,reorder_level,status,opening_stock\r\n"Mat, premium",MATS,1250.50,3,ACTIVE,10\r\n', 'PRODUCTS', ['MATS']);
  assert.deepEqual(rows, [{ name: 'Mat, premium', category: 'MATS', priceMinor: 125050, reorderLevel: 3, status: 'ACTIVE', openingStock: 10 }]);
});

test('product import rejects a category outside the master', () => {
  assert.throws(() => parseInventoryCsv('name,category,price_inr,reorder_level,status,opening_stock\nMat,OTHER,500,2,ACTIVE,3', 'PRODUCTS', ['MATS']));
});

test('stock import rejects malformed quantities', () => {
  assert.throws(() => parseInventoryCsv('sku,movement,quantity,reason\nYOS-123,OUT,1.5,Damage', 'STOCK'));
});
