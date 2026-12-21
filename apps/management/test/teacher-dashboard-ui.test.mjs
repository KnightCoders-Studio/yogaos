import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mgmtRoot = path.resolve(__dirname, '..');

const readSrc = (rel) => fs.readFileSync(path.join(mgmtRoot, rel), 'utf8');

test('instructor dashboard integrates Phase 5B hub API, Conductor V2 launch, and all required sections', () => {
  const src = readSrc('src/app/instructor/page.tsx');

  // Real API integration (no mock arrays)
  assert.match(src, /client\.getInstructorHub\(\)/);
  assert.match(src, /client\.launchConductorV2ForClassSession\(session\.id\)/);
  assert.match(src, /client\.updateSession\(session\.id,\s*\{\s*status:\s*nextStatus\s*\}\)/);
  assert.match(src, /\/conductor-v2\/\$\{conductorId\}/);

  // Required sections
  assert.match(src, /Today&apos;s Classes/);
  assert.match(src, /Next Class/);
  assert.match(src, /Upcoming Classes/);
  assert.match(src, /My Batches/);
  assert.match(src, /Recent Completed Classes/);

  // Summary cards
  assert.match(src, /Today&apos;s Sessions/);
  assert.match(src, /Upcoming Sessions/);
  assert.match(src, /Active Batches/);
  assert.match(src, /Completed Sessions/);

  // Proper UX states: loading, empty, error + Retry
  assert.match(src, /Loading today&apos;s schedule/);
  assert.match(src, /No classes scheduled for you today/);
  assert.match(src, /No batches assigned to you yet/);
  assert.match(src, /Retry/);

  // Teacher batch cards link to View Batch & View Calendar without batch edit/delete/archive buttons
  assert.match(src, /View Batch/);
  assert.match(src, /View Calendar/);
  assert.doesNotMatch(src, /Archive Batch/);
  assert.doesNotMatch(src, /Edit Batch/);
  assert.doesNotMatch(src, /Create Batch/);

  // My Batches is organized under Assigned Courses
  assert.match(src, /id="assigned-courses"/);
  assert.match(src, /Assigned Courses/);
  assert.ok(src.indexOf('id="assigned-courses"') < src.indexOf('id="my-batches"'));
  // Account view is opened from the drawer Profile Card (not duplicated as a 2nd-position module link)
  assert.match(src, /id="instructor-profile"/);
  assert.match(src, /activeTab === 'account'/);
  assert.match(src, /Back to Overview/);
  const navSrc = readSrc('src/components/nav-header.tsx');
  assert.match(navSrc, /resolveHref\('\/instructor#account'\)/);
  assert.match(navSrc, /delegatedInstructorQuery/);

  // Legacy booking-based attendance not referenced
  assert.doesNotMatch(src, /markAttendance\(/);
  assert.doesNotMatch(src, /bookingId/);
});

test('live classroom page replaces legacy booking-based attendance with V2 SessionAttendancePanel', () => {
  const src = readSrc('src/app/live/[sessionId]/page.tsx');

  // Uses V2 SessionAttendancePanel & getSession
  assert.match(src, /import \{ SessionAttendancePanel \} from/);
  assert.match(src, /<SessionAttendancePanel/);
  assert.match(src, /client\.getSession\(sessionId\)/);

  // Preserves LiveKit host integration & adds Conductor V2 launch + lifecycle
  assert.match(src, /<LiveClassroom/);
  assert.match(src, /client\.getStaffVideoAccess\(sessionId\)/);
  assert.match(src, /client\.launchConductorV2ForClassSession\(session\.id\)/);
  assert.match(src, /Start Class/);
  assert.match(src, /Complete Class/);

  // Strictly no legacy Booking-based roster/check-in calls
  assert.doesNotMatch(src, /client\.getSessionRoster/);
  assert.doesNotMatch(src, /client\.markAttendance/);
  assert.doesNotMatch(src, /client\.checkOutAttendance/);
  assert.doesNotMatch(src, /bookingId/);
});

test('calendar session detail drawer exposes teacher lifecycle, sequence launch, and OFFLINE-safe live link', () => {
  const src = readSrc('src/components/class-session-detail-drawer.tsx');

  assert.match(src, /getTeacherSessionActionFlags/);
  assert.match(src, /Start Class/);
  assert.match(src, /Complete Class/);
  assert.match(src, /Launch \/ Resume Sequence/);
  assert.match(src, /client\.launchConductorV2ForClassSession\(session\.id\)/);
  assert.match(src, /teacherFlags\.canJoinLive/);
  assert.match(src, /Open Class/);
  assert.match(src, /Attendance \/ Roster/);
});

test('session attendance page exposes coherent class delivery actions alongside V2 panel', () => {
  const src = readSrc('src/app/classes/sessions/[id]/attendance/page.tsx');

  assert.match(src, /getTeacherSessionActionFlags/);
  assert.match(src, /Start Class/);
  assert.match(src, /Complete Class/);
  assert.match(src, /Launch \/ Resume Sequence/);
  assert.match(src, /flags\?\.canJoinLive/);
  assert.match(src, /<SessionAttendancePanel/);
});

test('teacher session action helper strictly gates OFFLINE, CANCELLED, and sequence actions', () => {
  const src = readSrc('src/lib/teacher-session-actions.ts');

  assert.match(src, /isOnlineOrHybrid =\s*session\.deliveryMode === 'ONLINE' \|\| session\.deliveryMode === 'HYBRID'/);
  assert.match(src, /canJoinLive:\s*Boolean\(session\.actions\.canJoinLive\) && !isCancelled && isOnlineOrHybrid/);
  assert.match(src, /Boolean\(session\.attachedSequenceVersionId\)/);
  assert.match(src, /a\.status === 'IN_PROGRESS' && b\.status !== 'IN_PROGRESS'/);
  assert.match(src, /extractConductorSessionId/);
});
