import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { ForbiddenException, BadRequestException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { prisma, Prisma, UserRole, MemberStatus } from '@yogaos/database';
import { CryptoService } from '../src/common/services/crypto.service.js';
import { AuditService } from '../src/common/services/audit.service.js';
import { TenantContextService } from '../src/common/context/tenant-context.js';
import { AuthGuard } from '../src/common/guards/auth.guard.js';
import { BranchScopeGuard } from '../src/common/guards/branch-scope.guard.js';
import { MembershipsService } from '../src/modules/memberships/memberships.service.js';
import { BranchesService } from '../src/modules/branches/branches.service.js';
import { BranchesController } from '../src/modules/branches/branches.controller.js';
import { RoomsService } from '../src/modules/rooms/rooms.service.js';
import { StudentsService } from '../src/modules/students/students.service.js';
import { LeadsService } from '../src/modules/leads/leads.service.js';

function createHttpContext(handler: Function, controllerClass: Function, token: string, opts?: { query?: any; body?: any; params?: any }) {
  const request: any = {
    headers: { authorization: `Bearer ${token}` },
    cookies: {},
    query: opts?.query ?? {},
    body: opts?.body ?? {},
    params: opts?.params ?? {},
  };
  return {
    request,
    context: {
      getHandler: () => handler,
      getClass: () => controllerClass,
      switchToHttp: () => ({ getRequest: () => request }),
    } as any,
  };
}

describe('P25a-2 Branch Scoping: Migration Backfill, Audit, Memberships & Batch 1 Isolation', () => {
  const crypto = new CryptoService();
  const audit = new AuditService();
  const tenantContext = new TenantContextService();
  const authGuard = new AuthGuard(crypto, tenantContext);
  const branchScopeGuard = new BranchScopeGuard(new Reflector());
  const membershipsService = new MembershipsService(crypto, audit);
  const branchesService = new BranchesService(audit);
  const roomsService = new RoomsService(audit);
  const studentsService = new StudentsService(crypto, audit);
  const leadsService = new LeadsService(audit);

  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];

  let tenantAId: string;
  let tenantBId: string;
  let branchAId: string;
  let branchBId: string;
  let branchTenantBId: string;
  let ownerAUserId: string;
  let managerAOnlyUserId: string;
  let managerAOnlyToken: string;
  let recepAOnlyUserId: string;
  let roomAId: string;
  let roomBId: string;
  let studentAId: string;
  let studentBId: string;
  let leadAId: string;
  let leadBId: string;
  let leadOrgWideId: string;

  beforeAll(async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const orgA = await prisma.organization.create({
      data: { name: `Ananda A ${suffix}`, slug: `ananda-a-${suffix}` },
    });
    const orgB = await prisma.organization.create({
      data: { name: `Ananda B ${suffix}`, slug: `ananda-b-${suffix}` },
    });
    tenantAId = orgA.id;
    tenantBId = orgB.id;
    createdOrgIds.push(tenantAId, tenantBId);

    const [bA, bB, bTenantB] = await Promise.all([
      prisma.branch.create({
        data: {
          tenantId: tenantAId,
          name: 'Branch Alpha',
          slug: `branch-alpha-${suffix}`,
          streetAddress: '10 MG Road',
          city: 'Bengaluru',
          state: 'Karnataka',
          stateCode: '29',
          postalCode: '560001',
          phone: '+918011110001',
          email: `alpha-${suffix}@yogaos-test.in`,
        },
      }),
      prisma.branch.create({
        data: {
          tenantId: tenantAId,
          name: 'Branch Beta',
          slug: `branch-beta-${suffix}`,
          streetAddress: '20 Indiranagar',
          city: 'Bengaluru',
          state: 'Karnataka',
          stateCode: '29',
          postalCode: '560038',
          phone: '+918011110002',
          email: `beta-${suffix}@yogaos-test.in`,
        },
      }),
      prisma.branch.create({
        data: {
          tenantId: tenantBId,
          name: 'Tenant B Branch',
          slug: `tenantb-branch-${suffix}`,
          streetAddress: '50 Bandra West',
          city: 'Mumbai',
          state: 'Maharashtra',
          stateCode: '27',
          postalCode: '400050',
          phone: '+912211110003',
          email: `tb-${suffix}@yogaos-test.in`,
        },
      }),
    ]);

    branchAId = bA.id;
    branchBId = bB.id;
    branchTenantBId = bTenantB.id;

    const ownerA = await prisma.user.create({
      data: { email: `owner-${suffix}@yogaos-test.in`, fullName: 'Studio Owner' },
    });
    ownerAUserId = ownerA.id;
    createdUserIds.push(ownerAUserId);
    await prisma.organizationMember.create({
      data: {
        tenantId: tenantAId,
        userId: ownerAUserId,
        role: UserRole.OWNER,
        status: MemberStatus.ACTIVE,
        allBranches: true,
      },
    });

    // Manager scoped ONLY to Branch A
    const mgrA = await membershipsService.provisionMember(tenantAId, ownerAUserId, {
      fullName: 'Manager Alpha Only',
      email: `mgr-a-${suffix}@yogaos-test.in`,
      password: 'Password123!',
      role: UserRole.MANAGER,
      allBranches: false,
      allowedBranchIds: [branchAId],
    });
    managerAOnlyUserId = mgrA.userId;
    createdUserIds.push(managerAOnlyUserId);
    managerAOnlyToken = crypto.generateRandomToken();
    await prisma.session.create({
      data: {
          portal: 'MANAGEMENT',
        userId: managerAOnlyUserId,
        tokenHash: crypto.hashToken(managerAOnlyToken),
        activeTenantId: tenantAId,
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });

    // Receptionist scoped ONLY to Branch A
    const recepA = await membershipsService.provisionMember(tenantAId, ownerAUserId, {
      fullName: 'Receptionist Alpha Only',
      email: `recep-a-${suffix}@yogaos-test.in`,
      password: 'Password123!',
      role: UserRole.RECEPTIONIST,
      allBranches: false,
      allowedBranchIds: [branchAId],
    });
    recepAOnlyUserId = recepA.userId;
    createdUserIds.push(recepAOnlyUserId);

    // Seed Rooms in Branch A and Branch B
    const rA = await roomsService.createRoom(
      tenantAId,
      { branchId: branchAId, name: 'Surya Hall A', maxMatCapacity: 20 },
      ownerAUserId
    );
    const rB = await roomsService.createRoom(
      tenantAId,
      { branchId: branchBId, name: 'Chandra Hall B', maxMatCapacity: 25 },
      ownerAUserId
    );
    roomAId = rA.id;
    roomBId = rB.id;

    // Seed Students in Branch A and Branch B
    const sA = await studentsService.createStudent(
      tenantAId,
      {
        homeBranchId: branchAId,
        fullName: 'Asha Branch A',
        mobilePhone: `+919810${Math.floor(100000 + Math.random() * 899999)}`,
        emergencyContactName: 'Parent A',
        emergencyContactPhone: '+919810000001',
        emergencyContactRelation: 'Parent',
      },
      ownerAUserId
    );
    const sB = await studentsService.createStudent(
      tenantAId,
      {
        homeBranchId: branchBId,
        fullName: 'Bala Branch B',
        mobilePhone: `+919820${Math.floor(100000 + Math.random() * 899999)}`,
        emergencyContactName: 'Parent B',
        emergencyContactPhone: '+919820000002',
        emergencyContactRelation: 'Parent',
      },
      ownerAUserId
    );
    studentAId = sA.id;
    studentBId = sB.id;

    // Seed Leads in Branch A, Branch B, and Org-Wide (branchId = null)
    const lA = await leadsService.createLead(
      tenantAId,
      { branchId: branchAId, fullName: 'Lead Alpha', phone: '+919700000001', source: 'WALK_IN' },
      ownerAUserId
    );
    const lB = await leadsService.createLead(
      tenantAId,
      { branchId: branchBId, fullName: 'Lead Beta', phone: '+919700000002', source: 'WEBSITE' },
      ownerAUserId
    );
    const lOrg = await leadsService.createLead(
      tenantAId,
      { branchId: null, fullName: 'Lead OrgWide', phone: '+919700000003', source: 'REFERRAL' },
      ownerAUserId
    );
    leadAId = lA.id;
    leadBId = lB.id;
    leadOrgWideId = lOrg.id;

    // Org-wide audit log (branchId = null)
    await audit.log({
      tenantId: tenantAId,
      branchId: null,
      userId: ownerAUserId,
      action: 'ORG_SETTINGS_UPDATED',
      resourceType: 'Organization',
      resourceId: tenantAId,
    });
  });

  afterAll(async () => {
    await prisma.organization.deleteMany({ where: { id: { in: createdOrgIds } } });
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  });

  it('1. Backfills legacy OrganizationMember.branchScope JSON accurately and ignores poisoned cross-tenant IDs', async () => {
    const suffix = Date.now().toString(36);
    const users = await Promise.all([
      prisma.user.create({ data: { email: `bf-null-${suffix}@yogaos-test.in`, fullName: 'BF Null' } }),
      prisma.user.create({ data: { email: `bf-empty-${suffix}@yogaos-test.in`, fullName: 'BF Empty' } }),
      prisma.user.create({ data: { email: `bf-valid-${suffix}@yogaos-test.in`, fullName: 'BF Valid' } }),
      prisma.user.create({ data: { email: `bf-poison-${suffix}@yogaos-test.in`, fullName: 'BF Poison' } }),
      prisma.user.create({ data: { email: `bf-owner-${suffix}@yogaos-test.in`, fullName: 'BF Owner' } }),
    ]);
    createdUserIds.push(...users.map((u) => u.id));

    const [mNull, mEmpty, mValid, mPoison, mOwner] = await Promise.all([
      prisma.organizationMember.create({
        data: { tenantId: tenantAId, userId: users[0].id, role: UserRole.INSTRUCTOR, branchScope: Prisma.JsonNull, allBranches: true },
      }),
      prisma.organizationMember.create({
        data: { tenantId: tenantAId, userId: users[1].id, role: UserRole.RECEPTIONIST, branchScope: [], allBranches: true },
      }),
      prisma.organizationMember.create({
        data: {
          tenantId: tenantAId,
          userId: users[2].id,
          role: UserRole.MANAGER,
          branchScope: [branchAId, branchTenantBId], // includes mixed valid + poisoned cross-tenant ID
          allBranches: true,
        },
      }),
      prisma.organizationMember.create({
        data: {
          tenantId: tenantAId,
          userId: users[3].id,
          role: UserRole.RECEPTIONIST,
          branchScope: [branchTenantBId], // ONLY cross-tenant branch ID
          allBranches: true,
        },
      }),
      prisma.organizationMember.create({
        data: {
          tenantId: tenantAId,
          userId: users[4].id,
          role: UserRole.OWNER,
          branchScope: [branchAId],
          allBranches: true,
        },
      }),
    ]);

    const targetIds = [mNull.id, mEmpty.id, mValid.id, mPoison.id, mOwner.id];

    // Execute the exact P25a-2 backfill logic against those fixture rows
    await prisma.$executeRaw`
      WITH valid_scope AS (
        SELECT DISTINCT
          m."id" AS "memberId",
          b."id" AS "branchId"
        FROM "OrganizationMember" m
        CROSS JOIN LATERAL jsonb_array_elements_text(
          CASE
            WHEN m."branchScope" IS NOT NULL
              AND jsonb_typeof(m."branchScope"::jsonb) = 'array'
              AND jsonb_array_length(m."branchScope"::jsonb) > 0
            THEN m."branchScope"::jsonb
            ELSE '[]'::jsonb
          END
        ) AS elem(val)
        INNER JOIN "Branch" b
          ON b."id" = elem.val
          AND b."tenantId" = m."tenantId"
          AND b."deletedAt" IS NULL
        WHERE m."role" <> 'OWNER'
          AND m."id" IN (${Prisma.join(targetIds)})
      )
      INSERT INTO "OrganizationMemberBranch" ("id", "memberId", "branchId", "createdAt")
      SELECT
        gen_random_uuid()::text,
        vs."memberId",
        vs."branchId",
        CURRENT_TIMESTAMP
      FROM valid_scope vs
      ON CONFLICT ("memberId", "branchId") DO NOTHING
    `;

    await prisma.$executeRaw`
      UPDATE "OrganizationMember" m
      SET "allBranches" = false
      WHERE m."id" IN (${Prisma.join(targetIds)})
        AND EXISTS (SELECT 1 FROM "OrganizationMemberBranch" omb WHERE omb."memberId" = m."id")
    `;

    const refreshed = await prisma.organizationMember.findMany({
      where: { id: { in: targetIds } },
      include: { branchAccesses: true },
    });

    const byId = new Map(refreshed.map((m) => [m.id, m]));
    expect(byId.get(mNull.id)?.allBranches).toBe(true);
    expect(byId.get(mNull.id)?.branchAccesses).toHaveLength(0);

    expect(byId.get(mEmpty.id)?.allBranches).toBe(true);
    expect(byId.get(mEmpty.id)?.branchAccesses).toHaveLength(0);

    // Mixed valid + poisoned: ONLY branchAId was inserted, poisoned Tenant B ID ignored, allBranches = false
    expect(byId.get(mValid.id)?.allBranches).toBe(false);
    expect(byId.get(mValid.id)?.branchAccesses.map((b) => b.branchId)).toEqual([branchAId]);

    // Purely poisoned cross-tenant ID: 0 rows inserted, keeps default allBranches = true
    expect(byId.get(mPoison.id)?.allBranches).toBe(true);
    expect(byId.get(mPoison.id)?.branchAccesses).toHaveLength(0);

    // OWNER untouched
    expect(byId.get(mOwner.id)?.allBranches).toBe(true);
    expect(byId.get(mOwner.id)?.branchAccesses).toHaveLength(0);
  });

  it('2. MembershipsService enforces OWNER allBranches, branch existence, derived branchScope & no branch escalation', async () => {
    // OWNER cannot have allBranches = false
    await expect(
      membershipsService.provisionMember(tenantAId, ownerAUserId, {
        fullName: 'Bad Owner Scope',
        email: `bad-owner-scope-${Date.now()}@yogaos-test.in`,
        password: 'Password123!',
        role: UserRole.OWNER,
        allBranches: false,
        allowedBranchIds: [branchAId],
      })
    ).rejects.toThrow(BadRequestException);

    // Non-owner with allBranches = false and empty allowedBranchIds rejected
    await expect(
      membershipsService.provisionMember(tenantAId, ownerAUserId, {
        fullName: 'Empty Scope',
        email: `empty-scope-${Date.now()}@yogaos-test.in`,
        password: 'Password123!',
        role: UserRole.RECEPTIONIST,
        allBranches: false,
        allowedBranchIds: [],
      })
    ).rejects.toThrow(BadRequestException);

    // Cross-tenant branch ID rejected
    await expect(
      membershipsService.provisionMember(tenantAId, ownerAUserId, {
        fullName: 'Cross Tenant Branch',
        email: `xt-branch-${Date.now()}@yogaos-test.in`,
        password: 'Password123!',
        role: UserRole.RECEPTIONIST,
        allBranches: false,
        allowedBranchIds: [branchTenantBId],
      })
    ).rejects.toThrow(ForbiddenException);

    // Branch A scoped caller cannot grant allBranches=true or Branch B access
    const branchAScope = { allBranches: false, allowedBranchIds: [branchAId] };
    await expect(
      membershipsService.inviteMember(
        tenantAId,
        managerAOnlyUserId,
        { email: `esc1-${Date.now()}@yogaos-test.in`, role: UserRole.RECEPTIONIST, allBranches: true },
        {},
        undefined,
        branchAScope
      )
    ).rejects.toThrow(ForbiddenException);

    await expect(
      membershipsService.inviteMember(
        tenantAId,
        managerAOnlyUserId,
        {
          email: `esc2-${Date.now()}@yogaos-test.in`,
          role: UserRole.RECEPTIONIST,
          allBranches: false,
          allowedBranchIds: [branchBId],
        },
        {},
        undefined,
        branchAScope
      )
    ).rejects.toThrow(ForbiddenException);

    // Derived legacy branchScope compatibility field matches OrganizationMemberBranch
    const members = await membershipsService.getMembers(tenantAId);
    const mgrSummary = members.find((m) => m.userId === managerAOnlyUserId)!;
    expect(mgrSummary.allBranches).toBe(false);
    expect(mgrSummary.allowedBranchIds).toEqual([branchAId]);
    expect(mgrSummary.branchScope).toEqual([branchAId]);
  });

  it('3. AuthGuard + BranchScopeGuard + audit:view exclude other branches and org-wide logs', async () => {
    // HTTP guard check: Branch A manager gets Branch A scope via AuthGuard and is rejected on ?branchId=branchB by BranchScopeGuard
    const allowedReq = createHttpContext(
      BranchesController.prototype.list,
      BranchesController,
      managerAOnlyToken,
      { query: { branchId: branchAId } }
    );
    await expect(authGuard.canActivate(allowedReq.context)).resolves.toBe(true);
    expect(allowedReq.request.user.allBranches).toBe(false);
    expect(allowedReq.request.user.allowedBranchIds).toEqual([branchAId]);
    expect(branchScopeGuard.canActivate(allowedReq.context)).toBe(true);

    const blockedReq = createHttpContext(
      BranchesController.prototype.list,
      BranchesController,
      managerAOnlyToken,
      { query: { branchId: branchBId } }
    );
    await authGuard.canActivate(blockedReq.context);
    expect(() => branchScopeGuard.canActivate(blockedReq.context)).toThrow(ForbiddenException);

    // Branch A manager calling createBranch (@RequireAllBranches) gets 403
    const createBranchReq = createHttpContext(
      BranchesController.prototype.create,
      BranchesController,
      managerAOnlyToken
    );
    await authGuard.canActivate(createBranchReq.context);
    expect(() => branchScopeGuard.canActivate(createBranchReq.context)).toThrow(ForbiddenException);

    // audit:view filtering: Branch A manager sees Branch A logs only (no Branch B, no branchId=null org-wide logs)
    const scopedAudit = await audit.queryLogs(
      tenantAId,
      { page: 1, limit: 100 },
      { allBranches: false, allowedBranchIds: [branchAId] }
    );
    expect(scopedAudit.logs.length).toBeGreaterThan(0);
    expect(scopedAudit.logs.every((l) => l.branchId === branchAId)).toBe(true);

    // Explicit query for Branch B rejected (403)
    await expect(
      audit.queryLogs(
        tenantAId,
        { branchId: branchBId, page: 1, limit: 50 },
        { allBranches: false, allowedBranchIds: [branchAId] }
      )
    ).rejects.toThrow(ForbiddenException);

    // All-branch caller sees org-wide + Branch A + Branch B logs
    const fullAudit = await audit.queryLogs(
      tenantAId,
      { page: 1, limit: 100 },
      { allBranches: true, allowedBranchIds: [] }
    );
    expect(fullAudit.logs.some((l) => l.branchId === null)).toBe(true);
    expect(fullAudit.logs.some((l) => l.branchId === branchBId)).toBe(true);
  });

  it('4. Batch 1 Isolation: branches, rooms, students & leads strictly isolate Branch B from Branch A staff', async () => {
    const scopeA = { allBranches: false, allowedBranchIds: [branchAId] };

    // Branches: Branch B omitted from list, 403 on direct get/update or create
    const visibleBranches = await branchesService.getBranches(tenantAId, scopeA);
    expect(visibleBranches.map((b) => b.id)).toEqual([branchAId]);
    await expect(branchesService.getBranch(tenantAId, branchBId, scopeA)).rejects.toThrow(
      ForbiddenException
    );
    await expect(
      branchesService.updateBranch(tenantAId, branchBId, { name: 'Hacked' }, managerAOnlyUserId, scopeA)
    ).rejects.toThrow(ForbiddenException);
    await expect(
      branchesService.createBranch(
        tenantAId,
        {
          name: 'Unauthorized Branch',
          slug: `unauth-${Date.now()}`,
          streetAddress: 'x',
          city: 'x',
          state: 'x',
          stateCode: '29',
          postalCode: '560001',
          phone: '+918000000000',
          email: 'x@test.in',
        },
        managerAOnlyUserId,
        scopeA
      )
    ).rejects.toThrow(ForbiddenException);

    // Rooms: Branch B room omitted from list, 403 on read/create/update/delete in Branch B
    const visibleRooms = await roomsService.getRooms(tenantAId, undefined, scopeA);
    expect(visibleRooms.map((r) => r.id)).toEqual([roomAId]);
    await expect(roomsService.getRoom(tenantAId, roomBId, scopeA)).rejects.toThrow(ForbiddenException);
    await expect(
      roomsService.createRoom(
        tenantAId,
        { branchId: branchBId, name: 'Rogue Room', maxMatCapacity: 10 },
        managerAOnlyUserId,
        scopeA
      )
    ).rejects.toThrow(ForbiddenException);
    await expect(
      roomsService.updateRoom(tenantAId, roomBId, { name: 'Hacked Room' }, managerAOnlyUserId, scopeA)
    ).rejects.toThrow(ForbiddenException);
    await expect(
      roomsService.deleteRoom(tenantAId, roomBId, managerAOnlyUserId, scopeA)
    ).rejects.toThrow(ForbiddenException);

    // Students: Branch B-only student omitted from list and 403 on read/update/health
    const visibleStudents = await studentsService.getStudents(
      tenantAId,
      { page: 1, limit: 20 },
      { role: UserRole.RECEPTIONIST, branchScope: scopeA }
    );
    expect(visibleStudents.students.map((s) => s.id)).toEqual([studentAId]);
    await expect(
      studentsService.getStudent(
        tenantAId,
        studentBId,
        UserRole.RECEPTIONIST,
        recepAOnlyUserId,
        undefined,
        scopeA
      )
    ).rejects.toThrow(ForbiddenException);
    await expect(
      studentsService.updateStudent(
        tenantAId,
        studentBId,
        { fullName: 'Hacked Name' },
        recepAOnlyUserId,
        scopeA
      )
    ).rejects.toThrow(ForbiddenException);

    // Leads: Branch A staff sees only Branch A leads (excludes Branch B and branchId=null org leads)
    const visibleLeads = await leadsService.getLeads(tenantAId, { page: 1, limit: 20 }, scopeA);
    expect(visibleLeads.leads.map((l) => l.id)).toEqual([leadAId]);
    await expect(leadsService.getLead(tenantAId, leadBId, scopeA)).rejects.toThrow(
      ForbiddenException
    );
    await expect(leadsService.getLead(tenantAId, leadOrgWideId, scopeA)).rejects.toThrow(
      ForbiddenException
    );
    await expect(
      leadsService.updateLead(tenantAId, leadBId, { status: 'CONTACTED' }, managerAOnlyUserId, scopeA)
    ).rejects.toThrow(ForbiddenException);
    // Cannot convert Branch A lead into Branch B
    await expect(
      leadsService.convertLead(
        tenantAId,
        leadAId,
        {
          homeBranchId: branchBId,
          emergencyContactName: 'Guardian',
          emergencyContactPhone: '+919900000001',
          emergencyContactRelation: 'Parent',
        },
        managerAOnlyUserId,
        scopeA
      )
    ).rejects.toThrow(ForbiddenException);
  });
});
