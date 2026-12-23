import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

test('Dashboard charts share one period filter, have a table view, and never rely on colour alone', () => {
  const page = read('app/dashboard/page.tsx'), view = read('components/dashboard-analytics.tsx'), charts = read('components/dashboard-charts.tsx');
  assert.match(page, /<DashboardAnalyticsView range=\{range\} branchId=\{selectedBranchId\}/);
  for (const title of ['Money in and out', 'Money by source', 'Attendance', 'New students', 'Busiest classes', 'Enquiries']) assert.ok(view.includes(title), title);
  assert.ok((view.match(/<Donut /g) ?? []).length >= 3);
  assert.doesNotMatch(page, /Quick links/);
  assert.match(charts, /Show as table/);
  assert.match(charts, /aria-label=\{`\$\{names\[i\]\}/);
  assert.match(view, /totals\.moneyIn !== null &&/);
});

test('Axis steps are clean, whole numbers that cover the values', async () => {
  const src = read('components/dashboard-charts.tsx').match(/export function axisTicks[\s\S]*?\n\}/)[0].replace('export ', '').replace('(min: number, max: number): number[]', '(min, max)').replace('ticks: number[]', 'ticks');
  const axisTicks = new Function(`${src}; return axisTicks;`)();
  for (const [min, max] of [[0, 0], [0, 1], [0, 3], [0, 7], [0, 38000], [-500, 1200], [0, 12.5], [0, 199999]]) {
    const t = axisTicks(min, max);
    assert.ok(t.length >= 2 && t.length <= 7 && t[0] <= min && t.at(-1) >= max && t.includes(0) && t.every(Number.isInteger), `${min}..${max}: ${t}`);
  }
});
