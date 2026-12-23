export type InventoryImportType = 'PRODUCTS' | 'STOCK';

export const INVENTORY_HEADERS: Record<InventoryImportType, string[]> = {
  PRODUCTS: ['name', 'category', 'price_inr', 'reorder_level', 'status', 'opening_stock', 'sku', 'cost_inr', 'unit', 'supplier', 'barcode'],
  STOCK: ['sku', 'movement', 'quantity', 'reason'],
};

/** Files made with the first template end here; the later columns are optional. */
const PRODUCT_BASE_COLUMNS = 6;

function csvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === '"') {
      if (quoted && text[index + 1] === '"') { cell += '"'; index++; }
      else if (!quoted && cell !== '') throw new Error('Malformed CSV quote');
      else quoted = !quoted;
    } else if (char === ',' && !quoted) {
      row.push(cell.trim()); cell = '';
    } else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && text[index + 1] === '\n') index++;
      row.push(cell.trim());
      if (row.some(value => value !== '')) rows.push(row);
      row = []; cell = '';
    } else cell += char;
  }
  if (quoted) throw new Error('Unclosed CSV quote');
  row.push(cell.trim());
  if (row.some(value => value !== '')) rows.push(row);
  return rows;
}

export function parseInventoryCsv(text: string, type: InventoryImportType, categoryCodes: readonly string[] = []): Record<string, string | number>[] {
  const rows = csvRows(text.replace(/^\uFEFF/, ''));
  const all = INVENTORY_HEADERS[type];
  const expected = type === 'PRODUCTS' && rows[0]?.length === PRODUCT_BASE_COLUMNS ? all.slice(0, PRODUCT_BASE_COLUMNS) : all;
  if (!rows.length || rows[0]!.join(',').toLowerCase() !== expected.join(',')) {
    throw new Error(`CSV columns must be: ${all.join(', ')}`);
  }
  if (rows.length < 2 || rows.length > 501) throw new Error('Include 1 to 500 data rows');
  const categories = new Set(categoryCodes.map(code => code.toUpperCase()));
  return rows.slice(1).map((cells, index) => {
    const line = index + 2;
    if (cells.length !== expected.length) throw new Error(`Row ${line}: expected ${expected.length} columns`);
    if (type === 'PRODUCTS') {
      const [name, category, price, threshold, status, opening, sku, cost, unit, supplier, barcode] = cells;
      if (!name || !categories.has(category!.toUpperCase())) throw new Error(`Row ${line}: product name or category is not in the active category master`);
      if (!/^(0|[1-9]\d*)(\.\d{1,2})?$/.test(price!) || Number(price) > 1000000) throw new Error(`Row ${line}: price must be a valid INR amount`);
      if (!/^\d+$/.test(threshold!) || !/^\d+$/.test(opening!) || Number(threshold) > 100000000 || Number(opening) > 100000) throw new Error(`Row ${line}: stock quantity is invalid`);
      if (!['ACTIVE', 'INACTIVE'].includes(status!.toUpperCase())) throw new Error(`Row ${line}: status must be ACTIVE or INACTIVE`);
      if (cost && (!/^(0|[1-9]\d*)(\.\d{1,2})?$/.test(cost) || Number(cost) > 1000000)) throw new Error(`Row ${line}: cost must be a valid INR amount`);
      const extra = { ...(sku ? { sku: sku.toUpperCase() } : {}), ...(cost ? { costMinor: Math.round(Number(cost) * 100) } : {}), ...(unit ? { unit } : {}), ...(supplier ? { supplier } : {}), ...(barcode ? { barcode } : {}) };
      return { name: name!, category: category!.toUpperCase(), priceMinor: Math.round(Number(price) * 100), reorderLevel: Number(threshold), status: status!.toUpperCase(), openingStock: Number(opening), ...extra } as Record<string, string | number>;
    }
    const [sku, kind, quantity, reason] = cells;
    if (!sku || !['IN', 'OUT'].includes(kind!.toUpperCase()) || !/^[1-9]\d*$/.test(quantity!) || Number(quantity) > 100000 || !reason) throw new Error(`Row ${line}: SKU, movement, quantity or reason is invalid`);
    return { sku: sku!.toUpperCase(), kind: kind!.toUpperCase(), quantity: Number(quantity), reason: reason! } as Record<string, string | number>;
  });
}
