import { describe, expect, it } from 'vitest';
import { FinanceQuerySchema, RecordOfflinePaymentSchema } from '@yogaos/contracts';
import {
  buildCsv,
  computeDueStatus,
  computeNetCollected,
  escapeCsvCell,
  sumMoney,
} from '../src/modules/finance/finance.utils.js';

describe('Phase 9 — Unified Studio Finance & Revenue Management', () => {
  it('computes decimal-safe sums and net collections without floating point drift', () => {
    const gross = sumMoney([0.1, 0.2, 1499.7]);
    expect(gross).toBe(1500);
    expect(computeNetCollected(1500, 499.99)).toBe(1000.01);
  });

  it('classifies student dues status accurately', () => {
    expect(computeDueStatus({ expected: 1000, paid: 1000 })).toBe('PAID');
    expect(computeDueStatus({ expected: 1000, paid: 400 })).toBe('PARTIALLY_PAID');
    expect(computeDueStatus({ expected: 1000, paid: 400, isPastDue: true })).toBe('OVERDUE');
    expect(computeDueStatus({ expected: 1000, paid: 0 })).toBe('PENDING');
    expect(computeDueStatus({ expected: 1000, paid: 0, isPastDue: true })).toBe('OVERDUE');
  });

  it('escapes CSV values and prevents formula injection', () => {
    expect(escapeCsvCell('=CMD("calc")')).toBe('"\'=CMD(""calc"")"');
    expect(escapeCsvCell('+100')).toBe("'+100");
    expect(escapeCsvCell('Normal, Text')).toBe('"Normal, Text"');
    const csv = buildCsv(['Name', 'Amount'], [['Aarav', 1500]]);
    expect(csv).toBe('Name,Amount\r\nAarav,1500');
  });

  it('validates finance query and offline payment schemas', () => {
    expect(FinanceQuerySchema.safeParse({ dateFrom: '2026-12-01', dateTo: '2026-12-20' }).success).toBe(true);
    expect(FinanceQuerySchema.safeParse({ dateFrom: '20-12-2026' }).success).toBe(false);

    expect(
      RecordOfflinePaymentSchema.safeParse({
        studentId: '11111111-1111-4111-8111-111111111111',
        amount: 2000,
        paymentMode: 'UPI',
        idempotencyKey: 'offpay_12345678',
      }).success
    ).toBe(true);

    expect(
      RecordOfflinePaymentSchema.safeParse({
        studentId: '11111111-1111-4111-8111-111111111111',
        amount: -50,
        paymentMode: 'CASH',
        idempotencyKey: 'offpay_12345678',
      }).success
    ).toBe(false);
  });
});
