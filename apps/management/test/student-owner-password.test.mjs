import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');

test('Owner Login Access uses the permanent password API and one-time generated password controls', () => {
  const modal = read('../src/components/student-login-access-modal.tsx');
  assert.match(modal, /setOwnerStudentPassword/);
  assert.match(modal, /Set Password/);
  assert.match(modal, /Reset Password/);
  assert.match(modal, /Auto Generate Password/);
  assert.match(modal, /Password status/);
  assert.match(modal, /maxLength=\{8\}/);
  assert.match(modal, /navigator\.clipboard\.writeText\(generated\)/);
  assert.doesNotMatch(modal, /provisionLocalTestStudentLogin|startStudentActivation|initiateStudentPinReset/);
});

test('Academy main login accepts registered email or mobile and uses Unified Login', () => {
  const page = read('../../academy/src/app/login/page.tsx');
  assert.match(page, /Email or mobile number/);
  assert.match(page, /unifiedLogin\(/);
  assert.match(page, /password your studio gave you/);
});
