import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..', '..');
const readRepo = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('Student Cards display initials, enrollment status, batches, attendance summary, and Owner dashboard link', () => {
  const src = readRepo('apps/management/src/app/students/page.tsx');

  assert.match(src, /getInitials\(s\.fullName\)/);
  assert.match(src, /Current Batches/);
  assert.match(src, /s\.enrollmentStatus/);
  assert.match(src, /s\.attendanceSummary/);
  assert.match(src, /View Profile/);
  assert.match(src, /Open Dashboard/);
  assert.match(src, /activeRole === 'OWNER'/);
  assert.match(src, /\/students\/\$\{s\.id\}\/dashboard/);
  assert.match(src, /Retry/);
  assert.match(src, /No students found matching your criteria/);
  // No per-card API calls
  assert.doesNotMatch(src, /getStudentBatchEnrollments/);
  assert.doesNotMatch(src, /getStudentSessionAttendanceHistory/);
});

test('Students List supports switchable Table/List, Card/Grid, and Horizontal Card views without altering pagination', () => {
  const src = readRepo('apps/management/src/app/students/page.tsx');

  assert.match(src, /type StudentViewMode = 'list' \| 'grid' \| 'horizontal'/);
  assert.match(src, /aria-label="Student list view mode"/);
  assert.match(src, /aria-pressed=\{active\}/);
  assert.match(src, /<table\b/);
  assert.match(src, /Table \/ List View/);
  assert.match(src, /Horizontal Card View/);
  assert.match(src, /Card \/ Grid View/);
  assert.match(src, /limit:\s*15/);
});

test('Student Profile and Teacher Cards expose Owner-only Open Dashboard actions', () => {
  const profileSrc = readRepo('apps/management/src/app/students/[id]/page.tsx');
  assert.match(profileSrc, /activeRole === 'OWNER'/);
  assert.match(profileSrc, /\/students\/\$\{student\.id\}\/dashboard/);
  assert.match(profileSrc, /Open Dashboard/);

  const teachersSrc = readRepo('apps/management/src/app/teachers/page.tsx');
  assert.match(teachersSrc, /activeRole === 'OWNER'/);
  assert.match(teachersSrc, /\/instructor\?instructorId=/);
  assert.match(teachersSrc, /Open Dashboard/);
});

test('Delegated Student Dashboard enforces Owner role, real data, and clear delegated banner', () => {
  const src = readRepo('apps/management/src/app/students/[id]/dashboard/page.tsx');
  assert.match(src, /client\.getDelegatedStudentDashboard\(studentId\)/);
  assert.match(src, /Owner Access Required/);
  assert.match(src, /mode="OWNER_DELEGATED"/);
  assert.match(src, /StudentV2DashboardView/);

  const shared = readRepo('packages/ui/src/student-v2-dashboard.tsx');
  assert.match(shared, /Owner Delegated View — Student Dashboard/);
  assert.match(shared, /No student\s+session token is forged/);
  assert.match(shared, /My Batches/);
  assert.match(shared, /Class Calendar/);
  assert.match(shared, /Attendance Summary &amp; History/);
});

test('Teacher Dashboard supports Owner-delegated mode while preserving teacher self-login', () => {
  const src = readRepo('apps/management/src/app/instructor/page.tsx');
  assert.match(src, /useSearchParams/);
  assert.match(src, /activeRole === 'OWNER'/);
  assert.match(src, /client\.getDelegatedInstructorHub\(targetInstructorId\)/);
  assert.match(src, /client\.getInstructorHub\(\)/);
  assert.match(src, /client\.updateTeacherProfile\(targetInstructorId/);
  assert.match(src, /client\.updateInstructorProfile\(/);
  assert.match(src, /Owner Delegated Mode — Operating Teacher Dashboard/);
});

test('Backend delegated endpoints enforce OWNER role, tenant scoping, and audit logging without secrets', () => {
  const studentsCtrl = readRepo('apps/api/src/modules/students/students.controller.ts');
  assert.match(studentsCtrl, /@Get\(':id\/dashboard'\)/);
  assert.match(studentsCtrl, /@RequireRoles\('OWNER'\)/);
  assert.match(studentsCtrl, /tenantId:\s*user\.activeTenantId/);
  assert.match(studentsCtrl, /DELEGATED_STUDENT_DASHBOARD_VIEWED/);
  assert.match(studentsCtrl, /actorUserId:\s*user\.id/);
  assert.match(studentsCtrl, /targetStudentId:\s*target\.id/);

  const sessionsCtrl = readRepo('apps/api/src/modules/classes/sessions.controller.ts');
  assert.match(sessionsCtrl, /@Get\('instructors\/:instructorId\/hub'\)/);
  assert.match(sessionsCtrl, /@RequireRoles\('OWNER'\)/);
  assert.match(sessionsCtrl, /DELEGATED_TEACHER_DASHBOARD_VIEWED/);
  assert.match(sessionsCtrl, /DELEGATED_TEACHER_PROFILE_UPDATED/);
  assert.match(sessionsCtrl, /actorUserId:\s*user\.id/);
  assert.match(sessionsCtrl, /targetUserId:\s*instructorId/);
  assert.doesNotMatch(sessionsCtrl, /password|livekit|bearer/i);
});
