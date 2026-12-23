// Export smoke tests only (not counted as unit/integration test coverage)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { cn, Button, Card, CardContent, CardHeader, Badge } = require('../dist/index.js');

test('[smoke] cn merges conflicting Tailwind padding classes cleanly', () => {
  assert.equal(cn('px-2 py-1', 'px-4'), 'py-1 px-4');
});

test('Card sections keep the padding a page sets, on every screen size', () => {
  const cls = (C, className) => C({ className }).props.className.split(' ').filter((c) => /^(sm:)?p[xytb]?-/.test(c)).sort().join(' ');
  assert.equal(cls(CardContent, undefined), 'p-5 pt-0 sm:pb-6 sm:px-6');
  assert.equal(cls(CardContent, 'p-4'), 'p-4');
  assert.equal(cls(CardContent, 'pt-4'), 'p-5 pt-4 sm:pb-6 sm:px-6');
  assert.equal(cls(CardContent, 'py-12'), 'p-5 py-12 sm:px-6');
  assert.equal(cls(CardHeader, undefined), 'p-5 sm:pb-6 sm:pt-6 sm:px-6');
  assert.equal(cls(CardHeader, 'pb-2'), 'p-5 pb-2 sm:pt-6 sm:px-6');
});

test('[smoke] core UI primitives are exported cleanly', () => {
  assert.ok(Button);
  assert.equal(typeof Card, 'function');
  assert.equal(typeof Badge, 'function');
});
