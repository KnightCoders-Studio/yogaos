import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..', '..');
const readRepo = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('ChatsWorkspace implements WhatsApp-style rooms, attachments, voice, polls, schedules, search, SSE & reminder bridge', () => {
  const ui = readRepo('packages/ui/src/chats-workspace.tsx');
  assert.match(ui, /EventSource/);
  assert.match(ui, /\/chats\/sync-batches/);
  assert.match(ui, /\/chats\/rooms\/direct/);
  assert.match(ui, /\/chats\/rooms\/group/);
  assert.match(ui, /\/attachments/);
  assert.match(ui, /MediaRecorder/);
  assert.match(ui, /\/polls/);
  assert.match(ui, /\/scheduled/);
  assert.match(ui, /\/stickers/);
  assert.match(ui, /\/reminder/);
  assert.match(ui, /Load older messages/);
  assert.match(ui, /Notification\.requestPermission/);
  assert.match(ui, /lastReadAt/);
  assert.match(ui, /'Read'\s*:\s*'Delivered'/);
});

test('Both Management and Academy NavHeaders integrate Chats and live unread counts', () => {
  const mgmtNav = readRepo('apps/management/src/components/nav-header.tsx');
  assert.match(mgmtNav, /\/chats\/unread-count/);
  assert.match(mgmtNav, /\['Chats',\s*'\/chats'/);

  const acadNav = readRepo('apps/academy/src/components/workspace-header.tsx');
  assert.match(acadNav, /\/chats\/unread-count/);

  const acadPolicy = readRepo('apps/academy/src/lib/workspace-policy.ts');
  assert.match(acadPolicy, /\['Chats',\s*'\/chats'\]/);
});
