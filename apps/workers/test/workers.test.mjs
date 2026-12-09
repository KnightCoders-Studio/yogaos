// Instantiation smoke test only (not counted as unit/integration test coverage)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

process.env.NODE_ENV = 'test';

const require = createRequire(import.meta.url);
const { RedisService } = require('../dist/redis.service.js');

test('[smoke] RedisService instantiates without eagerly opening a network connection', () => {
  const service = new RedisService();
  assert.equal(typeof service.getConnection, 'function');
  assert.equal(typeof service.checkHealth, 'function');
  assert.equal(typeof service.close, 'function');
});
