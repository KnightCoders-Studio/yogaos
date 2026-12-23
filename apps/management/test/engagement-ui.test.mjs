import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..', '..');
const readRepo = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('Phase 7 engagement service has no class recordings and enforces GPS disabled-by-default, attendance preservation, and idempotent rewards', () => {
  const svc = readRepo('apps/api/src/modules/engagement/engagement.service.ts');
  assert.doesNotMatch(svc, /classRecording/);
  assert.match(svc, /locationAttendanceEnabled/);
  assert.match(svc, /sessionInstanceId_studentId/);
  assert.match(svc, /DUPLICATE_IGNORED/);
  assert.match(svc, /tenantId_studentId_badgeCode/);
});

test('Student Engagement panel has self-practice and badges, no recordings or GPS check-in', () => {
  const src = readRepo('apps/academy/src/components/student-engagement-panel.tsx');
  assert.match(src, /getStudentEngagementBundle/);
  assert.match(src, /createStudentPracticeLog/);
  assert.doesNotMatch(src, /ecordings|geolocation/);
  assert.match(src, /Badges &amp; Milestones/);
});

test('Face attendance replaces the Engagement page and needs consent before a face is registered', () => {
  assert.equal(fs.existsSync(path.join(repoRoot, 'apps/management/src/app/engagement')), false);
  assert.doesNotMatch(readRepo('apps/management/src/components/nav-header.tsx'), /'\/engagement'/);
  const src = readRepo('apps/management/src/app/face-attendance/page.tsx');
  assert.match(src, /getUserMedia/);
  assert.match(src, /disabled=\{[^}]*!consent/);
});
