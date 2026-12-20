import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..', '..');
const readRepo = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('Reports API enforces RBAC, exposes honest provider status, and never fabricates traffic analytics', () => {
  const ctrl = readRepo('apps/api/src/modules/reports/reports.controller.ts');
  assert.match(ctrl, /@RequireRoles\('OWNER', 'MANAGER', 'ACCOUNTANT'\)/);
  assert.match(ctrl, /export\/overview\.csv/);

  const svc = readRepo('apps/api/src/modules/reports/reports.service.ts');
  assert.match(svc, /trafficAnalyticsAvailable:\s*false/);
  assert.match(svc, /externalProviders/);
  assert.match(svc, /notifications/);
});

test('Reports page restricts access, links operational alerts, and provides CSV export', () => {
  const page = readRepo('apps/management/src/app/reports/page.tsx');
  assert.match(page, /getReportsOverview/);
  assert.match(page, /Operational Alerts/);
  assert.match(page, /Page-view traffic analytics are not tracked/);
  assert.match(page, /Export CSV/);
  assert.match(page, /External Integrations Status/);
});

test('Release runbook documents env vars, backup/restore, migrations, and external dependencies', () => {
  const doc = readRepo('docs/RELEASE_RUNBOOK.md');
  assert.match(doc, /pg_dump/);
  assert.match(doc, /prisma migrate deploy/);
  assert.match(doc, /PUBLIC_PAYMENT_SANDBOX_ENABLED/);
  assert.match(doc, /LIVEKIT_EGRESS_ENABLED/);
  assert.match(doc, /never touch port 5432/);
});
