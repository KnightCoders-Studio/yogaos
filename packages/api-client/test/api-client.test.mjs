// Export smoke test only (not counted as unit/integration test coverage)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { getApiClient } = require('../dist/index.js');

test('[smoke] getApiClient exposes typed studio, plan, and portal methods', () => {
  const client = getApiClient();
  assert.equal(typeof client.setAuthToken, 'function');
  assert.equal(typeof client.setTenantId, 'function');
  assert.equal(typeof client.getMembershipPlans, 'function');
  assert.equal(typeof client.buyPlanAsStudent, 'function');
  assert.equal(typeof client.uploadMediaFile, 'function');
});
