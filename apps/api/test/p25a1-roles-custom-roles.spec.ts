import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { ForbiddenException, ConflictException, NotFoundException, BadRequestException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { prisma, UserRole, MemberStatus } from '@yogaos/database';
import { Permissions, StudentPortalPermissions } from '@yogaos/permissions';
import { CryptoService } from '../src/common/services/crypto.service.js';
import { AuditService } from '../src/common/services/audit.service.js';
import { TenantContextService } from '../src/common/context/tenant-context.js';
import { AuthGuard } from '../src/common/guards/auth.guard.js';
import { RolesGuard } from '../src/common/guards/roles.guard.js';
import { RolesService } from '../src/modules/memberships/roles.service.js';
import { MembershipsService } from '../src/modules/memberships/memberships.service.js';
import { StudentsService } from '../src/modules/students/students.service.js';
import { StudentsController } from '../src/modules/students/students.controller.js';
import { InvoicesController } from '../src/modules/billing/invoices.controller.js';
import { PayrollController } from '../src/modules/payroll/payroll.controller.js';

function createMockExecutionContext(handler: Function, controllerClass: Function, token: string) {
  const request: any = {
    headers: {
      authorization: `Bearer ${token}`,
    },
    cookies: {},
  };

  return {
    request,
    context: {
      getHandler: () => handler,
      getClass: () => controllerClass,
      switchToHttp: () => ({
        getRequest: () => request,
      }),
    } as any,
  };
}

describe('P25a-1 Real DB Integration: Roles, Custom Tenant Roles, Guards & Isolation', () => {
  const crypto = new CryptoService();
  const audit = new AuditService();
  const tenantContext = new TenantContextService();
  const authGuard = new AuthGuard(crypto, tenantContext);
  const rolesGuard = new RolesGuard(new Reflector());
  const rolesService = new RolesService(audit);
  const membershipsService = new MembershipsService(crypto, audit);
  const studentsService = new StudentsService(crypto, audit);

  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];

  let tenantAId: string;
  let tenantBId: string;
  let branchAId: string;
  let ownerAUserId: string;
  let ownerAToken: string;
  let ownerBUserId: string;
  let accountantAUserId: string;
  let accountantAToken: string;
  let therapistAUserId: string;
  let therapistAToken: string;
  let studentAId: string;

  beforeAll(async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const orgA = await prisma.organization.create({
      data: {
        name: `Prana Shala A ${suffix}`,
        slug: `prana-a-${suffix}`,
        currency: 'INR',
        timezone: 'Asia/Kolkata',
      },
    });
    tenantAId = orgA.id;
    createdOrgIds.push(tenantAId);

    const branchA = await prisma.branch.create({
      data: {
        tenantId: tenantAId,
        name: 'Indiranagar Studio',
        slug: `indiranagar-${suffix}`,
        streetAddress: '100 Feet Road',
        city: 'Bengaluru',
        state: 'Karnataka',
        stateCode: '29',
        postalCode: '560038',
        phone: '+918040001111',
        email: `branch-${suffix}@yogaos-test.in`,
      },
    });
    branchAId = branchA.id;

    const orgB = await prisma.organization.create({
      data: {
        name: `Prana Shala B ${suffix}`,
        slug: `prana-b-${suffix}`,
        currency: 'INR',
        timezone: 'Asia/Kolkata',
      },
    });
    tenantBId = orgB.id;
    createdOrgIds.push(tenantBId);

    // Owner A
    const ownerA = await prisma.user.create({
      data: {
        email: `owner-a-${suffix}@yogaos-test.in`,
        fullName: 'Owner Alpha',
      },
    });
    ownerAUserId = ownerA.id;
    createdUserIds.push(ownerAUserId);
    await prisma.organizationMember.create({
      data: {
        tenantId: tenantAId,
        userId: ownerAUserId,
        role: UserRole.OWNER,
        status: MemberStatus.ACTIVE,
      },
    });
    ownerAToken = crypto.generateRandomToken();
    await prisma.session.create({
      data: {
          portal: 'MANAGEMENT',
        userId: ownerAUserId,
        tokenHash: crypto.hashToken(ownerAToken),
        activeTenantId: tenantAId,
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });

    // Owner B
    const ownerB = await prisma.user.create({
      data: {
        email: `owner-b-${suffix}@yogaos-test.in`,
        fullName: 'Owner Beta',
      },
    });
    ownerBUserId = ownerB.id;
    createdUserIds.push(ownerBUserId);
    await prisma.organizationMember.create({
      data: {
        tenantId: tenantBId,
        userId: ownerBUserId,
        role: UserRole.OWNER,
        status: MemberStatus.ACTIVE,
      },
    });

    // Accountant A
    const accountantMember = await membershipsService.provisionMember(tenantAId, ownerAUserId, {
      fullName: 'Accountant Alpha',
      email: `acct-a-${suffix}@yogaos-test.in`,
      password: 'Password123!',
      role: UserRole.ACCOUNTANT,
    });
    accountantAUserId = accountantMember.userId;
    createdUserIds.push(accountantAUserId);
    accountantAToken = crypto.generateRandomToken();
    await prisma.session.create({
      data: {
          portal: 'MANAGEMENT',
        userId: accountantAUserId,
        tokenHash: crypto.hashToken(accountantAToken),
        activeTenantId: tenantAId,
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });

    // Therapist A
    const therapistMember = await membershipsService.provisionMember(tenantAId, ownerAUserId, {
      fullName: 'Therapist Alpha',
      email: `therapist-a-${suffix}@yogaos-test.in`,
      password: 'Password123!',
      role: UserRole.THERAPIST,
    });
    therapistAUserId = therapistMember.userId;
    createdUserIds.push(therapistAUserId);
    therapistAToken = crypto.generateRandomToken();
    await prisma.session.create({
      data: {
          portal: 'MANAGEMENT',
        userId: therapistAUserId,
        tokenHash: crypto.hashToken(therapistAToken),
        activeTenantId: tenantAId,
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });

    // Student with encrypted health disclaimer
    const student = await studentsService.createStudent(
      tenantAId,
      {
        homeBranchId: branchAId,
        fullName: 'Meera Nair',
        mobilePhone: `+919900${Math.floor(100000 + Math.random() * 899999)}`,
        email: `meera-${suffix}@yogaos-test.in`,
        emergencyContactName: 'Ravi Nair',
        emergencyContactPhone: '+919900112233',
        emergencyContactRelation: 'Spouse',
        healthDisclaimer: {
          injurySummary: 'L4-L5 Lumbar Disc Bulge',
          healthNotes: 'Avoid deep forward folds and spinal compression.',
          hasPregnancyAlert: false,
          consentSigned: true,
        },
      },
      ownerAUserId
    );
    studentAId = student.id;
  });

  afterAll(async () => {
    await prisma.organization.deleteMany({
      where: { id: { in: createdOrgIds } },
    });
    await prisma.user.deleteMany({
      where: { id: { in: createdUserIds } },
    });
  });

  describe('1. Staff Enum & SuperAdmin / Student Separation', () => {
    it('supports THERAPIST and ACCOUNTANT in UserRole while keeping STUDENT & SUPER_ADMIN out', async () => {
      expect(Object.values(UserRole)).toEqual(
        expect.arrayContaining(['OWNER', 'MANAGER', 'INSTRUCTOR', 'RECEPTIONIST', 'THERAPIST', 'ACCOUNTANT'])
      );
      expect((UserRole as any).STUDENT).toBeUndefined();
      expect((UserRole as any).SUPER_ADMIN).toBeUndefined();

      const ownerRecord = await prisma.user.findUnique({ where: { id: ownerAUserId } });
      expect(ownerRecord?.isSuperAdmin).toBe(false);

      // Portal permissions remain distinct from staff permissions
      expect(Object.values(Permissions)).not.toContain(
        StudentPortalPermissions.PORTAL_SELF_PROFILE_READ
      );
    });
  });

  describe('2. Custom Tenant Roles, Privilege Escalation & OWNER Immutability', () => {
    it('allows OWNER to create/update custom roles and blocks privilege escalation & OWNER targeting', async () => {
      const ownerPerms = Object.values(Permissions);

      const juniorAccountantRole = await rolesService.createRole(tenantAId, ownerAUserId, ownerPerms, {
        name: 'Billing Desk Associate',
        description: 'View invoices & record payments without payroll',
        baseRole: 'RECEPTIONIST',
        permissions: [Permissions.STAFF_VIEW, Permissions.BILLING_RECORD_PAYMENT],
      });

      expect(juniorAccountantRole.slug).toBe('billing-desk-associate');
      expect(juniorAccountantRole.permissions).toEqual([
        Permissions.STAFF_VIEW,
        Permissions.BILLING_RECORD_PAYMENT,
      ]);

      // Duplicate slug blocked (409)
      await expect(
        rolesService.createRole(tenantAId, ownerAUserId, ownerPerms, {
          name: 'Billing Desk Associate',
          baseRole: 'RECEPTIONIST',
          permissions: [Permissions.STAFF_VIEW],
        })
      ).rejects.toThrow(ConflictException);

      // Reserved slug blocked (400)
      await expect(
        rolesService.createRole(tenantAId, ownerAUserId, ownerPerms, {
          name: 'Owner Clone',
          slug: 'owner',
          baseRole: 'MANAGER',
          permissions: [Permissions.STAFF_VIEW],
        })
      ).rejects.toThrow(BadRequestException);

      // OWNER baseRole blocked
      await expect(
        rolesService.createRole(tenantAId, ownerAUserId, ownerPerms, {
          name: 'Super Desk',
          baseRole: 'OWNER' as any,
          permissions: [Permissions.STAFF_VIEW],
        })
      ).rejects.toThrow(ForbiddenException);

      // Privilege escalation blocked: caller without ORG_MANAGE / BILLING_ISSUE_REFUND cannot grant them
      const limitedCallerPerms = [Permissions.ROLES_MANAGE, Permissions.STAFF_VIEW];
      await expect(
        rolesService.createRole(tenantAId, ownerAUserId, limitedCallerPerms, {
          name: 'Escalated Role',
          baseRole: 'RECEPTIONIST',
          permissions: [Permissions.STAFF_VIEW, Permissions.BILLING_ISSUE_REFUND],
        })
      ).rejects.toThrow(ForbiddenException);

      // Privilege escalation on update blocked too
      await expect(
        rolesService.updateRole(tenantAId, juniorAccountantRole.id, ownerAUserId, limitedCallerPerms, {
          permissions: [Permissions.STAFF_VIEW, Permissions.ORG_MANAGE],
        })
      ).rejects.toThrow(ForbiddenException);

      // ACCOUNTANT custom roles cannot gain health or therapy permissions
      await expect(
        rolesService.createRole(tenantAId, ownerAUserId, ownerPerms, {
          name: 'Accountant Plus Health',
          baseRole: 'ACCOUNTANT',
          permissions: [Permissions.STAFF_VIEW, Permissions.STUDENT_HEALTH_VIEW],
        })
      ).rejects.toThrow(ForbiddenException);

      await rolesService.deleteRole(tenantAId, juniorAccountantRole.id, ownerAUserId);
    });
  });

  describe('3. Last-OWNER Invariant & Member Custom Role Assignment', () => {
    it('prevents demoting, suspending, or removing the last active OWNER (409 Conflict)', async () => {
      const members = await membershipsService.getMembers(tenantAId);
      const ownerMembership = members.find((m) => m.userId === ownerAUserId)!;

      // Demoting sole active OWNER throws 409 Conflict
      await expect(
        membershipsService.updateMemberStatus(tenantAId, ownerMembership.id, ownerAUserId, {
          role: UserRole.MANAGER,
        })
      ).rejects.toThrow(ConflictException);

      // Removing another user when sole active OWNER (if another caller tried to remove Owner)
      await expect(
        membershipsService.removeMember(tenantAId, ownerMembership.id, accountantAUserId)
      ).rejects.toThrow(ConflictException);

      // Binding OWNER to customRoleId rejected
      const tempRole = await rolesService.createRole(
        tenantAId,
        ownerAUserId,
        Object.values(Permissions),
        {
          name: 'Operations Lead',
          baseRole: 'MANAGER',
          permissions: [Permissions.STAFF_VIEW, Permissions.STAFF_INVITE],
        }
      );

      await expect(
        membershipsService.provisionMember(tenantAId, ownerAUserId, {
          fullName: 'Bad Owner Bind',
          email: `bad-owner-${Date.now()}@yogaos-test.in`,
          password: 'Password123!',
          role: UserRole.OWNER,
          customRoleId: tempRole.id,
        })
      ).rejects.toThrow(BadRequestException);

      // Add second OWNER -> now one OWNER can be demoted leaving 1 active OWNER!
      const secondOwner = await membershipsService.provisionMember(tenantAId, ownerAUserId, {
        fullName: 'Second Owner',
        email: `second-owner-${Date.now()}@yogaos-test.in`,
        password: 'Password123!',
        role: UserRole.OWNER,
      });
      createdUserIds.push(secondOwner.userId);

      // Now secondOwner CAN be demoted safely (because ownerA remains)
      await membershipsService.updateMemberStatus(tenantAId, secondOwner.id, ownerAUserId, {
        role: UserRole.MANAGER,
      });

      // And ownerA STILL cannot be demoted now that they are once again last active OWNER
      await expect(
        membershipsService.updateMemberStatus(tenantAId, ownerMembership.id, ownerAUserId, {
          role: UserRole.MANAGER,
        })
      ).rejects.toThrow(ConflictException);

      await rolesService.deleteRole(tenantAId, tempRole.id, ownerAUserId);
    });
  });

  describe('4. Immediate (0s Delay) Propagation in AuthGuard + RolesGuard', () => {
    it('reflects TenantRole permission updates on the very next request using the same session token', async () => {
      const ownerPerms = Object.values(Permissions);
      const customRole = await rolesService.createRole(tenantAId, ownerAUserId, ownerPerms, {
        name: 'Dynamic Auditor',
        baseRole: 'RECEPTIONIST',
        permissions: [Permissions.STAFF_VIEW, Permissions.BOOKING_CREATE],
      });

      const staffMember = await membershipsService.provisionMember(
        tenantAId,
        ownerAUserId,
        {
          fullName: 'Dynamic Staff',
          email: `dynamic-${Date.now()}@yogaos-test.in`,
          password: 'Password123!',
          role: UserRole.RECEPTIONIST,
          customRoleId: customRole.id,
        },
        {},
        ownerPerms
      );
      createdUserIds.push(staffMember.userId);

      const staffToken = crypto.generateRandomToken();
      await prisma.session.create({
        data: {
          portal: 'MANAGEMENT',
          userId: staffMember.userId,
          tokenHash: crypto.hashToken(staffToken),
          activeTenantId: tenantAId,
          expiresAt: new Date(Date.now() + 3600_000),
        },
      });

      // Request #1: lacks BILLING_VIEW_FINANCIALS -> RolesGuard denies access to InvoicesController.list
      const req1 = createMockExecutionContext(
        InvoicesController.prototype.list,
        InvoicesController,
        staffToken
      );
      await expect(authGuard.canActivate(req1.context)).resolves.toBe(true);
      expect(() => rolesGuard.canActivate(req1.context)).toThrow(ForbiddenException);

      // Update custom role to grant BILLING_VIEW_FINANCIALS
      await rolesService.updateRole(tenantAId, customRole.id, ownerAUserId, ownerPerms, {
        permissions: [
          Permissions.STAFF_VIEW,
          Permissions.BOOKING_CREATE,
          Permissions.BILLING_VIEW_FINANCIALS,
        ],
      });

      // Request #2 (same session token, 0s later): AuthGuard reloads fresh DB customRole -> allowed!
      const req2 = createMockExecutionContext(
        InvoicesController.prototype.list,
        InvoicesController,
        staffToken
      );
      await expect(authGuard.canActivate(req2.context)).resolves.toBe(true);
      expect(rolesGuard.canActivate(req2.context)).toBe(true);

      // Revoke permission immediately -> Request #3 denied!
      await rolesService.updateRole(tenantAId, customRole.id, ownerAUserId, ownerPerms, {
        permissions: [Permissions.STAFF_VIEW],
      });

      const req3 = createMockExecutionContext(
        InvoicesController.prototype.list,
        InvoicesController,
        staffToken
      );
      await expect(authGuard.canActivate(req3.context)).resolves.toBe(true);
      expect(() => rolesGuard.canActivate(req3.context)).toThrow(ForbiddenException);

      // Role cannot be deleted while assigned -> remove member assignment first, then delete
      await expect(rolesService.deleteRole(tenantAId, customRole.id, ownerAUserId)).rejects.toThrow(
        ConflictException
      );

      await membershipsService.updateMemberStatus(tenantAId, staffMember.id, ownerAUserId, {
        customRoleId: null,
      });
      await rolesService.deleteRole(tenantAId, customRole.id, ownerAUserId);
    });
  });

  describe('5. ACCOUNTANT Privacy & THERAPIST RBAC', () => {
    it('strips health flags & encrypted disclaimers for ACCOUNTANT and allows THERAPIST clinical access', async () => {
      // ACCOUNTANT student list omits hasHealthAlert and cautionBadge
      const acctList = await studentsService.getStudents(
        tenantAId,
        { page: 1, limit: 20 },
        { role: UserRole.ACCOUNTANT }
      );
      const acctStudentSummary = acctList.students.find((s) => s.id === studentAId)!;
      expect(acctStudentSummary.fullName).toBe('Meera Nair');
      expect(acctStudentSummary.hasHealthAlert).toBeUndefined();
      expect(acctStudentSummary.cautionBadge).toBeUndefined();

      // ACCOUNTANT student detail omits health flags and returns healthDisclaimer = null
      const acctDetail = await studentsService.getStudent(
        tenantAId,
        studentAId,
        UserRole.ACCOUNTANT,
        accountantAUserId
      );
      expect(acctDetail.hasHealthAlert).toBeUndefined();
      expect(acctDetail.cautionBadge).toBeUndefined();
      expect(acctDetail.healthDisclaimer).toBeNull();

      // THERAPIST decrypts health disclaimer
      const therapistDetail = await studentsService.getStudent(
        tenantAId,
        studentAId,
        UserRole.THERAPIST,
        therapistAUserId
      );
      expect(therapistDetail.hasHealthAlert).toBe(true);
      expect(therapistDetail.healthDisclaimer?.injurySummary).toBe('L4-L5 Lumbar Disc Bulge');
      expect(therapistDetail.healthDisclaimer?.healthNotes).toBe(
        'Avoid deep forward folds and spinal compression.'
      );
    });

    it('enforces guard metadata cleanly for ACCOUNTANT and THERAPIST on Students, Billing & Payroll routes', async () => {
      // ACCOUNTANT allowed on billing invoices & payroll overview/payouts, denied on health update & refunds
      const acctBilling = createMockExecutionContext(
        InvoicesController.prototype.list,
        InvoicesController,
        accountantAToken
      );
      await authGuard.canActivate(acctBilling.context);
      expect(rolesGuard.canActivate(acctBilling.context)).toBe(true);

      const acctPayroll = createMockExecutionContext(
        PayrollController.prototype.createTeacherPayout,
        PayrollController,
        accountantAToken
      );
      await authGuard.canActivate(acctPayroll.context);
      expect(rolesGuard.canActivate(acctPayroll.context)).toBe(true);

      const acctHealthWrite = createMockExecutionContext(
        StudentsController.prototype.updateHealth,
        StudentsController,
        accountantAToken
      );
      await authGuard.canActivate(acctHealthWrite.context);
      expect(() => rolesGuard.canActivate(acctHealthWrite.context)).toThrow(ForbiddenException);

      const acctInvoiceVoid = createMockExecutionContext(
        InvoicesController.prototype.void,
        InvoicesController,
        accountantAToken
      );
      await authGuard.canActivate(acctInvoiceVoid.context);
      expect(() => rolesGuard.canActivate(acctInvoiceVoid.context)).toThrow(ForbiddenException);

      // THERAPIST allowed on health update & my-payouts, denied on billing invoices & payroll manage
      const therapistHealth = createMockExecutionContext(
        StudentsController.prototype.updateHealth,
        StudentsController,
        therapistAToken
      );
      await authGuard.canActivate(therapistHealth.context);
      expect(rolesGuard.canActivate(therapistHealth.context)).toBe(true);

      const therapistPayouts = createMockExecutionContext(
        PayrollController.prototype.getMyPayouts,
        PayrollController,
        therapistAToken
      );
      await authGuard.canActivate(therapistPayouts.context);
      expect(rolesGuard.canActivate(therapistPayouts.context)).toBe(true);

      const therapistBilling = createMockExecutionContext(
        InvoicesController.prototype.list,
        InvoicesController,
        therapistAToken
      );
      await authGuard.canActivate(therapistBilling.context);
      expect(() => rolesGuard.canActivate(therapistBilling.context)).toThrow(ForbiddenException);
    });
  });

  describe('6. Cross-Tenant Isolation for TenantRole', () => {
    it('prevents Tenant A from reading, modifying, deleting, or assigning Tenant B custom roles', async () => {
      const roleInB = await rolesService.createRole(
        tenantBId,
        ownerBUserId,
        Object.values(Permissions),
        {
          name: 'Studio B Lead',
          baseRole: 'MANAGER',
          permissions: [Permissions.STAFF_VIEW, Permissions.STAFF_INVITE],
        }
      );

      // Read/Update/Delete across tenants -> 404
      await expect(rolesService.getRole(tenantAId, roleInB.id)).rejects.toThrow(NotFoundException);
      await expect(
        rolesService.updateRole(tenantAId, roleInB.id, ownerAUserId, Object.values(Permissions), {
          name: 'Hijacked',
        })
      ).rejects.toThrow(NotFoundException);
      await expect(
        rolesService.deleteRole(tenantAId, roleInB.id, ownerAUserId)
      ).rejects.toThrow(NotFoundException);

      // Assigning Tenant B customRoleId when provisioning into Tenant A -> 404
      await expect(
        membershipsService.provisionMember(tenantAId, ownerAUserId, {
          fullName: 'Cross Tenant Test',
          email: `cross-tenant-${Date.now()}@yogaos-test.in`,
          password: 'Password123!',
          role: UserRole.MANAGER,
          customRoleId: roleInB.id,
        })
      ).rejects.toThrow(NotFoundException);
    });
  });
});
