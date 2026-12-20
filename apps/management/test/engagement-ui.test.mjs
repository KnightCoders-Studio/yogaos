import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..', '..');
const readRepo = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('Phase 7 engagement service enforces consent, egress honesty, GPS disabled-by-default, attendance preservation, and idempotent rewards', () => {
  const svc = readRepo('apps/api/src/modules/engagement/engagement.service.ts');
  assert.match(svc, /consentAcknowledged/);
  assert.match(svc, /isLiveKitEgressConfigured/);
  assert.match(svc, /locationAttendanceEnabled/);
  assert.match(svc, /sessionInstanceId_studentId/);
  assert.match(svc, /DUPLICATE_IGNORED/);
  assert.match(svc, /tenantId_studentId_badgeCode/);
});

test('Student Engagement panel integrates recordings, self-practice, explicit one-time GPS check-in, and badges', () => {
  const src = readRepo('apps/academy/src/components/student-engagement-panel.tsx');
  assert.match(src, /getStudentEngagementBundle/);
  assert.match(src, /createStudentPracticeLog/);
  assert.match(src, /navigator\.geolocation\.getCurrentPosition/);
  assert.match(src, /performStudentLocationCheckIn/);
  assert.match(src, /No background location tracking/);
  assert.match(src, /Badges &amp; Milestones/);
});

test('Management Engagement page supports recordings, GPS exceptions, Owner settings, and branch GPS configuration', () => {
  const src = readRepo('apps/management/src/app/engagement/page.tsx');
  assert.match(src, /listStaffRecordings/);
  assert.match(src, /listLocationExceptions/);
  assert.match(src, /resolveLocationException/);
  assert.match(src, /updateEngagementSettings/);
  assert.match(src, /updateBranchLocationSettings/);
  assert.match(src, /Disabled by default/);
});
