import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CreateBatchSchema,
  UpdateBatchSchema,
  BatchPricingPackageInputSchema,
  BatchListQuerySchema,
  BatchStatusEnum,
  BatchCategoryEnum,
} from '../dist/index.js';

const BRANCH_ID = '11111111-1111-4111-8111-111111111111';

test('CreateBatchSchema allows incomplete V2 Draft without Room, ClassType, Teacher, or weekly slots', () => {
  const parsed = CreateBatchSchema.parse({
    name: 'Foundation Vinyasa',
    branchId: BRANCH_ID,
    startDate: '2026-09-01T00:00:00.000Z',
  });
  assert.equal(parsed.status, 'DRAFT');
  assert.equal(parsed.category, 'PRACTICING');
  assert.equal(parsed.deliveryMode, 'OFFLINE');
  assert.equal(parsed.classTypeId, undefined);
  assert.equal(parsed.roomId, undefined);
  assert.equal(parsed.instructorId, undefined);
});

test('BatchCategoryEnum and BatchStatusEnum include Prompt 1 categories and PUBLISHED status', () => {
  assert.deepEqual(BatchCategoryEnum.options, ['YTTC', 'PRACTICING', 'THERAPY', 'OTHER']);
  assert.ok(BatchStatusEnum.options.includes('PUBLISHED'));
  assert.ok(BatchStatusEnum.options.includes('DRAFT'));
  assert.ok(BatchStatusEnum.options.includes('PAUSED'));
  assert.ok(BatchStatusEnum.options.includes('COMPLETED'));
  assert.ok(BatchStatusEnum.options.includes('ARCHIVED'));

  const q = BatchListQuerySchema.parse({ category: 'YTTC', deliveryMode: 'ONLINE', status: 'DRAFT' });
  assert.equal(q.category, 'YTTC');
  assert.equal(q.deliveryMode, 'ONLINE');
});

test('BatchPricingPackageInputSchema validates positive duration, non-negative prices, and discount bounds', () => {
  const validMonthly = BatchPricingPackageInputSchema.parse({
    intervalType: 'MONTHLY',
    price: 2500,
    discountType: 'PERCENT',
    discountValue: 10,
  });
  assert.equal(validMonthly.price, 2500);

  const validCustom = BatchPricingPackageInputSchema.parse({
    label: '45-Day Retreat',
    intervalType: 'CUSTOM',
    durationDays: 45,
    price: 8000,
    discountType: 'FIXED',
    discountValue: 500,
  });
  assert.equal(validCustom.durationDays, 45);

  assert.throws(() =>
    BatchPricingPackageInputSchema.parse({
      intervalType: 'CUSTOM',
      price: 1000,
    })
  );

  assert.throws(() =>
    BatchPricingPackageInputSchema.parse({
      intervalType: 'MONTHLY',
      price: -10,
    })
  );

  assert.throws(() =>
    BatchPricingPackageInputSchema.parse({
      intervalType: 'MONTHLY',
      price: 1000,
      discountType: 'PERCENT',
      discountValue: 120,
    })
  );

  assert.throws(() =>
    BatchPricingPackageInputSchema.parse({
      intervalType: 'MONTHLY',
      price: 1000,
      discountType: 'FIXED',
      discountValue: 1500,
    })
  );

  assert.throws(() =>
    BatchPricingPackageInputSchema.parse({
      intervalType: 'MONTHLY',
      price: 1000,
      discountType: 'NONE',
      discountValue: 50,
    })
  );
});

test('UpdateBatchSchema allows nullable instructorId and defaultSequenceVersionId', () => {
  const parsed = UpdateBatchSchema.parse({
    instructorId: null,
    defaultSequenceVersionId: null,
    category: 'OTHER',
    customCategoryLabel: 'Prenatal Support',
  });
  assert.equal(parsed.instructorId, null);
  assert.equal(parsed.customCategoryLabel, 'Prenatal Support');
});
