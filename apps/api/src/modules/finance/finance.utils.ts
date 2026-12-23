/**
 * Pure decimal-safe arithmetic and CSV safety helpers for Phase 9 Finance Consolidation.
 */

export function roundMoney(value: number): number {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

export function sumMoney(values: number[]): number {
  const paise = values.reduce((acc, v) => acc + Math.round((Number(v) || 0) * 100), 0);
  return paise / 100;
}

export function computeNetCollected(gross: number, refunds: number): number {
  return (Math.round(gross * 100) - Math.round(refunds * 100)) / 100;
}

export function computeDueStatus(params: {
  expected: number;
  paid: number;
  isPastDue?: boolean;
}): 'PAID' | 'PARTIALLY_PAID' | 'PENDING' | 'OVERDUE' {
  const balance = Math.round((params.expected - params.paid) * 100) / 100;
  if (balance <= 0) return 'PAID';
  if (params.paid > 0) return params.isPastDue ? 'OVERDUE' : 'PARTIALLY_PAID';
  return params.isPastDue ? 'OVERDUE' : 'PENDING';
}

/** Escapes CSV cell values and neutralizes spreadsheet formula injection (=, +, -, @, tab, CR). Numbers stay numbers. */
export function escapeCsvCell(raw: unknown): string {
  if (typeof raw === 'number') return String(raw);
  const str = String(raw ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export function buildCsv(headers: string[], rows: Array<Array<unknown>>): string {
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(','));
  }
  return lines.join('\r\n');
}
