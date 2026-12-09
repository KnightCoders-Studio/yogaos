// RBAC matrix smoke tests only (not counted as unit/integration test coverage)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { UserRole, Permissions, hasPermission } = require('../dist/index.js');

test('[smoke] OWNER holds every declared permission', () => {
  for (const perm of Object.values(Permissions)) {
    assert.equal(hasPermission(UserRole.OWNER, perm), true, `OWNER should have ${perm}`);
  }
});

test('[smoke] RECEPTIONIST is blocked from clinical health narratives and refunds', () => {
  assert.equal(hasPermission(UserRole.RECEPTIONIST, Permissions.STUDENT_HEALTH_VIEW), false);
  assert.equal(hasPermission(UserRole.RECEPTIONIST, Permissions.BILLING_ISSUE_REFUND), false);
  assert.equal(hasPermission(UserRole.RECEPTIONIST, Permissions.BOOKING_CREATE), true);
  assert.equal(hasPermission(UserRole.RECEPTIONIST, Permissions.ATTENDANCE_CHECK_IN), true);
});

test('[smoke] INSTRUCTOR can view health alerts and launch conductor, but cannot manage billing', () => {
  assert.equal(hasPermission(UserRole.INSTRUCTOR, Permissions.STUDENT_HEALTH_VIEW), true);
  assert.equal(hasPermission(UserRole.INSTRUCTOR, Permissions.CONDUCTOR_LAUNCH), true);
  assert.equal(hasPermission(UserRole.INSTRUCTOR, Permissions.BILLING_RECORD_PAYMENT), false);
});
