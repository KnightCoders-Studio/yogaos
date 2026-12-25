import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeEffectivePrice,
  formatBatchCategory,
  formatCurrencyAmount,
} from '../src/lib/batch-display.ts';

const mgmtSrc = path.resolve(import.meta.dirname, '../src');

test('Dedicated Batch Management routes exist and modal form is removed', () => {
  assert.ok(fs.existsSync(path.join(mgmtSrc, 'app/classes/page.tsx')));
  assert.ok(fs.existsSync(path.join(mgmtSrc, 'app/classes/new/page.tsx')));
  assert.ok(fs.existsSync(path.join(mgmtSrc, 'app/classes/batches/[id]/page.tsx')));
  assert.ok(fs.existsSync(path.join(mgmtSrc, 'app/classes/batches/[id]/edit/page.tsx')));
  assert.ok(fs.existsSync(path.join(mgmtSrc, 'components/batch-form.tsx')));
  assert.ok(!fs.existsSync(path.join(mgmtSrc, 'components/batch-form-modal.tsx')));
});

test('Management /classes page is batch-first table with full filters and dedicated route links', () => {
  const classesPage = fs.readFileSync(path.join(mgmtSrc, 'app/classes/page.tsx'), 'utf8');
  assert.match(classesPage, /All Batches/);
  assert.match(classesPage, /href="\/classes\/new"/);
  assert.match(classesPage, /Filter by Branch/);
  assert.match(classesPage, /Filter by Category/);
  assert.match(classesPage, /Filter by Delivery Mode/);
  assert.match(classesPage, /Filter by Status/);
  assert.match(classesPage, /Confirm Archive/);
  assert.doesNotMatch(classesPage, /BatchFormModal/);
  assert.doesNotMatch(classesPage, /New Class Type|createClassType/);
});

test('Shared BatchForm covers all four sections, Save Draft / Save Changes, and unsaved changes confirmation', () => {
  const form = fs.readFileSync(path.join(mgmtSrc, 'components/batch-form.tsx'), 'utf8');
  assert.match(form, /Basic Details/);
  assert.match(form, /Delivery &amp; Dates/);
  assert.match(form, /Default Assignments/);
  assert.match(form, /Pricing Packages/);
  assert.match(form, /Custom Category Label/);
  assert.match(form, /Save Draft/);
  assert.match(form, /Save Changes/);
  assert.match(form, /Discard unsaved changes\?/);
});

test('Create and Edit batch pages use shared BatchForm and navigate cleanly to Batch Workspace', () => {
  const newPage = fs.readFileSync(path.join(mgmtSrc, 'app/classes/new/page.tsx'), 'utf8');
  const editPage = fs.readFileSync(path.join(mgmtSrc, 'app/classes/batches/[id]/edit/page.tsx'), 'utf8');
  assert.match(newPage, /BatchForm/);
  assert.match(newPage, /\/classes\/batches\/\$\{created\.id\}\?saved=created/);
  assert.match(editPage, /BatchForm/);
  assert.match(editPage, /Archived Batch is Read-Only/);
  assert.match(editPage, /\/classes\/batches\/\$\{updated\.id\}\?saved=updated/);
});

