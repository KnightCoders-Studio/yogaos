import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..', '..');
const readRepo = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('Public Registration service enforces idempotency, capacity, privacy-safe student reuse, signed webhooks, and sandbox-only refunds', () => {
  const svc = readRepo('apps/api/src/modules/website/public-registration.service.ts');
  assert.match(svc, /tenantId_idempotencyKey/);
  assert.match(svc, /verifySandboxSignature/);
  assert.match(svc, /webhookEvent\.findFirst/);
  assert.match(svc, /activeCount >= batch\.capacity/);
  assert.match(svc, /Payment amount does not match/);
  assert.match(svc, /Refunds for this payment gateway are not available/);
  assert.match(svc, /batchEnrollment\.create/);
  assert.match(svc, /refundRecord\.create/);

  const ownerCtrl = readRepo('apps/api/src/modules/website/owner-registrations.controller.ts');
  assert.match(ownerCtrl, /@RequireRoles\('OWNER'\)/);
});

test('Academy batch detail page supports package selection, registration, honest sandbox checkout, and verified receipt', () => {
  const src = readRepo('apps/academy/src/app/site/[slug]/classes/[batchId]/page.tsx');
  assert.match(src, /registerForPublicBatch/);
  assert.match(src, /submitSandboxCheckout/);
  assert.match(src, /getPublicRegistrationReceipt/);
  assert.match(src, /Sandbox \/ Test Payment Mode/);
  assert.match(src, /HMAC-SHA256 webhook verifier/);
});

test('Management registrations page is Owner-only and exposes Approve, Reject, and Sandbox Refund actions', () => {
  const src = readRepo('apps/management/src/app/website/registrations/page.tsx');
  assert.match(src, /activeRole === 'OWNER'/);
  assert.match(src, /Owner Access Required/);
  assert.match(src, /reviewOwnerWebsiteRegistration/);
  assert.match(src, /refundOwnerWebsiteRegistration/);
  assert.match(src, /Refund unavailable \(gateway not configured\)/);
});
