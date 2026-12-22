import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '../src/app');
const has = (route) => fs.existsSync(path.join(root, route));

test('Academy: public enquiry site plus student login, no public sign-up', () => {
  // Public pages visitors use without an account.
  for (const route of ['page.tsx', 'site/[slug]/page.tsx', 'site/[slug]/classes/[batchId]/page.tsx', 'site/[slug]/apply/[kind]/[id]/page.tsx', 'book/[slug]/page.tsx', 'certificate/[number]/page.tsx'])
    assert.ok(has(route), `${route} should exist`);
  // Students the studio has enrolled can sign in and use their dashboard.
  for (const route of ['login', 'forgot-password', 'reset-password', 'verify-sign-in', 'activate', 'student', 'chats'])
    assert.ok(has(route), `${route} should exist`);
  // Nobody creates an account here: they send an enquiry and the studio gives them a login.
  assert.ok(!has('register'), 'register should not exist');
  // Staff screens live in the management app only.
  for (const route of ['dashboard', 'institute', 'settings', 'students', 'teachers', 'live', 'conductor', 'bookings', 'asana-library', 'sequences', 'media-library', 'accept-invite', 'instructor', 'teaching'])
    assert.ok(!has(route), `${route} should not exist`);
});

test('Old sign-up links redirect home; sign-in pages are not redirected', async () => {
  const config = (await import('../next.config.mjs')).default('phase-production-build');
  const sources = (await config.redirects()).map((r) => r.source);
  assert.ok(sources.includes('/register'));
  for (const route of ['/login', '/student', '/chats']) assert.ok(!sources.includes(route), route);
});
