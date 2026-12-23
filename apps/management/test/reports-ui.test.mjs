import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..', '..');
const readRepo = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('Every report has a card with its own CSV download, and all of them download together', () => {
  const ctrl = readRepo('apps/api/src/modules/reports/reports.controller.ts');
  assert.match(ctrl, /@RequireRoles\('OWNER', 'MANAGER', 'ACCOUNTANT'\)/);
  const keys = [...readRepo('packages/contracts/src/reports.ts').match(/REPORT_KEYS = \[(.*?)\]/)[1].matchAll(/'([\w-]+)'/g)].map((m) => m[1]);
  const page = readRepo('apps/management/src/app/reports/page.tsx');
  assert.equal(keys.length, 12);
  for (const key of keys) assert.match(page, new RegExp(`^  '?${key}'?: \\{ title:`, 'm'), key);
  assert.match(page, /download\(card\.key, card\.period\)/);
  assert.match(page, /download\('all', true\)/);
  assert.match(page, /Download all CSV/);
  assert.match(page, /aria-label=\{`Download \$\{title\} as CSV`\}/);
});

test('Release runbook documents env vars, backup/restore, migrations, and external dependencies', () => {
  const doc = readRepo('docs/RELEASE_RUNBOOK.md');
  assert.match(doc, /pg_dump/);
  assert.match(doc, /prisma migrate deploy/);
  assert.match(doc, /PUBLIC_PAYMENT_SANDBOX_ENABLED/);
  assert.match(doc, /FACE_MODEL_DIR/);
  assert.match(doc, /never touch port 5432/);
});
