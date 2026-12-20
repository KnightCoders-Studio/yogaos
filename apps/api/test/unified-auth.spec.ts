import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { UnauthorizedException } from '@nestjs/common';
import { prisma, UserRole, MemberStatus } from '@yogaos/database';
import { CryptoService } from '../src/common/services/crypto.service.js';
import { AuditService } from '../src/common/services/audit.service.js';
import { LoginHardeningService } from '../src/modules/auth/login-hardening.service.js';
import { EphemeralAuthStoreService } from '../src/modules/auth/ephemeral-auth-store.service.js';
import { UnifiedAuthService } from '../src/modules/auth/unified-auth.service.js';
import { StudentPortalService } from '../src/modules/students/student-portal.service.js';
import { StudentsController } from '../src/modules/students/students.controller.js';
import { OnlineClassroomService } from '../src/modules/bookings/online-classroom.service.js';
import { UnifiedLoginRequestSchema } from '@yogaos/contracts';

describe('YogaOS Unified Sign-In, Selection Tokens & Cross-Origin Handoff', () => {
  const crypto = new CryptoService();
  const audit = new AuditService();
  const hardening = new LoginHardeningService(null);
  const store = new EphemeralAuthStoreService();
  const unifiedAuth = new UnifiedAuthService(crypto, audit, hardening, store);

  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];

  let orgAId: string;
  let orgBId: string;
  let branchAId: string;

  let ownerEmail: string;
  let teacherEmail: string;
  let accountantEmail: string;
  let academyEmail: string;
  let overlapEmail: string;
  let studentOnlyEmail: string;
  let studentOverlapId: string;
  let studentOnlyId: string;

  beforeAll(async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    ownerEmail = `owner-${suffix}@uni.test`;
    teacherEmail = `teacher-${suffix}@uni.test`;
    accountantEmail = `acct-${suffix}@uni.test`;
    academyEmail = `acad-${suffix}@uni.test`;
    overlapEmail = `overlap-${suffix}@uni.test`;
    studentOnlyEmail = `stuonly-${suffix}@uni.test`;

    const [orgA, orgB] = await Promise.all([
      prisma.organization.create({
        data: { name: `Unified A ${suffix}`, slug: `uni-a-${suffix}`, currency: 'INR', timezone: 'Asia/Kolkata' },
      }),
      prisma.organization.create({
        data: { name: `Unified B ${suffix}`, slug: `uni-b-${suffix}`, currency: 'INR', timezone: 'Asia/Kolkata' },
      }),
    ]);
    orgAId = orgA.id;
    orgBId = orgB.id;
    createdOrgIds.push(orgAId, orgBId);

    const branchA = await prisma.branch.create({
      data: {
        tenantId: orgAId,
        name: 'Main Branch',
        slug: `uni-ba-${suffix}`,
        streetAddress: '1 St',
        city: 'Bengaluru',
        state: 'Karnataka',
        stateCode: '29',
        postalCode: '560038',
        phone: '+918088880001',
        email: `ba-${suffix}@uni.test`,
      },
    });
    branchAId = branchA.id;

    const hashStaff = await crypto.hashPassword('StaffPass@1');
    const hashStudent = await crypto.hashPassword('StudentPass@1');

    const [ownerU, teacherU, acctU, acadU, overlapU] = await Promise.all([
      prisma.user.create({ data: { email: ownerEmail, fullName: 'Owner', isEmailVerified: true } }),
      prisma.user.create({ data: { email: teacherEmail, fullName: 'Teacher', isEmailVerified: true } }),
      prisma.user.create({ data: { email: accountantEmail, fullName: 'Accountant', isEmailVerified: true } }),
      prisma.user.create({ data: { email: academyEmail, fullName: 'Trainee', isEmailVerified: true, academyJourney: 'training' } }),
      prisma.user.create({ data: { email: overlapEmail, fullName: 'Multi User', isEmailVerified: true } }),
    ]);
    createdUserIds.push(ownerU.id, teacherU.id, acctU.id, acadU.id, overlapU.id);

    await prisma.userCredential.createMany({
      data: [ownerU, teacherU, acctU, acadU, overlapU].map((u) => ({
        userId: u.id,
        type: 'PASSWORD',
        secretHash: hashStaff,
      })),
    });

    await prisma.organizationMember.createMany({
      data: [
        { tenantId: orgAId, userId: ownerU.id, role: UserRole.OWNER, status: MemberStatus.ACTIVE, allBranches: true },
        { tenantId: orgAId, userId: teacherU.id, role: UserRole.INSTRUCTOR, status: MemberStatus.ACTIVE, allBranches: true },
        { tenantId: orgAId, userId: acctU.id, role: UserRole.ACCOUNTANT, status: MemberStatus.ACTIVE, allBranches: true },
        // Multi-role / multi-studio user
        { tenantId: orgAId, userId: overlapU.id, role: UserRole.INSTRUCTOR, status: MemberStatus.ACTIVE, allBranches: true },
        { tenantId: orgBId, userId: overlapU.id, role: UserRole.OWNER, status: MemberStatus.ACTIVE, allBranches: true },
      ],
    });

    const [stuOnly, stuOverlap] = await Promise.all([
      prisma.student.create({
        data: {
          tenantId: orgAId,
          homeBranchId: branchAId,
          fullName: 'Solo Student',
          mobilePhone: `+9199888${suffix.slice(0, 5)}1`,
          email: studentOnlyEmail,
          status: 'ACTIVE',
          portalPinHash: hashStudent,
          emergencyContactName: 'P',
          emergencyContactRelation: 'P',
          emergencyContactPhone: '+919900000001',
        },
      }),
      prisma.student.create({
        data: {
          tenantId: orgAId,
          homeBranchId: branchAId,
          fullName: 'Overlap Student',
          mobilePhone: `+9199888${suffix.slice(0, 5)}2`,
          email: overlapEmail,
          status: 'ACTIVE',
          portalPinHash: hashStudent, // DIFFERENT password from overlapU!
          emergencyContactName: 'P',
          emergencyContactRelation: 'P',
          emergencyContactPhone: '+919900000002',
        },
      }),
    ]);
    studentOnlyId = stuOnly.id;
    studentOverlapId = stuOverlap.id;
  });

  afterAll(async () => {
    await store.onModuleDestroy();
    if (createdOrgIds.length > 0) {
      await prisma.organization.deleteMany({ where: { id: { in: createdOrgIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
  });

  it('auto-routes single-role Owner, Teacher, Accountant, Academy Training, and Management Student', async () => {
    const ownerRes = await unifiedAuth.unifiedLogin({ email: ownerEmail, password: 'StaffPass@1', currentApp: 'MANAGEMENT' });
    expect(ownerRes.status).toBe('AUTHENTICATED');
    if (ownerRes.status === 'AUTHENTICATED') {
      expect(ownerRes.app).toBe('MANAGEMENT');
      expect(ownerRes.targetPath).toBe('/dashboard');
      expect(ownerRes.requiresHandoff).toBe(false);
    }

    const teacherRes = await unifiedAuth.unifiedLogin({ email: teacherEmail, password: 'StaffPass@1', currentApp: 'MANAGEMENT' });
    expect(teacherRes.status).toBe('AUTHENTICATED');
    if (teacherRes.status === 'AUTHENTICATED') {
      expect(teacherRes.targetPath).toBe('/instructor');
    }

    const acctRes = await unifiedAuth.unifiedLogin({ email: accountantEmail, password: 'StaffPass@1', currentApp: 'MANAGEMENT' });
    expect(acctRes.status).toBe('AUTHENTICATED');
    if (acctRes.status === 'AUTHENTICATED') {
      expect(acctRes.targetPath).toBe('/billing/invoices');
    }

    const acadRes = await unifiedAuth.unifiedLogin({ email: academyEmail, password: 'StaffPass@1', currentApp: 'ACADEMY' });
    expect(acadRes.status).toBe('AUTHENTICATED');
    if (acadRes.status === 'AUTHENTICATED') {
      expect(acadRes.app).toBe('ACADEMY');
      expect(acadRes.targetPath).toBe('/training');
    }

    const stuRes = await unifiedAuth.unifiedLogin({ email: studentOnlyEmail, password: 'StudentPass@1', currentApp: 'ACADEMY' });
    expect(stuRes.status).toBe('AUTHENTICATED');
    if (stuRes.status === 'AUTHENTICATED') {
      expect(stuRes.portal).toBe('STUDENT_PORTAL');
      expect(stuRes.targetPath).toBe('/student');
      expect(stuRes.student?.id).toBe(studentOnlyId);
    }
  });

  it('independently verifies passwords across overlapping User and Student emails', async () => {
    // Using Student password MUST ONLY return the Student identity, NEVER staff memberships!
    const stuMatch = await unifiedAuth.unifiedLogin({ email: overlapEmail, password: 'StudentPass@1', currentApp: 'ACADEMY' });
    expect(stuMatch.status).toBe('AUTHENTICATED');
    if (stuMatch.status === 'AUTHENTICATED') {
      expect(stuMatch.portal).toBe('STUDENT_PORTAL');
      expect(stuMatch.student?.id).toBe(studentOverlapId);
    }

    // Using Staff password MUST return SELECTION_REQUIRED with the 2 staff memberships and NOT the Student!
    const staffMatch = await unifiedAuth.unifiedLogin({ email: overlapEmail, password: 'StaffPass@1', currentApp: 'ACADEMY' });
    expect(staffMatch.status).toBe('SELECTION_REQUIRED');
    if (staffMatch.status === 'SELECTION_REQUIRED') {
      expect(staffMatch.choices.length).toBe(2);
      expect(staffMatch.choices.every((c) => c.workspaceType === 'STAFF')).toBe(true);

      // Selecting the Org B OWNER choice binds the session to Org B (not first membership!) and issues cross-origin handoff
      const orgBOwner = staffMatch.choices.find((c) => c.role === 'OWNER')!;
      const selected = await unifiedAuth.selectWorkspace({
        selectionToken: staffMatch.selectionToken,
        choiceId: orgBOwner.choiceId,
        currentApp: 'ACADEMY',
      });
      expect(selected.activeTenantId).toBe(orgBId);
      expect(selected.targetPath).toBe('/dashboard');
      expect(selected.requiresHandoff).toBe(true);
      expect(selected.token).toBeUndefined(); // Raw token NEVER exposed across origins!
      expect(selected.handoffCode).toBeTruthy();

      // Replaying selectionToken is rejected
      await expect(
        unifiedAuth.selectWorkspace({
          selectionToken: staffMatch.selectionToken,
          choiceId: orgBOwner.choiceId,
          currentApp: 'ACADEMY',
        })
      ).rejects.toThrow(UnauthorizedException);

      // Wrong-destination handoff exchange rejected!
      await expect(
        unifiedAuth.exchangeHandoff({
          handoffCode: selected.handoffCode!,
          expectedApp: 'ACADEMY',
        })
      ).rejects.toThrow(UnauthorizedException);
    }
  });

  it('issues single-use handoff code for valid cross-origin login and blocks replay', async () => {
    const res = await unifiedAuth.unifiedLogin({
      email: ownerEmail,
      password: 'StaffPass@1',
      currentApp: 'ACADEMY',
    });
    expect(res.status).toBe('AUTHENTICATED');
    if (res.status === 'AUTHENTICATED') {
      expect(res.requiresHandoff).toBe(true);
      expect(res.token).toBeUndefined();
      const exchanged = await unifiedAuth.exchangeHandoff({
        handoffCode: res.handoffCode!,
        expectedApp: 'MANAGEMENT',
      });
      expect(exchanged.token).toBeTruthy();
      expect(exchanged.activeTenantId).toBe(orgAId);
      expect(exchanged.targetPath).toBe('/dashboard');

      // Replay rejected
      await expect(
        unifiedAuth.exchangeHandoff({
          handoffCode: res.handoffCode!,
          expectedApp: 'MANAGEMENT',
        })
      ).rejects.toThrow(UnauthorizedException);
    }
  });

  it('rejects wrong password and unknown email with generic error', async () => {
    await expect(
      unifiedAuth.unifiedLogin({ email: ownerEmail, password: 'Wrong!' })
    ).rejects.toThrow(UnauthorizedException);

    await expect(
      unifiedAuth.unifiedLogin({ email: 'does-not-exist@uni.test', password: 'Wrong!' })
    ).rejects.toThrow(UnauthorizedException);
  });

  it('never shows phantom Student or Careers choice for staff users with stale academyJourney', async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const staleOwnerEmail = `stale-owner-${suffix}@uni.test`;
    const staleMultiEmail = `stale-multi-${suffix}@uni.test`;
    const hash = await crypto.hashPassword('StalePass@1');

    const [staleOwner, staleMulti] = await Promise.all([
      prisma.user.create({
        data: {
          email: staleOwnerEmail,
          fullName: 'Stale Owner',
          isEmailVerified: true,
          academyJourney: 'careers',
        },
      }),
      prisma.user.create({
        data: {
          email: staleMultiEmail,
          fullName: 'Stale Multi',
          isEmailVerified: true,
          academyJourney: 'student',
        },
      }),
    ]);
    createdUserIds.push(staleOwner.id, staleMulti.id);

    await prisma.userCredential.createMany({
      data: [staleOwner, staleMulti].map((u) => ({
        userId: u.id,
        type: 'PASSWORD',
        secretHash: hash,
      })),
    });

    await prisma.organizationMember.createMany({
      data: [
        { tenantId: orgAId, userId: staleOwner.id, role: UserRole.OWNER, status: MemberStatus.ACTIVE, allBranches: true },
        { tenantId: orgAId, userId: staleMulti.id, role: UserRole.INSTRUCTOR, status: MemberStatus.ACTIVE, allBranches: true },
        { tenantId: orgBId, userId: staleMulti.id, role: UserRole.OWNER, status: MemberStatus.ACTIVE, allBranches: true },
      ],
    });

    // Unlinked, no-PIN Student sharing email with staleMulti (mirrors sachinjajiwaldhora@gmail.com!)
    await prisma.student.create({
      data: {
        tenantId: orgAId,
        homeBranchId: branchAId,
        fullName: 'Unlinked Same Email Student',
        mobilePhone: `+9199771${suffix.slice(0, 5)}`,
        email: staleMultiEmail,
        status: 'ACTIVE',
        portalPinHash: null,
        academyUserId: null,
        emergencyContactName: 'P',
        emergencyContactRelation: 'P',
        emergencyContactPhone: '+919900000099',
      },
    });

    // 1. OWNER with stale academyJourney='careers' -> direct to /dashboard, NO picker
    const ownerRes = await unifiedAuth.unifiedLogin({
      email: staleOwnerEmail,
      password: 'StalePass@1',
      currentApp: 'ACADEMY',
    });
    expect(ownerRes.status).toBe('AUTHENTICATED');
    if (ownerRes.status === 'AUTHENTICATED') {
      expect(ownerRes.app).toBe('MANAGEMENT');
      expect(ownerRes.role).toBe('OWNER');
      expect(ownerRes.targetPath).toBe('/dashboard');
    }

    // 2. INSTRUCTOR+OWNER with stale academyJourney='student' & unlinked no-PIN Student -> ONLY 2 staff choices, NO Student!
    const multiRes = await unifiedAuth.unifiedLogin({
      email: staleMultiEmail,
      password: 'StalePass@1',
      currentApp: 'ACADEMY',
    });
    expect(multiRes.status).toBe('SELECTION_REQUIRED');
    if (multiRes.status === 'SELECTION_REQUIRED') {
      expect(multiRes.choices.length).toBe(2);
      expect(multiRes.choices.every((c) => c.workspaceType === 'STAFF')).toBe(true);
      expect(multiRes.choices.some((c) => c.role === 'STUDENT')).toBe(false);
    }

    // 3. Forged/stale choiceId on selection token -> rejected
    if (multiRes.status === 'SELECTION_REQUIRED') {
      await expect(
        unifiedAuth.selectWorkspace({
          selectionToken: multiRes.selectionToken,
          choiceId: `stu:forged-${suffix}`,
          currentApp: 'ACADEMY',
        })
      ).rejects.toThrow(UnauthorizedException);
    }
  });
  it('sets, generates and resets a permanent student password without changing enrollment or granting staff access', async () => {
    const portal = new StudentPortalService(crypto, null as any, null as any, new OnlineClassroomService(crypto), audit);
    const controller = new StudentsController(null as any, portal, audit);
    const owner = await prisma.user.findUniqueOrThrow({ where: { email: ownerEmail } });
    const teacher = await prisma.user.findUniqueOrThrow({ where: { email: teacherEmail } });
    const actor = { id: owner.id, activeTenantId: orgAId, activeRole: 'OWNER' } as any;
    const studentBefore = await prisma.student.findUniqueOrThrow({ where: { id: studentOverlapId } });
    const batch = await prisma.classBatch.create({ data: {
      tenantId: orgAId, branchId: branchAId, name: 'Credential test batch', category: 'PRACTICING',
      deliveryMode: 'OFFLINE', status: 'PUBLISHED', batchModelVersion: 2,
      startDate: new Date(Date.now()-86400000), endDate: new Date(Date.now()+86400000*30),
      daysOfWeek: [1], startTime: '07:00', endTime: '08:00', capacity: 20, instructorId: teacher.id,
    } });
    const enrollment = await prisma.batchEnrollment.create({ data: {
      tenantId: orgAId, branchId: branchAId, batchId: batch.id, studentId: studentOverlapId,
      status: 'ACTIVE', enrolledAt: new Date(), startDate: new Date(Date.now()-86400000),
    } });
    const beforeSessions = await prisma.studentPortalSession.findMany({ where: { studentId: studentOverlapId, revokedAt: null } });
    await expect(controller.setStudentPassword({ ...actor, activeRole: 'INSTRUCTOR' }, studentOverlapId, { mode: 'manual', password: '00001234' })).rejects.toThrow();
    await expect(controller.setStudentPassword({ ...actor, activeTenantId: orgBId }, studentOverlapId, { mode: 'manual', password: '00001234' })).rejects.toThrow();
    for (const password of ['1234567','123456789','abcdefgh','1234 567','????????']) {
      await expect(controller.setStudentPassword(actor, studentOverlapId, { mode: 'manual', password })).rejects.toThrow();
    }
    const manual = await controller.setStudentPassword(actor, studentOverlapId, { mode: 'manual', password: '00001234' });
    expect(manual.data).toEqual({ configured: true, loginId: overlapEmail });
    expect(await prisma.studentPortalSession.count({ where: { id: { in: beforeSessions.map(x => x.id) }, revokedAt: null } })).toBe(0);
    const signIn = async (loginId: string, password: string, ip = 'owner-password-test') => {
      const result = await unifiedAuth.unifiedLogin(UnifiedLoginRequestSchema.parse({ email: loginId, password, currentApp: 'ACADEMY' }), { ip });
      expect(result.status).toBe('AUTHENTICATED');
      if (result.status !== 'AUTHENTICATED') throw new Error('Expected a student session');
      expect(result.portal).toBe('STUDENT_PORTAL');
      expect(result.student?.id).toBe(studentOverlapId);
      expect(result.targetPath).toBe('/student');
      return result.token!;
    };
    const oldToken = await signIn(overlapEmail, '00001234');
    expect((await portal.getV2Dashboard(oldToken)).student.id).toBe(studentOverlapId);
    const generated = await controller.setStudentPassword(actor, studentOverlapId, { mode: 'generate' });
    expect(generated.data.generatedPassword).toMatch(/^[0-9]{8}$/);
    expect(generated.data.generatedPassword).not.toBe('00001234');
    await expect(portal.getV2Dashboard(oldToken)).rejects.toThrow();
    await expect(unifiedAuth.unifiedLogin({ email: overlapEmail, password: '00001234', currentApp: 'ACADEMY' }, { ip: 'old-password' })).rejects.toThrow(UnauthorizedException);
    const newToken = await signIn(studentBefore.mobilePhone, generated.data.generatedPassword!);
    const summary = await portal.getLoginAccessSummary(orgAId, studentOverlapId);
    expect(summary).toMatchObject({ passwordConfigured: true, ownerPasswordManaged: true, canManagePassword: true });
    expect(JSON.stringify(summary)).not.toContain(generated.data.generatedPassword);
    expect(summary).not.toHaveProperty('portalPinHash');
    await expect(portal.setPortalPin(newToken, 'some-other-pin')).rejects.toThrow();
    await expect(portal.loginWithPin({ mobilePhone: studentBefore.mobilePhone, pinOrPassword: generated.data.generatedPassword! })).rejects.toThrow();
    await expect(controller.setStudentPassword(actor, studentOverlapId, { mode: 'manual', password: generated.data.generatedPassword! })).rejects.toThrow();
    const resetPassword = generated.data.generatedPassword === '87654321' ? '87654320' : '87654321';
    await controller.setStudentPassword(actor, studentOverlapId, { mode: 'manual', password: resetPassword });
    await expect(portal.getV2Dashboard(newToken)).rejects.toThrow();
    await expect(unifiedAuth.unifiedLogin({ email: overlapEmail, password: generated.data.generatedPassword!, currentApp: 'ACADEMY' }, { ip: 'previous-generated' })).rejects.toThrow();
    await expect(unifiedAuth.unifiedLogin({ email: overlapEmail, password: '11111111', currentApp: 'ACADEMY' }, { ip: 'wrong-password' })).rejects.toThrow();
    await signIn(overlapEmail, resetPassword);
    const after = await prisma.student.findUniqueOrThrow({ where: { id: studentOverlapId } });
    expect(after.portalPinHash).toMatch(/^owner8:/);
    expect(after.portalPinHash).not.toContain(resetPassword);
    const { portalPinHash: beforeHash, updatedAt: beforeUpdated, ...beforeFields } = studentBefore;
    const { portalPinHash: afterHash, updatedAt: afterUpdated, ...afterFields } = after;
    expect(afterFields).toEqual(beforeFields);
    expect(await prisma.batchEnrollment.findUnique({ where: { id: enrollment.id } })).toEqual(enrollment);
    expect(await unifiedAuth.unifiedLogin({ email: ownerEmail, password: 'StaffPass@1', currentApp: 'MANAGEMENT' })).toMatchObject({ role: 'OWNER' });
    expect(await unifiedAuth.unifiedLogin({ email: teacherEmail, password: 'StaffPass@1', currentApp: 'MANAGEMENT' })).toMatchObject({ role: 'INSTRUCTOR' });
    expect(await unifiedAuth.unifiedLogin({ email: overlapEmail, password: 'StaffPass@1', currentApp: 'MANAGEMENT' })).toMatchObject({ status: 'SELECTION_REQUIRED' });
    // Both registered identifiers share the same student-specific failure budget.
    const attemptIp = 'owner-password-rate-limit';
    for (let i = 0; i < 5; i++) {
      await expect(unifiedAuth.unifiedLogin({ email: i % 2 ? studentBefore.mobilePhone : overlapEmail, password: '99999999', currentApp: 'ACADEMY' }, { ip: attemptIp })).rejects.toThrow();
    }
    await expect(unifiedAuth.unifiedLogin({ email: studentBefore.mobilePhone, password: resetPassword, currentApp: 'ACADEMY' }, { ip: attemptIp })).rejects.toThrow();
  }, 30000);

  it('provisions a mobile-only student with no activation or previous password', async () => {
    const portal = new StudentPortalService(crypto, null as any, null as any, new OnlineClassroomService(crypto), audit);
    const controller = new StudentsController(null as any, portal, audit);
    const owner = await prisma.user.findUniqueOrThrow({ where: { email: ownerEmail } });
    const mobilePhone = `+919876${Date.now().toString().slice(-6)}`;
    const student = await prisma.student.create({ data: {
      tenantId: orgAId, homeBranchId: branchAId, fullName: 'New mobile student', mobilePhone,
      status: 'ACTIVE', emergencyContactName: 'Contact', emergencyContactRelation: 'P', emergencyContactPhone: '+919000000000',
    } });
    expect(await portal.getLoginAccessSummary(orgAId, student.id)).toMatchObject({
      loginId: mobilePhone, passwordConfigured: false, canManagePassword: true,
    });
    const actor = { id: owner.id, activeTenantId: orgAId, activeRole: 'OWNER' } as any;
    await controller.setStudentPassword(actor, student.id, { mode: 'manual', password: '01234567' });
    const result = await unifiedAuth.unifiedLogin(UnifiedLoginRequestSchema.parse({ email: mobilePhone, password: '01234567', currentApp: 'ACADEMY' }), { ip: 'new-student-password' });
    expect(result).toMatchObject({ status: 'AUTHENTICATED', portal: 'STUDENT_PORTAL', student: { id: student.id }, targetPath: '/student' });
    expect(await prisma.studentActivationToken.count({ where: { studentId: student.id } })).toBe(0);
  }, 15000);

});
