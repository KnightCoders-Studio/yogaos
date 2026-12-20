import { describe, expect, it } from 'vitest';
import { ReportsQuerySchema } from '@yogaos/contracts';

describe('Phase 10 — Owner Reports & Operational Alerts', () => {
  it('validates reports query filters and rejects malformed dates', () => {
    expect(
      ReportsQuerySchema.safeParse({
        dateFrom: '2026-12-01',
        dateTo: '2026-12-20',
        branchId: '11111111-1111-4111-8111-111111111111',
      }).success
    ).toBe(true);

    expect(ReportsQuerySchema.safeParse({ dateFrom: 'not-a-date' }).success).toBe(false);
    expect(ReportsQuerySchema.safeParse({ branchId: 'bad-uuid' }).success).toBe(false);
  });
});
