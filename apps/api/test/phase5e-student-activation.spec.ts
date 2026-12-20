import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  BadRequestException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { prisma, UserRole, MemberStatus } from '@yogaos/database';
import { AuditService } from '../src/common/services/audit.service.js';
import { CryptoService } from '../src/common/services/crypto.service.js';
import { OnlineClassroomService } from '../src/modules/bookings/online-classroom.service.js';
import { StudentsService } from '../src/modules/students/students.service.js';
import { StudentPortalService } from '../src/modules/students/student-portal.service.js';

describe('YogaOS Phase 5E: Student Portal Activation & Login Access Management', () => {
  const audit = new AuditService();
  const crypto = new CryptoService();
  const onlineClassroom = new OnlineClassroomService(crypto);
  const studentsService = new StudentsService(crypto, audit);
  const portalService = new StudentPortalService(
    crypto,
    null as any,
    null as any,
    onlineClassroom,
    audit
  );

  const savedEnv: Record<string, string | undefined> = {};
  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];
  let tenantId: string;
  let otherTenantId: string;
  let branchId: string;
  let ownerUserId: string;
  let otherOwnerUserId: string;
  let studentId: string;
  let academyStudentId: string;
  let academyUserId: string;
  let phone: string;

  beforeAll(async () => {
    for (const k of ['NODE_ENV', 'ALLOW_LOCAL_AUTH_DEBUG', 'API_BIND_HOST']) {
      savedEnv[k] = process.env[k];
    }
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    phone = `+9199555${suffix.slice(0, 5)}`;

    const [org, otherOrg] = await Promise.all([
      prisma.organization.create({
        data: {
          name: `Phase5E Studio ${suffix}`,
          slug: `v2-p5e-${suffix}`,
          currency: 'INR',
          timezone: 'Asia/Kolkata',
        },
      }),
      prisma.organization.create({
        data: {
          name: `Phase5E Other ${suffix}`,
          slug: `v2-p5e-other-${suffix}`,
          currency: 'INR',
          timezone: 'Asia/Kolkata',
        },
      }),
    ]);
    tenantId = org.id;
    otherTenantId = otherOrg.id;
    createdOrgIds.push(tenantId, otherTenantId);

    const [owner, otherOwner, acadUser] = await Promise.all([
      prisma.user.create({
        data: { email: `owner-${suffix}@p5e.test`, fullName: 'P5E Owner', isEmailVerified: true },
      }),
      prisma.user.create({
        data: { email: `other-${suffix}@p5e.test`, fullName: 'Other Owner', isEmailVerified: true },
      }),
      prisma.user.create({
        data: { email: `acad-${suffix}@p5e.test`, fullName: 'Academy Student', isEmailVerified: true },
      }),
    ]);
    ownerUserId = owner.id;
    otherOwnerUserId = otherOwner.id;
    academyUserId = acadUser.id;
    createdUserIds.push(ownerUserId, otherOwnerUserId, academyUserId);

    await prisma.organizationMember.createMany({
      data: [
        { tenantId, userId: ownerUserId, role: UserRole.OWNER, status: MemberStatus.ACTIVE, allBranches: true },
        { tenantId: otherTenantId, userId: otherOwnerUserId, role: UserRole.OWNER, status: MemberStatus.ACTIVE, allBranches: true },
      ],
    });

    const branch = await prisma.branch.create({
      data: {
        tenantId,
        name: 'Activation Branch',
        slug: `p5e-b-${suffix}`,
        streetAddress: '1 Yoga St',
        city: 'Bengaluru',
        state: 'Karnataka',
        stateCode: '29',
        postalCode: '560038',
        phone: '+918066660001',
        email: `b-${suffix}@p5e.test`,
      },
    });
    branchId = branch.id;

    const [s1, s2] = await Promise.all([
      prisma.student.create({
        data: {
          tenantId,
          homeBranchId: branchId,
          fullName: 'Kiran Management Student',
          mobilePhone: phone,
          email: `kiran-${suffix}@p5e.test`,
          status: 'ACTIVE',
          emergencyContactName: 'Parent',
          emergencyContactRelation: 'Parent',
          emergencyContactPhone: '+919900000001',
        },
      }),
      prisma.student.create({
        data: {
          tenantId,
          homeBranchId: branchId,
          fullName: 'Academy Linked Student',
          mobilePhone: `+9199666${suffix.slice(0, 5)}`,
          status: 'ACTIVE',
          academyUserId,
          emergencyContactName: 'Parent',
          emergencyContactRelation: 'Parent',
          emergencyContactPhone: '+919900000002',
        },
      }),
    ]);
    studentId = s1.id;
    academyStudentId = s2.id;
  });

  afterAll(async () => {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    if (createdOrgIds.length > 0) {
      await prisma.organization.deleteMany({ where: { id: { in: createdOrgIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    const leftovers = await prisma.organization.findMany({
      where: { slug: { startsWith: 'v2-p5e-' } },
      select: { slug: true },
    });
    expect(leftovers).toEqual([]);
  });

  it('rejects debug token exposure when ALLOW_LOCAL_AUTH_DEBUG is not enabled (production behavior)', async () => {
    process.env.NODE_ENV = 'production';
    process.env.ALLOW_LOCAL_AUTH_DEBUG = 'false';

    const res = await portalService.initiateStudentActivationOrReset(
      tenantId,
      studentId,
      ownerUserId,
      'ACTIVATE'
    );
    expect(res.deliveryStatus).toBe('DELIVERY_NOT_CONFIGURED');
    expect(res.status).toBe('ACTIVATION_PENDING');
    expect(res.devActivationToken).toBeUndefined();
    expect(res.devActivationPath).toBeUndefined();

    // Verify status mapping in batched StudentsService.getStudents
    const list = await studentsService.getStudents(
      tenantId,
      { page: 1, limit: 20 },
      { role: UserRole.OWNER, branchScope: { allBranches: true, allowedBranchIds: [] } }
    );
    const s1Card = list.students.find((s) => s.id === studentId);
    const s2Card = list.students.find((s) => s.id === academyStudentId);
    expect(s1Card?.loginAccessStatus).toBe('ACTIVATION_PENDING');
    expect(s1Card?.hasPortalPin).toBe(false);
    expect(s2Card?.loginAccessStatus).toBe('ACTIVE');
    expect(s2Card?.hasAcademyAccount).toBe(true);
    // Ensure zero secrets exposed
    expect(JSON.stringify(list)).not.toContain('portalPinHash');
    expect(JSON.stringify(list)).not.toContain('tokenHash');
  });

  it('completes activation with single-use hashed token, resolves original studentId, blocks replay, and logs audit', async () => {
    process.env.NODE_ENV = 'development';
    process.env.ALLOW_LOCAL_AUTH_DEBUG = 'true';
    process.env.API_BIND_HOST = '127.0.0.1';

    const firstStart = await portalService.initiateStudentActivationOrReset(
      tenantId,
      studentId,
      ownerUserId,
      'ACTIVATE'
    );
    expect(firstStart.deliveryStatus).toBe('LOCAL_DEBUG_ISSUED');
    expect(firstStart.devActivationToken).toBeTruthy();
    const oldToken = firstStart.devActivationToken!;

    // Issuing a new activation token revokes the previous one
    const secondStart = await portalService.initiateStudentActivationOrReset(
      tenantId,
      studentId,
      ownerUserId,
      'ACTIVATE'
    );
    const freshToken = secondStart.devActivationToken!;

    await expect(
      portalService.completeStudentActivation(oldToken, '1234')
    ).rejects.toThrow(UnauthorizedException);

    // Activate with fresh token
    const studentCountBefore = await prisma.student.count({ where: { tenantId } });
    const activated = await portalService.completeStudentActivation(freshToken, '4321');
    expect(activated.student.id).toBe(studentId);
    expect(activated.token).toBeTruthy();
    expect(await prisma.student.count({ where: { tenantId } })).toBe(studentCountBefore);

    // Replay blocked
    await expect(
      portalService.completeStudentActivation(freshToken, '9999')
    ).rejects.toThrow(UnauthorizedException);

    // Student can now sign in via Mobile + PIN and resolves to original student ID
    const login = await portalService.loginWithPin({
      mobilePhone: phone,
      pinOrPassword: '4321',
    });
    expect(login.student?.id).toBe(studentId);

    // Student summary now reports ACTIVE + hasPortalPin: true
    const summary = await portalService.getLoginAccessSummary(tenantId, studentId);
    expect(summary.status).toBe('ACTIVE');
    expect(summary.hasPortalPin).toBe(true);

    // Audit records exist without leaking PIN or token
    const auditRows = await prisma.auditLog.findMany({
      where: { tenantId, resourceId: studentId },
    });
    const actions = auditRows.map((a) => a.action);
    expect(actions).toContain('STUDENT_ACTIVATION_INITIATED');
    expect(actions).toContain('STUDENT_ACTIVATION_COMPLETED');
    const serializedAudit = JSON.stringify(auditRows);
    expect(serializedAudit).not.toContain('4321');
    expect(serializedAudit).not.toContain(freshToken);
  });

  it('supports Owner-initiated PIN reset that revokes old sessions and updates PIN without exposing it', async () => {
    process.env.NODE_ENV = 'development';
    process.env.ALLOW_LOCAL_AUTH_DEBUG = 'true';
    process.env.API_BIND_HOST = '127.0.0.1';

    const resetInit = await portalService.initiateStudentActivationOrReset(
      tenantId,
      studentId,
      ownerUserId,
      'PIN_RESET'
    );
    expect(resetInit.purpose).toBe('PIN_RESET');
    expect(resetInit.devActivationToken).toBeTruthy();

    // Old portal sessions were revoked immediately
    const activeSessions = await prisma.studentPortalSession.count({
      where: { tenantId, studentId, revokedAt: null },
    });
    expect(activeSessions).toBe(0);

    // Complete PIN reset
    await portalService.completeStudentActivation(resetInit.devActivationToken!, '8765');

    // Old PIN fails, new PIN succeeds
    await expect(
      portalService.loginWithPin({ mobilePhone: phone, pinOrPassword: '4321' })
    ).rejects.toThrow(UnauthorizedException);
    const ok = await portalService.loginWithPin({ mobilePhone: phone, pinOrPassword: '8765' });
    expect(ok.student?.id).toBe(studentId);
  });

  it('enforces cross-tenant denial and blocks activation on Academy-linked students', async () => {
    await expect(
      portalService.getLoginAccessSummary(otherTenantId, studentId)
    ).rejects.toThrow(NotFoundException);

    await expect(
      portalService.initiateStudentActivationOrReset(
        otherTenantId,
        studentId,
        otherOwnerUserId,
        'ACTIVATE'
      )
    ).rejects.toThrow(NotFoundException);

    await expect(
      portalService.initiateStudentActivationOrReset(
        tenantId,
        academyStudentId,
        ownerUserId,
        'ACTIVATE'
      )
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects expired activation tokens', async () => {
    const expiredRaw = `sa_expired_${Date.now()}_0123456789abcdef`;
    await prisma.studentActivationToken.create({
      data: {
        tenantId,
        studentId,
        initiatedById: ownerUserId,
        purpose: 'ACTIVATE',
        tokenHash: crypto.hashToken(expiredRaw),
        expiresAt: new Date(Date.now() - 60_000),
        deliveryStatus: 'DELIVERY_NOT_CONFIGURED',
      },
    });
    await expect(
      portalService.completeStudentActivation(expiredRaw, '5555')
    ).rejects.toThrow(UnauthorizedException);
  });
});
