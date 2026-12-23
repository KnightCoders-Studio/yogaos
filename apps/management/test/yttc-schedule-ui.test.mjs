import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { filterYttcGroups, isYttcEntry, yttcCalendarItems } from '../src/lib/yttc-schedule.ts';

const read = (rel) => fs.readFileSync(new URL(`../src/${rel}`, import.meta.url), 'utf8');
const lesson = (over) => ({ id: 'l1', dayNumber: 1, startTime: '06:00', kind: 'PRACTICAL', title: 'Asana', minutes: 60, sequenceTitle: null, state: 'PLANNED', date: '2026-12-28', startsAt: '2026-12-28T00:30:00.000Z', endsAt: '2026-12-28T01:30:00.000Z', ...over });
const group = { courseId: 'c', courseName: 'YTTC', batchId: 'b', batchName: 'Jan', branchId: 'br', branchName: 'Main', deliveryMode: 'OFFLINE', teacherId: 't', teacherName: 'Asha', startDate: null, started: false, running: true, trainees: 2,
  classes: [lesson(), lesson({ id: 'l2', startsAt: null }), lesson({ id: 'l3', state: 'HELD', startsAt: '2026-12-01T00:30:00.000Z' })] };

test('Syllabus classes become calendar entries inside the visible period only', () => {
  const items = yttcCalendarItems([group], '2026-12-27T00:00:00.000Z', '2027-01-03T00:00:00.000Z');
  assert.deepEqual(items.map((i) => [i.title, i.status, i.batchName, i.instructorName]), [['Asana', 'SCHEDULED', 'Day 1 · Jan', 'Asha']]);
  assert.ok(isYttcEntry(items[0]));
  assert.equal(yttcCalendarItems([group], '2026-11-30T00:00:00.000Z', '2026-12-07T00:00:00.000Z')[0].status, 'COMPLETED');
});

test('Studio calendar filters apply to syllabus classes', () => {
  assert.equal(filterYttcGroups([group], { batchId: 'b', branchId: '', teacherId: 't' }).length, 1);
  assert.equal(filterYttcGroups([group], { teacherId: 'x' }).length, 0);
});

test('A YTTC batch shows the syllabus calendar instead of the weekly routine, and every view uses it', () => {
  const batch = read('app/classes/batches/[id]/page.tsx');
  assert.match(batch, /activeTab === 'calendar' && batch\.category === 'YTTC' && \(\s*<YttcBatchCalendar/);
  assert.match(batch, /activeTab === 'calendar' && batch\.category !== 'YTTC'/);
  assert.match(read('app/classes/schedule/page.tsx'), /yttcCalendarItems/);
  assert.match(read('app/instructor/page.tsx'), /<TeacherYttcClasses/);
  assert.match(read('components/yttc-syllabus-panel.tsx'), /datesOf\(day\)/);
});
