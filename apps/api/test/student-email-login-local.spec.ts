import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { prisma, UserRole, MemberStatus } from '@yogaos/database';
import { AuditService } from '../src/common/services/audit.service.js';
import { CryptoService } from '../src/common/services/crypto.service.js';
import { OnlineClassroomService } from '../src/modules/bookings/online-classroom.service.js';
import { StudentPortalService } from '../src/modules/students/student-portal.service.js';

describe('YogaOS: Student Email+Password Login & Local Dev Test Login Provisioning', () => {
  const audit = new AuditService();
  const crypto = new CryptoService();
  const onlineClassroom = new OnlineClassroomService(crypto);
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

  let tenantAId: string;
  let tenantBId: string;
  let orgASlug: string;
  let orgBSlug: string;
  let branchAId: string;
  let branchBId: string;
  let ownerAId: string;
  let studentAId: string;
  let studentBId: string;
  let noEmailStudentId: string;
  let sharedEmail: string;

  beforeAll(async () => {
    for (const k of ['NODE_ENV', 'ALLOW_LOCAL_AUTH_DEBUG', 'API_BIND_HOST']) {
      savedEnv[k] = process.env[k];
    }
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    orgASlug = `v2-eml-a-${suffix}`;
    orgBSlug = `v2-eml-b-${suffix}`;
    sharedEmail = `shared-${suffix}@student.test`;

    const [orgA, orgB] = await Promise.all([
      prisma.organization.create({
        data: { name: `Email Studio A ${suffix}`, slug: orgASlug, currency: 'INR', timezone: 'Asia/Kolkata' },
      }),
      prisma.organization.create({
        data: { name: `Email Studio B ${suffix}`, slug: orgBSlug, currency: 'INR', timezone: 'Asia/Kolkata' },
      }),
    ]);
    tenantAId = orgA.id;
    tenantBId = orgB.id;
    createdOrgIds.push(tenantAId, tenantBId);

    const ownerA = await prisma.user.create({
      data: { email: `ownera-${suffix}@eml.test`, fullName: 'Owner A', isEmailVerified: true },
    });
    ownerAId = ownerA.id;
    createdUserIds.push(ownerAId);

    await prisma.organizationMember.create({
      data: { tenantId: tenantAId, userId: ownerAId, role: UserRole.OWNER, status: MemberStatus.ACTIVE, allBranches: true },
    });

    const [bA, bB] = await Promise.all([
      prisma.branch.create({
        data: {
          tenantId: tenantAId,
          name: 'Branch A',
          slug: `eml-ba-${suffix}`,
          streetAddress: '1 St',
          city: 'Bengaluru',
          state: 'Karnataka',
          stateCode: '29',
          postalCode: '560038',
          phone: '+918077770001',
          email: `ba-${suffix}@eml.test`,
        },
      }),
      prisma.branch.create({
        data: {
          tenantId: tenantBId,
          name: 'Branch B',
          slug: `eml-bb-${suffix}`,
          streetAddress: '2 St',
          city: 'Bengaluru',
          state: 'Karnataka',
          stateCode: '29',
          postalCode: '560034',
          phone: '+918077770002',
          email: `bb-${suffix}@eml.test`,
        },
      }),
    ]);
    branchAId = bA.id;
    branchBId = bB.id;

    const [sA, sB, sNoEmail] = await Promise.all([
      prisma.student.create({
        data: {
          tenantId: tenantAId,
          homeBranchId: branchAId,
          fullName: 'Student A',
          mobilePhone: `+9199777${suffix.slice(0, 5)}1`,
          email: sharedEmail,
          status: 'ACTIVE',
          emergencyContactName: 'Parent',
          emergencyContactRelation: 'Parent',
          emergencyContactPhone: '+919900000011',
        },
      }),
      prisma.student.create({
        data: {
          tenantId: tenantBId,
          homeBranchId: branchBId,
          fullName: 'Student B',
          mobilePhone: `+9199777${suffix.slice(0, 5)}2`,
          email: sharedEmail,
          status: 'ACTIVE',
          emergencyContactName: 'Parent',
          emergencyContactRelation: 'Parent',
          emergencyContactPhone: '+919900000022',
        },
      }),
      prisma.student.create({
        data: {
          tenantId: tenantAId,
          homeBranchId: branchAId,
          fullName: 'No Email Student',
          mobilePhone: `+9199777${suffix.slice(0, 5)}3`,
          status: 'ACTIVE',
          emergencyContactName: 'Parent',
          emergencyContactRelation: 'Parent',
          emergencyContactPhone: '+919900000033',
        },
      }),
    ]);
    studentAId = sA.id;
    studentBId = sB.id;
    noEmailStudentId = sNoEmail.id;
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
      where: { slug: { startsWith: 'v2-eml-' } },
      select: { slug: true },
    });
    expect(leftovers).toEqual([]);
  });

  it('rejects local test login provisioning in production even when ALLOW_LOCAL_AUTH_DEBUG=true', async () => {
    process.env.NODE_ENV = 'production';
    process.env.ALLOW_LOCAL_AUTH_DEBUG = 'true';
    process.env.API_BIND_HOST = '127.0.0.1';

    await expect(
      portalService.provisionLocalTestStudentLogin(tenantAId, studentAId, ownerAId)
    ).rejects.toThrow(ForbiddenException);
  });

  it('requires valid email when student has none, then provisions Test@12345 hashed and preserves original Student ID', async () => {
    process.env.NODE_ENV = 'development';
    process.env.ALLOW_LOCAL_AUTH_DEBUG = 'true';
    process.env.API_BIND_HOST = '127.0.0.1';

    await expect(
      portalService.provisionLocalTestStudentLogin(tenantAId, noEmailStudentId, ownerAId)
    ).rejects.toThrow(BadRequestException);

    // Cross-tenant Owner cannot provision Student B
    await expect(
      portalService.provisionLocalTestStudentLogin(tenantAId, studentBId, ownerAId)
    ).rejects.toThrow(NotFoundException);

    const countBefore = await prisma.student.count({ where: { tenantId: tenantAId } });
    const provisioned = await portalService.provisionLocalTestStudentLogin(
      tenantAId,
      studentAId,
      ownerAId
    );
    expect(provisioned.status).toBe('ACTIVE');
    expect(provisioned.testPassword).toBe('Test@12345');
    expect(await prisma.student.count({ where: { tenantId: tenantAId } })).toBe(countBefore);

    // Stored hash is NOT plaintext
    const dbStudent = await prisma.student.findUniqueOrThrow({ where: { id: studentAId } });
    expect(dbStudent.portalPinHash).toBeTruthy();
    expect(dbStudent.portalPinHash).not.toBe('Test@12345');

    // Audit log does NOT expose password
    const auditRow = await prisma.auditLog.findFirst({
      where: { tenantId: tenantAId, action: 'STUDENT_LOCAL_TEST_LOGIN_PROVISIONED', resourceId: studentAId },
      orderBy: { createdAt: 'desc' },
    });
    expect(auditRow?.userId).toBe(ownerAId);
    expect(JSON.stringify(auditRow)).not.toContain('Test@12345');
  });

  it('handles duplicate email across orgs via studio selection, rejects wrong password, and resolves original studentId', async () => {
    // Studio B has no password for this email, so it is not named and Studio A opens directly
    const choice = await portalService.loginWithEmail({
      email: sharedEmail,
      password: 'Test@12345',
    });
    expect(choice).toMatchObject({ requiresStudioSelection: false, student: { id: studentAId } });
    expect(choice).not.toHaveProperty('studios');

    // Wrong password rejected for Studio A
    await expect(
      portalService.loginWithEmail({
        email: sharedEmail,
        password: 'WrongPassword!',
        studioSlug: orgASlug,
      })
    ).rejects.toThrow(UnauthorizedException);

    // Valid password succeeds and resolves original Student A
    const ok = await portalService.loginWithEmail({
      email: sharedEmail,
      password: 'Test@12345',
      studioSlug: orgASlug,
    });
    expect(ok.requiresStudioSelection).toBe(false);
    expect(ok.student?.id).toBe(studentAId);
    expect(ok.token).toBeTruthy();

    // Unknown email rejected
    await expect(
      portalService.loginWithEmail({
        email: 'nobody-exists@student.test',
        password: 'Test@12345',
      })
    ).rejects.toThrow(UnauthorizedException);

    // Studio B student has no password set yet -> rejected
    await expect(
      portalService.loginWithEmail({
        email: sharedEmail,
        password: 'Test@12345',
        studioSlug: orgBSlug,
      })
    ).rejects.toThrow(UnauthorizedException);
  });
});
