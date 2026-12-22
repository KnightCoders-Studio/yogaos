import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@yogaos/database';
import { CryptoService } from '../src/common/services/crypto.service.js';
import { AuditService } from '../src/common/services/audit.service.js';
import { LoginHardeningService } from '../src/modules/auth/login-hardening.service.js';
import { EphemeralAuthStoreService } from '../src/modules/auth/ephemeral-auth-store.service.js';
import { UnifiedAuthService } from '../src/modules/auth/unified-auth.service.js';
import { InstituteService } from '../src/modules/institute/institute.service.js';
import { InvoicesService } from '../src/modules/billing/invoices.service.js';
import { NumberingService } from '../src/modules/billing/numbering.service.js';
import { TaxSettingsService } from '../src/modules/billing/tax-settings.service.js';
import { assertStudentSessionOrigin } from '../src/common/security/student-session-policy.js';

/** A student the studio enrolls in a YTTC course signs in with their PIN and lands in the YTTC workspace. */
describe('YTTC trainee PIN login', () => {
  const crypto = new CryptoService();
  const store = new EphemeralAuthStoreService();
  const auth = new UnifiedAuthService(crypto, new AuditService(), new LoginHardeningService(null), store);
  const stamp = `${Date.now()}`;
  const email = `yttc.${stamp}@student.test`;
  let tenantId = '';
  let studentId = '';
  let courseId = '';

  beforeAll(async () => {
    tenantId = (await prisma.organization.create({ data: { name: `Yttc ${stamp}`, slug: `yttc-${stamp}`, timezone: 'Asia/Kolkata' } })).id;
    const branchId = (await prisma.branch.create({ data: { tenantId, name: 'B', slug: `yttc-b-${stamp}`, streetAddress: '1', city: 'Pune', state: 'MH', stateCode: '27', postalCode: '411001', phone: '9800000003', email: `yb.${stamp}@example.test` } })).id;
    studentId = (await prisma.student.create({ data: {
      tenantId, homeBranchId: branchId, fullName: 'Shivam Test', mobilePhone: `+9195${stamp.slice(-8)}`, email, status: 'ACTIVE',
      portalPinHash: await crypto.hashPassword('TrainPin@1'), emergencyContactName: 'P', emergencyContactRelation: 'P', emergencyContactPhone: '+919900000002',
    } })).id;
    const categoryId = (await prisma.instituteCourseCategory.create({ data: { tenantId, name: 'Training' } })).id;
    courseId = (await prisma.instituteCourse.create({ data: { tenantId, categoryId, name: 'YTTC 200', kind: 'YTTC', status: 'OPEN', feeMinor: 0, hours: 200, durationDays: 30, capacity: 20, syllabus: 'Basics', requiredAttendance: 80, passPercent: 60 } })).id;
  });

  afterAll(async () => {
    await store.onModuleDestroy();
    await prisma.studentPortalSession.deleteMany({ where: { tenantId } });
    await prisma.studentActivity.deleteMany({ where: { tenantId } });
    await prisma.taxInvoice.deleteMany({ where: { tenantId } });
    await prisma.auditLog.deleteMany({ where: { tenantId } });
    await prisma.instituteEnrollment.deleteMany({ where: { tenantId } });
    await prisma.instituteCourse.deleteMany({ where: { tenantId } });
    await prisma.instituteCourseCategory.deleteMany({ where: { tenantId } });
    await prisma.student.deleteMany({ where: { tenantId } });
    await prisma.branch.deleteMany({ where: { tenantId } });
    await prisma.organization.deleteMany({ where: { id: tenantId } });
  });

  it('opens the regular student dashboard before YTTC enrollment', async () => {
    const res = await auth.unifiedLogin({ email, password: 'TrainPin@1', currentApp: 'ACADEMY' });
    expect(res.status).toBe('AUTHENTICATED');
    if (res.status === 'AUTHENTICATED') {
      expect(res.academyJourney).toBe('student');
      expect(res.targetPath).toBe('/student');
    }
  });

  it('staff make the student a YTTC trainee in one step, ending their regular-student login', async () => {
    const audit = new AuditService();
    const institute = new InstituteService(crypto, new InvoicesService(new NumberingService(), new TaxSettingsService(audit), audit));
    const owner: any = { id: null, activeTenantId: tenantId, activeRole: 'OWNER', effectivePermissions: ['institute:admissions_manage', 'billing:record_payment'] };
    const before = await prisma.studentPortalSession.count({ where: { tenantId, studentId, revokedAt: null } });
    expect(before).toBeGreaterThan(0);
    const r = await institute.enrollTrainee(owner, courseId, studentId);
    expect(r.enrollmentId).toBeTruthy();
    expect(await prisma.studentPortalSession.count({ where: { tenantId, studentId, revokedAt: null } })).toBe(0);
    await expect(institute.enrollTrainee(owner, courseId, studentId)).rejects.toThrow(/already enrolled/);
  });

  it('opens the YTTC dashboard once enrolled in a YTTC course', async () => {
    const res = await auth.unifiedLogin({ email, password: 'TrainPin@1', currentApp: 'ACADEMY' });
    expect(res.status).toBe('AUTHENTICATED');
    if (res.status === 'AUTHENTICATED') {
      expect(res.academyJourney).toBe('training');
      expect(res.targetPath).toBe('/training');
      const session = await prisma.studentPortalSession.findFirst({ where: { tenantId, studentId }, orderBy: { createdAt: 'desc' } });
      expect(session?.academyJourney).toBe('training');
    }
  });

  it('accepts the YTTC PIN session only while the student is still a YTTC trainee', async () => {
    const session = { parentSessionId: null, tenantId, studentId, academyJourney: 'training', student: { academyUserId: null } };
    await expect(assertStudentSessionOrigin(session)).resolves.toBeUndefined();
    await prisma.instituteEnrollment.updateMany({ where: { tenantId, studentId }, data: { status: 'WITHDRAWN' } });
    await prisma.studentActivity.deleteMany({ where: { tenantId, studentId } });
    await expect(assertStudentSessionOrigin(session)).rejects.toThrow(/no longer active/);
  });
});
