import { describe, expect, it, vi } from 'vitest';

vi.mock('@yogaos/database', () => ({ prisma: {}, PaymentMode: {}, PaymentStatus: { COMPLETED: 'COMPLETED' }, ReconciliationStatus: {} }));

import { addDays, daysBetween, feeStatusFor, nextPeriod, paidUntilFrom } from './batch-fees.service.js';

describe('batch fees date logic', () => {
  it('takes paid-until from the latest paid period', () => {
    expect(paidUntilFrom([])).toBeNull();
    expect(paidUntilFrom([{ periodEnd: new Date('2026-12-31T00:00:00Z') }, { periodEnd: null }, { periodEnd: new Date('2027-01-30T00:00:00Z') }])).toBe('2027-01-30');
  });

  it('adds days across month ends', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
    expect(daysBetween('2026-12-22', '2027-01-01')).toBe(10);
  });

  it('classifies regular class fees', () => {
    const base = { batchEndDate: null, today: '2026-12-22', dueSoonDays: 7 };
    expect(feeStatusFor({ ...base, paidUntil: null }).feeStatus).toBe('NOT_SET');
    expect(feeStatusFor({ ...base, paidUntil: '2026-12-21' })).toEqual({ feeStatus: 'OVERDUE', daysLeft: -1 });
    expect(feeStatusFor({ ...base, paidUntil: '2026-12-22' }).feeStatus).toBe('DUE_SOON');
    expect(feeStatusFor({ ...base, paidUntil: '2026-12-29' }).feeStatus).toBe('DUE_SOON');
    expect(feeStatusFor({ ...base, paidUntil: '2026-12-30' }).feeStatus).toBe('PAID');
  });

  it('treats a fixed batch paid to its end as complete', () => {
    expect(feeStatusFor({ paidUntil: '2027-01-31', batchEndDate: '2027-01-31', today: '2027-01-30', dueSoonDays: 7 }).feeStatus).toBe('COMPLETE');
  });

  it('continues the next month from paid-until', () => {
    expect(nextPeriod({ paidUntil: '2026-12-31', enrollmentStart: '2026-12-01', today: '2027-01-05', durationDays: 30, batchEndDate: null }))
      .toEqual({ periodStart: '2027-01-01', periodEnd: '2027-01-30' });
  });

  it('starts the first period on the enrollment start, or today', () => {
    expect(nextPeriod({ paidUntil: null, enrollmentStart: '2026-12-10', today: '2026-12-22', durationDays: 30, batchEndDate: null }).periodStart).toBe('2026-12-10');
    expect(nextPeriod({ paidUntil: null, enrollmentStart: null, today: '2026-12-22', durationDays: 30, batchEndDate: null }).periodStart).toBe('2026-12-22');
  });

  it('caps a period at a fixed batch end and honours a chosen start', () => {
    expect(nextPeriod({ paidUntil: null, enrollmentStart: '2027-01-01', today: '2027-01-01', durationDays: 90, batchEndDate: '2027-01-21' }))
      .toEqual({ periodStart: '2027-01-01', periodEnd: '2027-01-21' });
    expect(nextPeriod({ paidUntil: '2026-09-30', enrollmentStart: null, today: '2026-12-22', durationDays: 30, batchEndDate: null, periodStart: '2026-12-22' }))
      .toEqual({ periodStart: '2026-12-22', periodEnd: '2027-01-20' });
  });
});
