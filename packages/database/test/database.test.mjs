// Export smoke test only (not counted as unit/integration test coverage)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { PlanType, MembershipStatus, UserRole, BookingStatus } = require('../dist/index.js');

test('[smoke] database package exports generated Prisma enums including COURSE_PACKAGE', () => {
  assert.equal(PlanType.COURSE_PACKAGE, 'COURSE_PACKAGE');
  assert.equal(PlanType.CLASS_PACK, 'CLASS_PACK');
  assert.equal(MembershipStatus.ACTIVE, 'ACTIVE');
  assert.equal(UserRole.OWNER, 'OWNER');
  assert.equal(BookingStatus.BOOKED, 'BOOKED');
});
