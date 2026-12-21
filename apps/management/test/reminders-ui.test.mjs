import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..', '..');
const readRepo = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('Reminders page implements Stages 1-3: CRUD, Sync Studio Triggers, Channel Status & Dispatch', () => {
  const page = readRepo('apps/management/src/app/reminders/page.tsx');
  assert.match(page, /\/reminders\?filter=/);
  assert.match(page, /\/reminders\/sync/);
  assert.match(page, /\/reminders\/channels/);
  assert.match(page, /\/dispatch/);
  assert.match(page, /Sync Studio Triggers/);
  assert.match(page, /ACKNOWLEDGE/);
  assert.match(page, /SNOOZE/);
  assert.match(page, /COMPLETE/);
  assert.match(page, /Setup Required/);
});

test('NavHeader and Leo AI tools integrate Reminders safely', () => {
  const nav = readRepo('apps/management/src/components/nav-header.tsx');
  assert.match(nav, /\['Reminders',\s*'\/reminders'/);
  assert.match(nav, /\/reminders\/due-summary/);

  const tools = readRepo('apps/api/src/modules/assistant/tools.ts');
  assert.match(tools, /name:\s*'list_reminders'/);
});
