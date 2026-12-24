import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

// A form sent before the page has fully loaded goes out as GET, which writes the password into the address.
test('sign-in pages never put a password in the address', () => {
  let seen = 0;
  for (const app of ['academy', 'management']) for (const page of ['login', 'register', 'reset-password', 'activate']) {
    const file = new URL(`../../${app}/src/app/${page}/page.tsx`, import.meta.url);
    if (!existsSync(file)) continue;
    for (const [tag] of readFileSync(file, 'utf8').matchAll(/<form\b[^>]*/g)) { seen++; assert.match(tag, /method="post"/, `${app}/${page}`); }
  }
  assert.ok(seen >= 8);
});
