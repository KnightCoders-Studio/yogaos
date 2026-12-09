// Export smoke test only (not counted as unit/integration test coverage)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

process.env.NODE_ENV = 'test';

const require = createRequire(import.meta.url);
const { getLogger, logger } = require('../dist/index.js');

test('[smoke] getLogger creates child logger with structured Pino logging methods', () => {
  const child = getLogger('P24LoggerTest');
  assert.equal(typeof child.info, 'function');
  assert.equal(typeof child.warn, 'function');
  assert.equal(typeof child.error, 'function');
  assert.equal(typeof logger.info, 'function');
});
