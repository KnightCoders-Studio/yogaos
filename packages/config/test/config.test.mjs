// Schema smoke tests only (not counted as unit/integration test coverage)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { envSchema } = require('../dist/index.js');

test('[smoke] envSchema provides safe defaults for development/local runs', () => {
  const parsed = envSchema.parse({});
  assert.equal(parsed.PORT, 4000);
  assert.equal(parsed.REDIS_PORT, 16380);
  assert.equal(parsed.NODE_ENV, 'development');
});

test('[smoke] envSchema validates custom port coercion', () => {
  const parsed = envSchema.parse({ PORT: '4500', REDIS_PORT: '6380', NODE_ENV: 'test' });
  assert.equal(parsed.PORT, 4500);
  assert.equal(parsed.REDIS_PORT, 6380);
  assert.equal(parsed.NODE_ENV, 'test');
});
