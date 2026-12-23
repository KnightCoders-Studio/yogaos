import test from 'node:test';
import assert from 'node:assert/strict';
import { INVENTORY_HEADERS, parseInventoryCsv } from '../src/lib/inventory-csv.ts';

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

test('product import takes optional SKU, cost, unit, supplier and barcode', () => {
  const head = INVENTORY_HEADERS.PRODUCTS.join(',');
  const [full, plain] = parseInventoryCsv(`${head}\nMat,MATS,999,3,ACTIVE,10,mat-1,450.50,pcs,Acme,8901\nBlock,MATS,300,3,ACTIVE,0,,,,,`, 'PRODUCTS', ['MATS']);
  assert.deepEqual(full, { name: 'Mat', category: 'MATS', priceMinor: 99900, reorderLevel: 3, status: 'ACTIVE', openingStock: 10, sku: 'MAT-1', costMinor: 45050, unit: 'pcs', supplier: 'Acme', barcode: '8901' });
  assert.deepEqual(plain, { name: 'Block', category: 'MATS', priceMinor: 30000, reorderLevel: 3, status: 'ACTIVE', openingStock: 0 });
  assert.throws(() => parseInventoryCsv(`${head}\nMat,MATS,999,3,ACTIVE,10,,abc,,,`, 'PRODUCTS', ['MATS']));
});
