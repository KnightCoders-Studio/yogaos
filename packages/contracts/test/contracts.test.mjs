// Schema smoke tests only (not counted as unit/integration test coverage)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  StudentPortalDashboardSchema,
  UpdateClassTypeSchema,
  UpdateOrganizationTaxSettingsSchema,
  UpdateBranchSchema,
  studioInstant,
  studioLocalDate,
  studioLocalTime,
} = require('../dist/index.js');

test('partial updates preserve omitted fields', () => {
  assert.deepEqual(UpdateClassTypeSchema.parse({ name: 'New name' }), { name: 'New name' });
  assert.deepEqual(UpdateBranchSchema.parse({ isActive: false }), { isActive: false });
  assert.deepEqual(UpdateOrganizationTaxSettingsSchema.parse({ legalEntityName: 'Example' }), { legalEntityName: 'Example' });
});

test('studio schedules use local date boundaries, including daylight saving changes', () => {
  const start = studioInstant('2026-12-14', '00:15', 'Asia/Kolkata');
  assert.equal(start.toISOString(), '2026-12-13T18:45:00.000Z');
  assert.equal(studioLocalDate(start, 'Asia/Kolkata'), '2026-12-14');
  assert.equal(studioLocalTime(start, 'Asia/Kolkata'), '00:15');
  assert.equal(studioInstant('2026-03-08', '09:00', 'America/New_York').toISOString(), '2026-03-08T13:00:00.000Z');
  assert.ok(Number.isNaN(studioInstant('2026-03-08', '02:30', 'America/New_York').getTime()));
});

test('[smoke] StudentPortalDashboardSchema is exported cleanly', () => {
  assert.equal(typeof StudentPortalDashboardSchema.parse, 'function');
});