test('Batch workspace has Overview, Calendar, Students, Pricing, Settings tabs and integrates BatchStudentsTab', () => {
  const workspacePage = fs.readFileSync(path.join(mgmtSrc, 'app/classes/batches/[id]/page.tsx'), 'utf8');
  assert.match(workspacePage, /role="tablist"/);
  assert.match(workspacePage, /id: 'calendar', label: 'Calendar'/);
  assert.match(workspacePage, /id: 'students', label: 'Students'/);
  assert.doesNotMatch(workspacePage, /id: 'schedule', label: 'Weekly Schedule'/);
  assert.doesNotMatch(workspacePage, /id: 'sessions', label: 'Sessions'/);
  assert.match(workspacePage, /Manage Weekly Routine/);
  assert.match(workspacePage, /StudioCalendarGrid/);
  assert.match(workspacePage, /ClassSessionDetailDrawer/);
  assert.match(workspacePage, /BatchWeeklyPlanner/);
  assert.match(workspacePage, /BatchStudentsTab/);
  assert.match(workspacePage, /tabParam === 'schedule' \|\| tabParam === 'sessions'/);
  assert.match(workspacePage, /Batch Pricing Packages/);
  assert.match(workspacePage, /Settings \/ Status/);
  assert.match(workspacePage, /Publish Readiness/);
  assert.match(workspacePage, /MakeupSessionModal/);
  assert.doesNotMatch(workspacePage, /BatchFormModal/);

  assert.ok(fs.existsSync(path.join(mgmtSrc, 'components/batch-students-tab.tsx')));
  const studentsTab = fs.readFileSync(path.join(mgmtSrc, 'components/batch-students-tab.tsx'), 'utf8');
  assert.match(studentsTab, /Enroll Existing Student/);
  assert.match(studentsTab, /Pause/);
  assert.match(studentsTab, /Resume/);
  assert.match(studentsTab, /Complete/);
  assert.match(studentsTab, /Cancel/);
});

test('Session attendance panel, dedicated route, and Calendar Attendance/Roster trigger work without Booking', () => {
  assert.ok(fs.existsSync(path.join(mgmtSrc, 'components/session-attendance-panel.tsx')));
  assert.ok(fs.existsSync(path.join(mgmtSrc, 'app/classes/sessions/[id]/attendance/page.tsx')));
  const panel = fs.readFileSync(path.join(mgmtSrc, 'components/session-attendance-panel.tsx'), 'utf8');
  assert.match(panel, /Present/);
  assert.match(panel, /Absent/);
  assert.match(panel, /Late/);
  assert.match(panel, /Excused/);
  assert.match(panel, /Mark Unmarked Present/);

  const drawer = fs.readFileSync(path.join(mgmtSrc, 'components/class-session-detail-drawer.tsx'), 'utf8');
  assert.match(drawer, /Attendance \/ Roster/);
  assert.match(drawer, /SessionAttendancePanel/);
  assert.doesNotMatch(drawer, /\/bookings\/roster/);
});

test('Booking-first and Kiosk-first entry points are retired from primary management navigation', () => {
  const nav = fs.readFileSync(path.join(mgmtSrc, 'components/nav-header.tsx'), 'utf8');
  assert.doesNotMatch(nav, /'\/bookings'/);
  assert.doesNotMatch(nav, /'\/kiosk'/);

  const bookingsPage = fs.readFileSync(path.join(mgmtSrc, 'app/bookings/page.tsx'), 'utf8');
  const kioskPage = fs.readFileSync(path.join(mgmtSrc, 'app/kiosk/page.tsx'), 'utf8');
  assert.match(bookingsPage, /Booking-First Workflow Retired/);
  assert.match(kioskPage, /Front-Desk Kiosk Retired/);
});

test('Weekly Planner UI covers Monday-Sunday, ON/OFF states, inheritance, multiple slots, and confirmation', () => {
  assert.ok(fs.existsSync(path.join(mgmtSrc, 'components/batch-weekly-planner.tsx')));
  assert.ok(fs.existsSync(path.join(mgmtSrc, 'components/makeup-session-modal.tsx')));
  const planner = fs.readFileSync(path.join(mgmtSrc, 'components/batch-weekly-planner.tsx'), 'utf8');
  assert.match(planner, /MONDAY_TO_SUNDAY/);
  assert.match(planner, /Add Class/);
  assert.match(planner, /Inherit Batch Default/);
  assert.match(planner, /Confirm Remove/);
  assert.match(planner, /Publish Batch & Generate Sessions/);
});

