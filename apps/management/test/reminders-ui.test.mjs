import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..', '..');
const readRepo = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('Reminders page: one list with done, later, change and delete, and no technical words', () => {
  const page = readRepo('apps/management/src/app/reminders/page.tsx');
  assert.match(page, /\/reminders\?filter=/);
  assert.match(page, /\/reminders\/sync/);
  assert.match(page, /\/reminders\/channels/);
  assert.match(page, /\/dispatch/);
  assert.match(page, /CANCEL/);
  assert.match(page, /'PATCH'/);
  assert.match(page, /'DELETE'/);
  assert.match(page, /SNOOZE/);
  assert.match(page, /COMPLETE/);
  // Ways to send that are not set up are left out instead of shown as broken.
  assert.match(page, /filter\(\(c\) => c\.configured/);
  assert.doesNotMatch(page, /Stage \d|Sync Studio|Setup Required|window\.prompt|window\.confirm/);
});

test('NavHeader and Leo AI tools integrate Reminders safely', () => {
  const nav = readRepo('apps/management/src/components/nav-header.tsx');
  assert.match(nav, /\['Reminders',\s*'\/reminders'/);
  assert.match(nav, /\/reminders\/due-summary/);

  const tools = readRepo('apps/api/src/modules/assistant/tools.ts');
  assert.match(tools, /name:\s*'list_reminders'/);
});

test('Both apps show the notification bell and can receive alerts while closed', () => {
  assert.equal(readRepo('apps/academy/public/sw.js'), readRepo('apps/management/public/sw.js'));
  assert.match(readRepo('apps/academy/src/components/workspace-header.tsx'), /<NotificationBell /);
  assert.match(readRepo('apps/management/src/components/nav-header.tsx'), /<NotificationBell /);
  // The next person on the device must not get the alerts of the last one.
  assert.match(readRepo('apps/academy/src/components/workspace-header.tsx'), /await stopAlertsOnThisDevice\(\)/);
  assert.match(readRepo('apps/management/src/context/auth-context.tsx'), /await stopAlertsOnThisDevice\(\)/);
});
