// RBAC matrix unit & smoke checks for @yogaos/permissions
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  UserRole,
  Permissions,
  StudentPortalPermissions,
  hasPermission,
  resolveEffectivePermissions,
} = require('../dist/index.js');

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

test('[unit] ACCOUNTANT has financial/payroll permissions and ZERO health or therapy access', () => {
  assert.equal(hasPermission(UserRole.ACCOUNTANT, Permissions.BILLING_VIEW_FINANCIALS), true);
  assert.equal(hasPermission(UserRole.ACCOUNTANT, Permissions.BILLING_EXPORT_REPORTS), true);
  assert.equal(hasPermission(UserRole.ACCOUNTANT, Permissions.PAYROLL_VIEW), true);
  assert.equal(hasPermission(UserRole.ACCOUNTANT, Permissions.PAYROLL_MANAGE), true);
  assert.equal(hasPermission(UserRole.ACCOUNTANT, Permissions.STUDENT_HEALTH_VIEW), false);
  assert.equal(hasPermission(UserRole.ACCOUNTANT, Permissions.THERAPY_ASSIGNMENT_MANAGE), false);
  assert.equal(hasPermission(UserRole.ACCOUNTANT, Permissions.THERAPY_CASE_READ_ASSIGNED), false);
  assert.equal(hasPermission(UserRole.ACCOUNTANT, Permissions.THERAPY_CASE_WRITE_ASSIGNED), false);
  assert.equal(hasPermission(UserRole.ACCOUNTANT, Permissions.THERAPY_CASE_READ_ALL_OWNER), false);
});

test('[unit] THERAPIST holds assigned therapy & health access without billing/admin access', () => {
  assert.equal(hasPermission(UserRole.THERAPIST, Permissions.STUDENT_HEALTH_VIEW), true);
  assert.equal(hasPermission(UserRole.THERAPIST, Permissions.THERAPY_CASE_READ_ASSIGNED), true);
  assert.equal(hasPermission(UserRole.THERAPIST, Permissions.THERAPY_CASE_WRITE_ASSIGNED), true);
  assert.equal(hasPermission(UserRole.THERAPIST, Permissions.ROLES_MANAGE), false);
  assert.equal(hasPermission(UserRole.THERAPIST, Permissions.BILLING_VIEW_FINANCIALS), false);
});

test('[unit] STUDENT is separated from staff UserRole and StudentPortalPermissions stay disjoint', () => {
  assert.equal(UserRole.STUDENT, undefined);
  assert.equal(UserRole.SUPER_ADMIN, undefined);
  const staffSet = new Set(Object.values(Permissions));
  for (const portalPerm of Object.values(StudentPortalPermissions)) {
    assert.equal(staffSet.has(portalPerm), false);
  }
});

test('[unit] resolveEffectivePermissions enforces OWNER immutability and filters invalid strings', () => {
  const ownerEffective = resolveEffectivePermissions({
    role: UserRole.OWNER,
    customRolePermissions: [Permissions.STAFF_VIEW],
  });
  assert.equal(ownerEffective.includes(Permissions.ORG_MANAGE), true);
  assert.equal(ownerEffective.includes(Permissions.ROLES_MANAGE), true);

  const customEffective = resolveEffectivePermissions({
    role: UserRole.RECEPTIONIST,
    customRolePermissions: [
      Permissions.STAFF_VIEW,
      Permissions.BILLING_VIEW_FINANCIALS,
      StudentPortalPermissions.PORTAL_SELF_PROFILE_READ,
      'not:a_permission',
    ],
  });
  assert.deepEqual(customEffective, [Permissions.STAFF_VIEW, Permissions.BILLING_VIEW_FINANCIALS]);
  assert.equal(hasPermission(customEffective, Permissions.BILLING_VIEW_FINANCIALS), true);
  assert.equal(hasPermission(customEffective, Permissions.ORG_MANAGE), false);
});

test('[unit] institute permissions separate enrollment, grading, certification and financial access', () => {
  assert.equal(hasPermission(UserRole.RECEPTIONIST, Permissions.INSTITUTE_ADMISSIONS), true);
  assert.equal(hasPermission(UserRole.RECEPTIONIST, Permissions.INSTITUTE_ACADEMICS), false);
  assert.equal(hasPermission(UserRole.RECEPTIONIST, Permissions.INSTITUTE_CERTIFICATES), false);
  assert.equal(hasPermission(UserRole.INSTRUCTOR, Permissions.INSTITUTE_TEACH_ASSIGNED), true);
  assert.equal(hasPermission(UserRole.INSTRUCTOR, Permissions.INSTITUTE_ACADEMICS), false);
  assert.equal(hasPermission(UserRole.ACCOUNTANT, Permissions.INSTITUTE_EXPENSES), true);
  assert.equal(hasPermission(UserRole.ACCOUNTANT, Permissions.INSTITUTE_CERTIFICATES), false);
  assert.equal(hasPermission(UserRole.MANAGER, Permissions.INSTITUTE_CERTIFICATES), true);
});
