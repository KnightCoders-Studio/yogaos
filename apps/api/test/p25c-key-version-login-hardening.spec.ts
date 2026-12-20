import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import {
  BadRequestException,
  HttpException,
  HttpStatus,
  UnauthorizedException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { prisma, UserRole, MemberStatus } from '@yogaos/database';
import {
  assertProductionSecretsSafe,
  DEV_DEFAULT_AES_KEY,
  DEV_DEFAULT_JWT_SECRET,
} from '../src/common/security/production-secret-guard.js';
import { CryptoService } from '../src/common/services/crypto.service.js';
import { AuditService } from '../src/common/services/audit.service.js';
import { StudentsService } from '../src/modules/students/students.service.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { LoginHardeningService } from '../src/modules/auth/login-hardening.service.js';
import { reencryptHealthDisclaimers } from '../src/scripts/reencrypt-health-disclaimers.js';

describe('P25c Security Hardening: Startup Secret Guard, Encryption Key Versioning & Login Hardening', () => {
  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];

  const validJwtSecret = crypto.randomBytes(32).toString('hex');
  const validKeyV2B64 = crypto.randomBytes(32).toString('base64');
  const validKeyV3Hkdf = `hkdf:${crypto.randomBytes(32).toString('base64')}`;

  function validProdEnv(overrides: Record<string, string | undefined> = {}) {
    return {
      NODE_ENV: 'production',
      JWT_SECRET: validJwtSecret,
      POSTGRES_PASSWORD: 'prod_pg_strong_password_99',
      DATABASE_URL: 'postgresql://yogaos:prod_pg_strong_password_99@db.internal:5432/yogaos_prod',
      REDIS_PASSWORD: 'prod_redis_strong_password_88',
      CURRENT_ENCRYPTION_KEY_VERSION: '2',
      ENCRYPTION_KEYS_JSON: JSON.stringify({ '2': validKeyV2B64 }),
      CORS_ALLOWED_ORIGINS: 'https://academy.example.com,https://manage.example.com',
      ...overrides,
    };
  }

  afterAll(async () => {
    await prisma.organization.deleteMany({ where: { id: { in: createdOrgIds } } });
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  });

  it('1. Production startup guard rejects all .env.example defaults & weak v2 keys and allows valid production config', () => {
    // Non-production dev defaults allowed
    expect(() =>
      assertProductionSecretsSafe({
        NODE_ENV: 'development',
        JWT_SECRET: DEV_DEFAULT_JWT_SECRET,
        ENCRYPTION_KEY: DEV_DEFAULT_AES_KEY,
        POSTGRES_PASSWORD: 'yogaos_secret',
        REDIS_PASSWORD: '',
      })
    ).not.toThrow();

    // Valid production config passes
    expect(() => assertProductionSecretsSafe(validProdEnv())).not.toThrow();

    // Valid HKDF v3 passes
    expect(() =>
      assertProductionSecretsSafe(
        validProdEnv({
          CURRENT_ENCRYPTION_KEY_VERSION: '3',
          ENCRYPTION_KEYS_JSON: JSON.stringify({ '2': validKeyV2B64, '3': validKeyV3Hkdf }),
        })
      )
    ).not.toThrow();

    // CORS must be explicit https app origins, never localhost
    expect(() => assertProductionSecretsSafe(validProdEnv({ CORS_ALLOWED_ORIGINS: undefined }))).toThrow(/CORS_ALLOWED_ORIGINS/);
    expect(() => assertProductionSecretsSafe(validProdEnv({ CORS_ALLOWED_ORIGINS: 'http://localhost:3000' }))).toThrow(/CORS origin/);
    expect(() => assertProductionSecretsSafe(validProdEnv({ CORS_ALLOWED_ORIGINS: 'http://academy.example.com' }))).toThrow(/CORS origin/);
    expect(() => assertProductionSecretsSafe(validProdEnv({ ALLOW_LOCAL_AUTH_DEBUG: 'true' }))).toThrow(/ALLOW_LOCAL_AUTH_DEBUG/);

    // Rejects default JWT_SECRET
    expect(() =>
      assertProductionSecretsSafe(validProdEnv({ JWT_SECRET: DEV_DEFAULT_JWT_SECRET }))
    ).toThrow(/JWT_SECRET/);

    // Rejects default POSTGRES_PASSWORD / DATABASE_URL password
    expect(() =>
      assertProductionSecretsSafe(validProdEnv({ POSTGRES_PASSWORD: 'yogaos_secret' }))
    ).toThrow(/POSTGRES_PASSWORD/);
    expect(() =>
      assertProductionSecretsSafe(
        validProdEnv({
          POSTGRES_PASSWORD: 'other',
          DATABASE_URL: 'postgresql://yogaos:yogaos_secret@db:5432/yogaos_prod',
        })
      )
    ).toThrow(/DATABASE_URL/);

    // Rejects empty / default REDIS_PASSWORD
    expect(() =>
      assertProductionSecretsSafe(validProdEnv({ REDIS_PASSWORD: '' }))
    ).toThrow(/REDIS_PASSWORD/);
    expect(() =>
      assertProductionSecretsSafe(validProdEnv({ REDIS_PASSWORD: 'yogaos_secret' }))
    ).toThrow(/REDIS_PASSWORD/);

    // Rejects CURRENT_ENCRYPTION_KEY_VERSION < 2 in production
    expect(() =>
      assertProductionSecretsSafe(validProdEnv({ CURRENT_ENCRYPTION_KEY_VERSION: '1' }))
    ).toThrow(/CURRENT_ENCRYPTION_KEY_VERSION/);

    // Rejects arbitrary 32-char UTF-8 ASCII strings and .env.example AES defaults for v2
    expect(() =>
      assertProductionSecretsSafe(
        validProdEnv({
          ENCRYPTION_KEYS_JSON: JSON.stringify({
            '2': 'arbitrary_32_char_utf8_string_xx',
          }),
        })
      )
    ).toThrow(/32-byte random Base64/);
    expect(() =>
      assertProductionSecretsSafe(
        validProdEnv({
          ENCRYPTION_KEY: DEV_DEFAULT_AES_KEY,
        })
      )
    ).toThrow(/ENCRYPTION_KEY/);
  });

  it('2. CryptoService maintains v1 legacy decryption alongside v2/v3 keys and re-encrypts DB rows to v2', async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const org = await prisma.organization.create({
      data: { name: `Vault Yoga ${suffix}`, slug: `vault-${suffix}` },
    });
    createdOrgIds.push(org.id);

    const branch = await prisma.branch.create({
      data: {
        tenantId: org.id,
        name: 'Vault Main',
        slug: `vm-${suffix}`,
        streetAddress: '10 Zen Way',
        city: 'Pune',
        state: 'Maharashtra',
        stateCode: '27',
        postalCode: '411001',
        phone: '+912011119999',
        email: `vault-${suffix}@yogaos-test.in`,
      },
    });
    const owner = await prisma.user.create({
      data: { email: `vault-own-${suffix}@yogaos-test.in`, fullName: 'Vault Owner' },
    });
    createdUserIds.push(owner.id);

    const audit = new AuditService();
    const cryptoV1 = new CryptoService({
      NODE_ENV: 'test',
      ENCRYPTION_KEY: DEV_DEFAULT_AES_KEY,
      CURRENT_ENCRYPTION_KEY_VERSION: '1',
    });
    const studentsV1 = new StudentsService(cryptoV1, audit);

    // 1. Create student with legacy v1 encryption
    const student = await studentsV1.createStudent(
      org.id,
      {
        homeBranchId: branch.id,
        fullName: 'Legacy Health Student',
        mobilePhone: `+919890${Math.floor(100000 + Math.random() * 899999)}`,
        emergencyContactName: 'Guardian',
        emergencyContactPhone: '+919890000001',
        emergencyContactRelation: 'Parent',
        healthDisclaimer: {
          injurySummary: 'L4/L5 disc bulge',
          healthNotes: 'Avoid deep forward folds; keep spine neutral.',
          hasPregnancyAlert: false,
          consentSigned: true,
        },
      },
      owner.id
    );

    const beforeDb = await prisma.studentHealthDisclaimer.findUniqueOrThrow({
      where: { studentId: student.id },
    });
    expect(beforeDb.keyVersion).toBe(1);

    // 2. Pre-cutover dual keyring (dev/migration mode) reads v1 row accurately while writing v2/v3
    const cryptoDual = new CryptoService({
      NODE_ENV: 'development',
      JWT_SECRET: validJwtSecret,
      POSTGRES_PASSWORD: 'prod_pg_strong_password_99',
      REDIS_PASSWORD: 'prod_redis_strong_password_88',
      CURRENT_ENCRYPTION_KEY_VERSION: '2',
      ENCRYPTION_KEYS_JSON: JSON.stringify({
        '1': DEV_DEFAULT_AES_KEY,
        '2': validKeyV2B64,
        '3': validKeyV3Hkdf,
      }),
    });
    const studentsDual = new StudentsService(cryptoDual, audit);
    const detailsBefore = await studentsDual.getStudent(
      org.id,
      student.id,
      UserRole.OWNER,
      owner.id
    );
    expect(detailsBefore.healthDisclaimer?.healthNotes).toBe(
      'Avoid deep forward folds; keep spine neutral.'
    );

    // Also verify HKDF v3 roundtrip directly
    const encV3 = cryptoDual.encryptAesGcm('HKDF protected narrative', org.id, 3);
    expect(encV3.keyVersion).toBe(3);
    expect(
      cryptoDual.decryptAesGcm(encV3.ciphertext, encV3.iv, encV3.tag, org.id, 3)
    ).toBe('HKDF protected narrative');

    // Reject v1 write when NODE_ENV === 'production'
    const cryptoV2Only = new CryptoService(validProdEnv());
    expect(() => cryptoV2Only.encryptAesGcm('legacy disallowed in prod', org.id, 1)).toThrow(
      /prohibited in production/
    );

    // 3. Re-encrypt to v2 and confirm a v2-only CryptoService (no v1 key!) decrypts it cleanly
    const reencryptSummary = await reencryptHealthDisclaimers(cryptoDual, { targetVersion: 2, tenantId: org.id });
    expect(reencryptSummary.updated).toBeGreaterThanOrEqual(1);

    const afterDb = await prisma.studentHealthDisclaimer.findUniqueOrThrow({
      where: { studentId: student.id },
    });
    expect(afterDb.keyVersion).toBe(2);

    const studentsV2Only = new StudentsService(cryptoV2Only, audit);
    const detailsAfter = await studentsV2Only.getStudent(
      org.id,
      student.id,
      UserRole.OWNER,
      owner.id
    );
    expect(detailsAfter.healthDisclaimer?.healthNotes).toBe(
      'Avoid deep forward folds; keep spine neutral.'
    );
  });

  it(
    '3. Login hardening isolates (account + IP) locks and enforces EmailLoginChallenge only on unrecognized IPs during spray',
    async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const cryptoSvc = new CryptoService({ NODE_ENV: 'test' });
    const audit = new AuditService();
    const hardening = new LoginHardeningService(null);
    const authService = new AuthService(cryptoSvc, audit, hardening);

    const password = 'OwnerStrongPassword123!';
    const secretHash = await cryptoSvc.hashPassword(password);
    const email = `owner-lock-${suffix}@yogaos-test.in`;

    const user = await prisma.user.create({
      data: {
        email,
        fullName: 'Hardened Owner',
        credentials: { create: { type: 'PASSWORD', secretHash } },
      },
    });
    createdUserIds.push(user.id);

    // Constant-time compare runs even when email does not exist
    const compareSpy = vi.spyOn(cryptoSvc, 'comparePassword');
    await expect(
      authService.login(
        { email: `nonexistent-${suffix}@yogaos-test.in`, password: 'any' },
        { ip: '192.0.2.1' }
      )
    ).rejects.toThrow(UnauthorizedException);
    expect(compareSpy).toHaveBeenCalled();
    compareSpy.mockRestore();

    // Owner signs in cleanly from trusted IP (establishes active session on 198.51.100.10)
    const trustedIp = '198.51.100.10';
    const ownerRes = await authService.login({ email, password }, { ip: trustedIp });
    expect(ownerRes.token).toBeTruthy();

    // Attacker IP hits 5 wrong passwords -> 6th blocked (429) EVEN WITH right password, WITHOUT locking owner IP!
    const attackerIp = '203.0.113.50';
    for (let i = 0; i < 5; i++) {
      await expect(
        authService.login({ email, password: 'WrongPassword!' }, { ip: attackerIp })
      ).rejects.toThrow(UnauthorizedException);
    }

    try {
      await authService.login({ email, password }, { ip: attackerIp });
      throw new Error('Expected HttpException 429');
    } catch (err: any) {
      expect(err).toBeInstanceOf(HttpException);
      expect(err.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
    }

    // Owner's legitimate trusted IP is NOT locked out!
    const trustedLoginAgain = await authService.login({ email, password }, { ip: trustedIp });
    expect(trustedLoginAgain.token).toBeTruthy();

    // Distributed spray across multiple attacker IPs reaches global threshold (15 failures across 3 IPs)
    const sprayIps = ['203.0.113.101', '203.0.113.102', '203.0.113.103'];
    for (const sip of sprayIps) {
      for (let i = 0; i < 4; i++) {
        await expect(
          authService.login({ email, password: 'WrongPassword!' }, { ip: sip })
        ).rejects.toThrow(UnauthorizedException);
      }
    }

    // Trusted owner IP STILL works cleanly during global spray (no latency delay, no false lock!)
    const duringSprayTrusted = await authService.login({ email, password }, { ip: trustedIp });
    expect(duringSprayTrusted.token).toBeTruthy();

    // Unrecognized fresh IP gets EMAIL_STEP_UP_REQUIRED challenge
    const unrecognizedIp = '192.0.2.77';
    const issuedChallengeToken = 'f'.repeat(64);
    const challengeToken = vi.spyOn(cryptoSvc, 'generateRandomToken').mockReturnValueOnce(issuedChallengeToken);
    try {
      await authService.login({ email, password }, { ip: unrecognizedIp });
      throw new Error('Expected EMAIL_STEP_UP_REQUIRED');
    } catch (err: any) {
      expect(err).toBeInstanceOf(UnauthorizedException);
      const body = err.getResponse() as any;
      expect(body.code).toBe('EMAIL_STEP_UP_REQUIRED');
      expect(body.challengeToken).toBeUndefined();
      expect(challengeToken).toHaveBeenCalledTimes(1);
    } finally {
      challengeToken.mockRestore();
    }

    // Verify challenge token consumes it in EmailLoginChallenge and blocks replay
    const verified = await authService.verifyLoginChallenge(issuedChallengeToken, {
      ip: unrecognizedIp,
    });
    expect(verified.verified).toBe(true);
    await expect(
      authService.verifyLoginChallenge(issuedChallengeToken, { ip: unrecognizedIp })
    ).rejects.toThrow(BadRequestException);

    // Unrecognized IP can now sign in cleanly
    const postVerifyLogin = await authService.login({ email, password }, { ip: unrecognizedIp });
    expect(postVerifyLogin.token).toBeTruthy();
  },
  // Many bcrypt logins: allow headroom when the whole suite runs in parallel.
  60000
);
});
