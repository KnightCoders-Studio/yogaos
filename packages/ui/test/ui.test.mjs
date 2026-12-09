// Export smoke tests only (not counted as unit/integration test coverage)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { cn, Button, Card, Badge } = require('../dist/index.js');

test('[smoke] cn merges conflicting Tailwind padding classes cleanly', () => {
  assert.equal(cn('px-2 py-1', 'px-4'), 'py-1 px-4');
});

test('[smoke] core UI primitives are exported cleanly', () => {
  assert.ok(Button);
  assert.equal(typeof Card, 'function');
  assert.equal(typeof Badge, 'function');
});
