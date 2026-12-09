// Instantiation smoke test only (not counted as unit/integration test coverage)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

process.env.NODE_ENV = 'test';

const require = createRequire(import.meta.url);
const { RedisService } = require('../dist/redis.service.js');
const { buildWorkerBranchContext, workerContext } = require('../dist/worker-context.js');

test('[smoke] RedisService instantiates without eagerly opening a network connection', () => {
  const service = new RedisService();
  assert.equal(typeof service.getConnection, 'function');
  assert.equal(typeof service.checkHealth, 'function');
  assert.equal(typeof service.close, 'function');
});

test('workerContext isolates concurrent tenant and branch contexts without bleeding', async () => {
  assert.equal(workerContext.get(), undefined);

  const ctxA = buildWorkerBranchContext('tenant-a', 'branch-a1');
  const ctxB = buildWorkerBranchContext('tenant-b', null);

  const [resA, resB] = await Promise.all([
    workerContext.run(ctxA, async () => {
      await new Promise((r) => setTimeout(r, 15));
      return workerContext.get();
    }),
    workerContext.run(ctxB, async () => {
      await new Promise((r) => setTimeout(r, 5));
      return workerContext.get();
    }),
  ]);

  assert.equal(resA.tenantId, 'tenant-a');
  assert.equal(resA.branchScope.allBranches, false);
  assert.deepEqual(resA.branchScope.allowedBranchIds, ['branch-a1']);
  assert.equal(resA.actorType, 'SYSTEM_WORKER');

  assert.equal(resB.tenantId, 'tenant-b');
  assert.equal(resB.branchScope.allBranches, true);
  assert.deepEqual(resB.branchScope.allowedBranchIds, []);
  assert.equal(workerContext.get(), undefined);
});
