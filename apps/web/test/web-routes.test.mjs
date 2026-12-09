// Structural smoke test only (not counted as unit/integration test coverage)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const appRoot = path.resolve(import.meta.dirname, '..', 'src', 'app');

test('[smoke] core YogaOS App Router routes and layout files exist', () => {
  const expectedFiles = [
    'layout.tsx',
    'template.tsx',
    'login/page.tsx',
    'dashboard/page.tsx',
    'settings/page.tsx',
    'memberships/plans/page.tsx',
    'portal/page.tsx',
    'teachers/page.tsx',
    'bookings/page.tsx',
    'instructor/page.tsx',
  ];

  for (const rel of expectedFiles) {
    assert.equal(fs.existsSync(path.join(appRoot, rel)), true, `Missing route file ${rel}`);
  }
});
