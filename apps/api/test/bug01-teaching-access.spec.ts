import { describe, expect, it } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { prisma } from '@yogaos/database';
import { InstituteService } from '../src/modules/institute/institute.service.js';

describe('BUG-01 — Teacher Assigned Courses Access & Isolation', () => {
  const service = new InstituteService({} as any);

  it('Test A: assigned teacher with custom role lacking institute:teach_assigned still sees their OWN assigned batch without false error', async () => {
    const varsha = await prisma.user.findUnique({
      where: { email: 'varsha@gmail.com' },
      select: { id: true, email: true, fullName: true },
    });
    if (!varsha) return; // skip if dev fixture missing

    const result = await service.teaching({
      id: varsha.id,
      email: varsha.email,
      fullName: varsha.fullName,
      activeTenantId: '4c6d11b1-1989-4139-9c5e-8068f74ff434',
      activeRole: 'INSTRUCTOR',
      effectivePermissions: ['student:create'], // exact custom role "basic" permissions
      allBranches: true,
      allowedBranchIds: [],
    } as any);

    expect(result.batches.length).toBeGreaterThanOrEqual(1);
    expect(result.batches.some((b: any) => b.name === 'tesitngbatch1.0')).toBe(true);
    // Verify EVERY returned batch is genuinely assigned to Varsha (primary batch or scheduled/in-progress session)
    for (const b of result.batches) {
      const dbBatch = await prisma.classBatch.findUnique({
        where: { id: b.id },
        select: {
          instructorId: true,
          sessions: {
            where: { instructorId: varsha.id, status: { in: ['SCHEDULED', 'IN_PROGRESS'] } },
            select: { id: true },
            take: 1,
          },
        },
      });
      const isAssigned = dbBatch?.instructorId === varsha.id || (dbBatch?.sessions.length ?? 0) > 0;
      expect(isAssigned).toBe(true);
    }
    // Cannot mutate YTTC InstituteCourse without institute:teach_assigned
    expect(result.canManageCourses).toBe(false);
  });

  it('Test B: teacher with institute:teach_assigned and no assignments receives empty state cleanly', async () => {
    const result = await service.teaching({
      id: '00000000-0000-4000-8000-000000000099',
      email: 'unassigned@test.local',
      fullName: 'Unassigned Teacher',
      activeTenantId: '4c6d11b1-1989-4139-9c5e-8068f74ff434',
      activeRole: 'INSTRUCTOR',
      effectivePermissions: ['institute:teach_assigned'],
      allBranches: true,
      allowedBranchIds: [],
    } as any);

    expect(result.batches).toEqual([]);
    expect(result.courses).toEqual([]);
  });

  it('Test C: staff account with NO teaching permission AND NO assigned batch is denied (403)', async () => {
    await expect(
      service.teaching({
        id: '00000000-0000-4000-8000-000000000098',
        email: 'receptionist@test.local',
        fullName: 'No Access Staff',
        activeTenantId: '4c6d11b1-1989-4139-9c5e-8068f74ff434',
        activeRole: 'RECEPTIONIST',
        effectivePermissions: ['student:create'],
        allBranches: true,
        allowedBranchIds: [],
      } as any)
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('Test D: tenant isolation prevents seeing another organization batches', async () => {
    const varsha = await prisma.user.findUnique({
      where: { email: 'varsha@gmail.com' },
      select: { id: true, email: true, fullName: true },
    });
    if (!varsha) return;

    await expect(
      service.teaching({
        id: varsha.id,
        email: varsha.email,
        fullName: varsha.fullName,
        activeTenantId: '203dcb4b-de6b-4f6c-81fc-9a9cdafce43d', // different tenant
        activeRole: 'INSTRUCTOR',
        effectivePermissions: ['student:create'],
        allBranches: true,
        allowedBranchIds: [],
      } as any)
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
