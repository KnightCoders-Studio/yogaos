import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..', '..');
const readRepo = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('Finance API enforces OWNER/ACCOUNTANT RBAC, canonical model reuse, idempotency, and CSV safety', () => {
  const ctrl = readRepo('apps/api/src/modules/finance/finance.controller.ts');
  assert.match(ctrl, /@RequireRoles\('OWNER', 'ACCOUNTANT'\)/);
  assert.match(ctrl, /exports\/transactions\.csv/);
  assert.match(ctrl, /exports\/dues\.csv/);

  const svc = readRepo('apps/api/src/modules/finance/finance.service.ts');
  assert.match(svc, /paymentTransaction\.findMany/);
  assert.match(svc, /refundRecord\.findMany/);
  assert.match(svc, /taxInvoice\.findMany/);
  assert.match(svc, /teacherPayout\.findMany/);
  assert.match(svc, /instituteExpense\.findMany/);
  assert.match(svc, /tenantId_idempotencyKey/);
});

test('Unified Finance page restricts access, separates revenue/payouts/expenses, and supports CSV export', () => {
  const page = readRepo('apps/management/src/app/finance/page.tsx');
  assert.match(page, /activeRole === 'OWNER' \|\| activeRole === 'ACCOUNTANT'/);
  for (const label of ['Money in', 'Money out', 'Money left', 'Fees due from students']) assert.ok(page.includes(label), label);
  assert.match(page, /not proof of bank transfer/);
  assert.match(page, /Transactions CSV/);
  assert.match(page, /Dues CSV/);
});

test('Money has one home: payroll only pays teachers, and salaries are not kept a second time', () => {
  const payroll = readRepo('apps/management/src/app/payroll/page.tsx');
  assert.doesNotMatch(payroll, /collectStudentFee|createStudentFeeChallan/);
  assert.match(payroll, /cancelTeacherPayout/);
  assert.match(payroll, /rate > 0 && !slip/);
  assert.doesNotMatch(readRepo('packages/contracts/src/institute.ts'), /staffSalaries/);
  assert.doesNotMatch(readRepo('apps/management/src/app/institute/page.tsx'), /staffSalaries/);
});
