// Export smoke test only (not counted as unit/integration test coverage)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { getApiClient } = require('../dist/index.js');

test('[smoke] getApiClient exposes typed studio, sequence V2, and portal methods', () => {
  const client = getApiClient();
  assert.equal(typeof client.setAuthToken, 'function');
  assert.equal(typeof client.setTenantId, 'function');
  assert.equal(typeof client.getSequencesV2, 'function');
  assert.equal(typeof client.getStudentPortalDashboard, 'function');
  assert.equal(typeof client.uploadMediaFile, 'function');
});
