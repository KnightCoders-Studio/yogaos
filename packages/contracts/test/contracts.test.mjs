// Schema smoke tests only (not counted as unit/integration test coverage)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  PlanTypeEnum,
  CreateMembershipPlanSchema,
  StudentPortalDashboardSchema,
  UpdateClassTypeSchema,
  UpdateOrganizationTaxSettingsSchema,
  UpdateAsanaSchema,
  UpdateBranchSchema,
  studioInstant,
  studioLocalDate,
  studioLocalTime,
} = require('../dist/index.js');

test('partial updates preserve omitted fields', () => {
  assert.deepEqual(UpdateClassTypeSchema.parse({ name: 'New name' }), { name: 'New name' });
  assert.deepEqual(UpdateBranchSchema.parse({ isActive: false }), { isActive: false });
  assert.deepEqual(UpdateOrganizationTaxSettingsSchema.parse({ legalEntityName: 'Example' }), { legalEntityName: 'Example' });
  assert.deepEqual(UpdateAsanaSchema.parse({ englishName: 'New name' }), { englishName: 'New name' });
});

test('studio schedules use local date boundaries, including daylight saving changes', () => {
  const start = studioInstant('2026-12-14', '00:15', 'Asia/Kolkata');
  assert.equal(start.toISOString(), '2026-12-13T18:45:00.000Z');
  assert.equal(studioLocalDate(start, 'Asia/Kolkata'), '2026-12-14');
  assert.equal(studioLocalTime(start, 'Asia/Kolkata'), '00:15');
  assert.equal(studioInstant('2026-03-08', '09:00', 'America/New_York').toISOString(), '2026-03-08T13:00:00.000Z');
  assert.ok(Number.isNaN(studioInstant('2026-03-08', '02:30', 'America/New_York').getTime()));
});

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