test('Shared StudioCalendarGrid & ClassSessionDetailDrawer provide Week/Month views, explicit edit scopes, and Cancel Class flow', () => {
  assert.ok(fs.existsSync(path.join(mgmtSrc, 'components/studio-calendar-grid.tsx')));
  assert.ok(fs.existsSync(path.join(mgmtSrc, 'components/class-session-detail-drawer.tsx')));
  const grid = fs.readFileSync(path.join(mgmtSrc, 'components/studio-calendar-grid.tsx'), 'utf8');
  assert.match(grid, /viewMode === 'week'/);
  assert.match(grid, /viewMode === 'month'/);
  assert.match(grid, /Today/);
  assert.match(grid, /session\.isMakeup/);
  assert.match(grid, /session\.isManualOverride/);
  assert.match(grid, /attachedSequenceVersion/);
  assert.match(grid, /Cancelled:/);

  const drawer = fs.readFileSync(path.join(mgmtSrc, 'components/class-session-detail-drawer.tsx'), 'utf8');
  assert.match(drawer, /Only this class/);
  assert.match(drawer, /This and future classes/);
  assert.match(drawer, /Cancel Class/);
  assert.match(drawer, /Cancellation Reason \*/);
  assert.match(drawer, /Confirm Cancellation/);
  assert.match(drawer, /Schedule Makeup Class/);
  assert.match(drawer, /Completed classes are locked and cannot be edited or cancelled/);
});

test('Global calendar /classes/schedule reuses StudioCalendarGrid, ClassSessionDetailDrawer, and cross-batch filters', () => {
  const schedulePage = fs.readFileSync(path.join(mgmtSrc, 'app/classes/schedule/page.tsx'), 'utf8');
  assert.match(schedulePage, /Filter by Batch/);
  assert.match(schedulePage, /Filter by Branch/);
  assert.match(schedulePage, /Filter by Instructor/);
  assert.match(schedulePage, /Filter by Status/);
  assert.match(schedulePage, /StudioCalendarGrid/);
  assert.match(schedulePage, /ClassSessionDetailDrawer/);
  assert.match(schedulePage, /MakeupSessionModal/);
  assert.match(schedulePage, /Schedule Makeup Class/);
});

test('Batch display helpers compute effective prices and format categories accurately', () => {
  assert.equal(computeEffectivePrice(3000, 'PERCENT', 10), 2700);
  assert.equal(computeEffectivePrice(3000, 'FIXED', 500), 2500);
  assert.equal(computeEffectivePrice(3000, 'FIXED', 5000), 0);
  assert.equal(computeEffectivePrice(3000, 'NONE', 500), 3000);
  assert.equal(formatBatchCategory({ category: 'OTHER', customCategoryLabel: 'Prenatal' }), 'Other · Prenatal');
  assert.equal(formatBatchCategory({ category: 'YTTC', customCategoryLabel: null }), 'YTTC');
  assert.equal(formatCurrencyAmount(2700, 'INR'), 'INR 2,700');
});

test('A YTTC batch is created without dates or schedule and only offered to YTTC courses', () => {
  const form = fs.readFileSync(path.join(mgmtSrc, 'components/batch-form.tsx'), 'utf8');
  assert.match(form, /status: isYttc \? 'PUBLISHED' : 'DRAFT'/);
  assert.match(form, /startDate: hideDates \? undefined/);
  const yttc = fs.readFileSync(path.join(mgmtSrc, 'app/yttc/page.tsx'), 'utf8');
  assert.match(yttc, /batches=\{yttcBatches\}/);
  const picker = fs.readFileSync(path.join(mgmtSrc, 'components/batch-picker.tsx'), 'utf8');
  assert.match(picker, /disabled=\{taken\}/);
  for (const page of [yttc, fs.readFileSync(path.join(mgmtSrc, 'app/admissions/page.tsx'), 'utf8')]) assert.match(page, /batchIds/);
  assert.doesNotMatch(yttc, /name="opensAt"|name="closesAt"/);
});
