// Schema smoke tests only (not counted as unit/integration test coverage)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  PlanTypeEnum,
  CreateMembershipPlanSchema,
  StudentPortalDashboardSchema,
} = require('../dist/index.js');

test('[smoke] PlanTypeEnum supports all four package/plan types including COURSE_PACKAGE', () => {
  assert.deepEqual(PlanTypeEnum.options, [
    'TIME_UNLIMITED',
    'CLASS_PACK',
    'SINGLE_DROP_IN',
    'COURSE_PACKAGE',
  ]);
});

test('[smoke] CreateMembershipPlanSchema requires batchId when planType is COURSE_PACKAGE', () => {
  const missingBatch = CreateMembershipPlanSchema.safeParse({
    name: 'Morning Hatha Course',
    planType: 'COURSE_PACKAGE',
    price: 2500,
    validityDays: 30,
  });
  assert.equal(missingBatch.success, false);

  const validCourse = CreateMembershipPlanSchema.safeParse({
    name: 'Morning Hatha Course',
    planType: 'COURSE_PACKAGE',
    price: 2500,
    validityDays: 30,
    batchId: '11111111-1111-4111-8111-111111111111',
    yogaStyle: 'Hatha Yoga',
    includedYogaTopics: ['Surya Namaskar', 'Pranayama'],
  });
  assert.equal(validCourse.success, true);
});

test('[smoke] CreateMembershipPlanSchema requires positive creditCount for CLASS_PACK', () => {
  const noCredits = CreateMembershipPlanSchema.safeParse({
    name: '10 Class Pack',
    planType: 'CLASS_PACK',
    price: 3000,
    validityDays: 30,
  });
  assert.equal(noCredits.success, false);
  assert.equal(typeof StudentPortalDashboardSchema.parse, 'function');
});
