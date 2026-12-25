import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..', '..');
const readRepo = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('Shared StudentV2DashboardView supports SELF and OWNER_DELEGATED modes with all required sections', () => {
  const src = readRepo('packages/ui/src/student-v2-dashboard.tsx');

  // Modes
  assert.match(src, /type StudentV2DashboardMode = 'SELF' \| 'OWNER_DELEGATED'/);
  assert.match(src, /mode === 'OWNER_DELEGATED'/);
  assert.match(src, /No student\s+session token is forged/);

  // Required sections
  assert.match(src, /Active Batches/);
  assert.match(src, /Upcoming Classes/);
  assert.match(src, /Classes Attended/);
  assert.match(src, /Total Marked/);
  assert.match(src, /My Batches/);
  assert.match(src, /Class Calendar/);
  assert.match(src, /Attendance Summary &amp; History/);
  assert.match(src, /Practice &amp; Learning Resources/);

  // Student module bar navigation (Overview, My Batches, Calendar, Attendance, Practice, Payments, Admissions, Account)
  assert.match(src, /navItems/);
  assert.match(src, /id:\s*'v2-dashboard',\s*label:\s*'Overview'/);
  assert.match(src, /id:\s*'v2-batches',\s*label:\s*'My Batches'/);
  assert.match(src, /id:\s*'v2-calendar',\s*label:\s*'Calendar'/);
  assert.match(src, /id:\s*'v2-attendance',\s*label:\s*'Attendance'/);
  assert.match(src, /id:\s*'v2-resources'.*'Practice Resources'/);
  assert.match(src, /id:\s*'v2-payments',\s*label:\s*'Payments'/);
  assert.match(src, /id:\s*'v2-admissions',\s*label:\s*'Admissions'/);
  assert.match(src, /id:\s*'v2-account',\s*label:\s*'Account'/);
  assert.match(src, /activeSection === 'v2-account'/);
  assert.match(src, /aria-selected=\{isActive\}/);

  // Join Class strictly gated in SELF mode; Owner gets host link & never student token
  assert.match(src, /mode === 'SELF'/);
  assert.match(src, /dashboard\.nextClass\.canJoinLive && onJoinLiveClass/);
  assert.match(src, /s\.canJoinLive && onJoinLiveClass/);
  assert.match(src, /Open Host Live Classroom/);
  assert.doesNotMatch(src, /getEnrolledStudentVideoAccess/);
  assert.doesNotMatch(src, /launchConductorV2/);

  // Loading, empty, error & retry states
  assert.match(src, /Retry/);
  assert.match(src, /Not enrolled in any batches yet/);
  assert.match(src, /No attendance records have been marked yet/);
  assert.match(src, /No student-facing practice resources are published yet/);
});

test('Owner-delegated student dashboard reuses shared StudentV2DashboardView and blocks non-Owners', () => {
  const src = readRepo('apps/management/src/app/students/[id]/dashboard/page.tsx');
  assert.match(src, /StudentV2DashboardView/);
  assert.match(src, /mode="OWNER_DELEGATED"/);
  assert.match(src, /client\.getDelegatedStudentDashboard\(studentId\)/);
  assert.match(src, /Owner Access Required/);
  assert.match(src, /ownerLiveClassroomHref/);
  assert.match(src, /ownerAttendanceHref/);
  assert.match(src, /ownerBatchHref/);
  assert.doesNotMatch(src, /getEnrolledStudentVideoAccess/);
});

test('Academy student portal reuses shared StudentV2DashboardView with SELF mode and participant-only LiveKit', () => {
  const src = readRepo('apps/academy/src/components/journey-dashboard.tsx');
  assert.match(src, /const hasV2StudentView = mode === 'student' && Boolean\(studentToken\)/);
  assert.match(src, /\{!hasV2StudentView && !studioTrainee && <JourneyNextStep/);
  assert.match(src, /\{!hasV2StudentView && mode==='student'&&\(user\|\|student\)&&<StudentDashboardOverview/);
  assert.match(src, /\{hasV2StudentView&&studentToken&&<section aria-label="Batch V2 student dashboard"/);
  assert.match(src, /StudentV2DashboardView/);
  assert.match(src, /mode="SELF"/);
  assert.match(src, /getStudentV2Dashboard\(tok\)/);
  assert.match(src, /getEnrolledStudentVideoAccess\(sessionId,studentToken\)/);
  assert.match(src, /onUpdateProfile=/);
  assert.match(src, /updateStudentSelfProfile/);
  assert.match(src, /host=\{false\}/);
  assert.doesNotMatch(src, /host=\{true\}/);
});

test('api-client passes explicit Bearer studentToken without clobbering staff/Academy auth state', () => {
  const src = readRepo('packages/api-client/src/index.ts');
  assert.match(src, /async getStudentV2Dashboard\(studentToken\?: string\)/);
  assert.match(src, /Authorization: `Bearer \$\{studentToken\}`/);
  assert.match(src, /async getEnrolledStudentVideoAccess\(sessionId: string, studentToken\?: string\)/);
});

test('Student class dialogs use the browser modal top layer and shared read-only participant renderer', () => {
  const academy = readRepo('apps/academy/src/components/journey-dashboard.tsx');
  const management = readRepo('apps/management/src/components/conductor-v2-display.tsx');
  const shared = readRepo('packages/ui/src/shared-conductor-display.tsx');
  assert.match(academy, /showModal\(\)/);
  assert.match(academy, /createPortal\(/);
  assert.match(academy, /onCancel=/);
  assert.match(academy, /<SharedConductorDisplay[^>]*participant/);
  assert.match(management, /<SharedConductorDisplay/);
  assert.match(shared, /evaluateTimelineAt/);
  assert.match(shared, /disabled=\{participant\}/);
  assert.match(shared, /requestFullscreen/);
  assert.match(shared, /Exit Fullscreen/);
  assert.match(shared, /isFallbackFullscreen/);
  assert.match(academy, /<LiveClassroom[^>]*onConnected=\{recordJoin\}/);
  assert.match(academy, /async function recordJoin\(\)\{[^\n]*confirmStudentClassJoin\(joinedClassId,studentToken\)/);
});

test('The video class plays the sequence inside the room and turns camera and mic on', () => {
  const room = readRepo('packages/ui/src/live-classroom.tsx');
  const teacher = readRepo('apps/management/src/app/live/[sessionId]/page.tsx');
  const academy = readRepo('apps/academy/src/components/journey-dashboard.tsx');
  const player = readRepo('apps/academy/src/components/class-player.tsx');
  assert.match(room, /enableCameraAndMicrophone\(\)/);
  assert.match(teacher, /player=\{playerId \? <ConductorV2Display sessionId=\{playerId\} embedded/);
  assert.match(academy, /<LiveClassroom[^>]*player=\{classPlayer\}/);
  // The teacher looks after the room, students get the player in full screen, and only the server can speak for the teacher.
  assert.match(teacher, /moderation=\{\{/);
  assert.match(room, /'Ask to unmute'/);
  assert.match(room, /if \(sender \|\| topic !== MESSAGES\) return/);
  assert.match(room, /!full && !host && <button type="button" onClick=\{screenView\.open\}/);
  assert.doesNotMatch(academy, /moderation=/);
  // Students follow the teacher's player; they never control it.
  assert.match(player, /<SharedConductorDisplay[^>]*participant embedded/);
  assert.doesNotMatch(player, /control=/);
});
