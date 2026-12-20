import { describe, expect, it } from 'vitest';
import {
  CreatePublicRegistrationSchema,
  OwnerRefundRegistrationSchema,
  OwnerReviewRegistrationSchema,
  SandboxPaymentActionSchema,
} from '@yogaos/contracts';
import {
  signSandboxPayload,
  verifySandboxSignature,
} from '../src/modules/website/public-registration.service.js';

describe('Phase 6 Part 2 — Public Registration, Payment Verification & Security', () => {
  it('validates registration payloads and enforces idempotencyKey', () => {
    const valid = CreatePublicRegistrationSchema.safeParse({
      fullName: 'Meera Iyer',
      mobilePhone: '+91 9876543210',
      email: 'meera@example.com',
      idempotencyKey: 'pubreg_12345678',
    });
    expect(valid.success).toBe(true);

    const missingKey = CreatePublicRegistrationSchema.safeParse({
      fullName: 'Meera Iyer',
      mobilePhone: '+91 9876543210',
    });
    expect(missingKey.success).toBe(false);
  });

  it('validates sandbox payment signature using HMAC-SHA256 and rejects tampered payloads', () => {
    const secret = 'test-signing-secret-1234567890';
    const payload = JSON.stringify({
      eventId: 'evt_test_001',
      outcome: 'SUCCEEDED',
      amount: 1500,
      currency: 'INR',
    });
    const sig = signSandboxPayload(payload, secret);

    expect(verifySandboxSignature(payload, sig, secret)).toBe(true);
    expect(verifySandboxSignature(payload, 'deadbeef', secret)).toBe(false);
    expect(
      verifySandboxSignature(
        JSON.stringify({ eventId: 'evt_test_001', outcome: 'SUCCEEDED', amount: 1, currency: 'INR' }),
        sig,
        secret
      )
    ).toBe(false);
    expect(verifySandboxSignature(payload, sig, 'wrong-secret-0987654321')).toBe(false);
  });

  it('validates sandbox checkout outcomes', () => {
    expect(SandboxPaymentActionSchema.safeParse({ outcome: 'SUCCEEDED' }).success).toBe(true);
    expect(SandboxPaymentActionSchema.safeParse({ outcome: 'FAILED' }).success).toBe(true);
    expect(SandboxPaymentActionSchema.safeParse({ outcome: 'CANCELLED' }).success).toBe(true);
    expect(SandboxPaymentActionSchema.safeParse({ outcome: 'FREE_BYPASS' }).success).toBe(false);
  });

  it('validates Owner review and refund schemas', () => {
    expect(OwnerReviewRegistrationSchema.safeParse({ decision: 'APPROVE' }).success).toBe(true);
    expect(OwnerReviewRegistrationSchema.safeParse({ decision: 'REJECT', reviewNote: 'Batch full' }).success).toBe(true);
    expect(OwnerReviewRegistrationSchema.safeParse({ decision: 'DELETE' }).success).toBe(false);

    expect(OwnerRefundRegistrationSchema.safeParse({ reason: 'Student requested cancellation', amount: 500 }).success).toBe(true);
    expect(OwnerRefundRegistrationSchema.safeParse({ reason: 'No', amount: -100 }).success).toBe(false);
  });
});
