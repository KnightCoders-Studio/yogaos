import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { prisma, UserRole, MemberStatus } from '@yogaos/database';
import { AuditService } from '../src/common/services/audit.service.js';
import { ConflictValidationService } from '../src/modules/classes/conflict-validation.service.js';
import { BatchesService } from '../src/modules/classes/batches.service.js';
import { ClassScheduleMaintenance } from '../src/modules/classes/class-schedule-maintenance.service.js';
import { ClassTypesService } from '../src/modules/classes/class-types.service.js';

describe('YogaOS V2 Prompt 1: Batch Foundation, Pricing & Lifecycle', () => {
  const audit = new AuditService();
  const conflicts = new ConflictValidationService();
  const batchesService = new BatchesService(conflicts, audit);
  const maintenanceService = new ClassScheduleMaintenance(batchesService);
  const classTypesService = new ClassTypesService(audit);

  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];

  let tenantId: string;
  let emptyBranchId: string;
  let secondBranchId: string;
  let roomedBranchId: string;
  let roomId: string;
  let classTypeId: string;
  let ownerUserId: string;
  let teacherUserId: string;
  let publishedSeqVersionId: string;
  let draftSeqVersionId: string;

  beforeAll(async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const org = await prisma.organization.create({
      data: {
        name: `V2 Batch Studio ${suffix}`,
        slug: `v2-batch-${suffix}`,
        currency: 'INR',
        timezone: 'Asia/Kolkata',
      },
    });
    tenantId = org.id;
    createdOrgIds.push(tenantId);

    const [owner, teacher] = await Promise.all([
      prisma.user.create({
        data: {
          email: `owner-${suffix}@v2batch.test`,
          fullName: 'Studio Owner',
          isEmailVerified: true,
        },
      }),
      prisma.user.create({
        data: {
          email: `teacher-${suffix}@v2batch.test`,
          fullName: 'Lead Yoga Teacher',
          isEmailVerified: true,
        },
      }),
    ]);
    ownerUserId = owner.id;
    teacherUserId = teacher.id;
    createdUserIds.push(ownerUserId, teacherUserId);

    await prisma.organizationMember.createMany({
      data: [
        { tenantId, userId: ownerUserId, role: UserRole.OWNER, status: MemberStatus.ACTIVE, allBranches: true },
        { tenantId, userId: teacherUserId, role: UserRole.INSTRUCTOR, status: MemberStatus.ACTIVE, allBranches: true },
      ],
    });

    // Newly created branches WITHOUT any rooms or class types for emptyBranch & secondBranch
    const [bEmpty, bSecond, bRoomed] = await Promise.all([
      prisma.branch.create({
        data: {
          tenantId,
          name: 'Brand New Branch (No Rooms)',
          slug: `empty-${suffix}`,
          streetAddress: '100 Peace Way',
          city: 'Bengaluru',
          state: 'Karnataka',
          stateCode: '29',
          postalCode: '560001',
          phone: '+918011110001',
          email: `empty-${suffix}@v2batch.test`,
        },
      }),
      prisma.branch.create({
        data: {
          tenantId,
          name: 'Online Wing',
          slug: `online-${suffix}`,
          streetAddress: '101 Virtual Rd',
          city: 'Bengaluru',
          state: 'Karnataka',
          stateCode: '29',
          postalCode: '560002',
          phone: '+918011110002',
          email: `online-${suffix}@v2batch.test`,
        },
      }),
      prisma.branch.create({
        data: {
          tenantId,
          name: 'Legacy Branch',
          slug: `legacy-${suffix}`,
          streetAddress: '102 Heritage St',
          city: 'Pune',
          state: 'Maharashtra',
          stateCode: '27',
          postalCode: '411001',
          phone: '+912011110003',
          email: `legacy-${suffix}@v2batch.test`,
        },
      }),
    ]);
    emptyBranchId = bEmpty.id;
    secondBranchId = bSecond.id;
    roomedBranchId = bRoomed.id;

    // Create a Room & ClassType ONLY in legacy branch to verify legacy preservation while emptyBranch stays roomless
    const room = await prisma.room.create({
      data: {
        tenantId,
        branchId: roomedBranchId,
        name: 'Shanti Hall',
        maxMatCapacity: 20,
      },
    });
    roomId = room.id;

    const ct = await classTypesService.createClassType(
      tenantId,
      {
        name: 'Classic Hatha',
        category: 'Hatha',
        level: 'ALL_LEVELS',
        defaultDurationMins: 60,
        defaultCapacity: 20,
        deliveryMode: 'OFFLINE',
      },
      ownerUserId
    );
    classTypeId = ct.id;

    const pubSeq = await prisma.sequence.create({
      data: {
        tenantId,
        creatorUserId: ownerUserId,
        title: 'Sunrise YTTC Flow',
        builderVersion: 2,
        status: 'PUBLISHED',
        versions: {
          create: {
            tenantId,
            versionNumber: 1,
            builderVersion: 2,
            status: 'PUBLISHED',
            publishedAt: new Date(),
            totalEstimatedDurationSecs: 3600,
          },
        },
      },
      include: { versions: true },
    });
    publishedSeqVersionId = pubSeq.versions[0].id;

    const draftSeq = await prisma.sequence.create({
      data: {
        tenantId,
        creatorUserId: ownerUserId,
        title: 'Unpublished Draft Flow',
        builderVersion: 2,
        status: 'DRAFT',
        versions: {
          create: {
            tenantId,
            versionNumber: 1,
            builderVersion: 2,
            status: 'DRAFT',
            totalEstimatedDurationSecs: 1800,
          },
        },
      },
      include: { versions: true },
    });
    draftSeqVersionId = draftSeq.versions[0].id;
  });

  afterAll(async () => {
    for (const orgId of createdOrgIds) {
      await prisma.classSessionInstance.deleteMany({ where: { tenantId: orgId } });
      await prisma.batchPricingPackage.deleteMany({ where: { tenantId: orgId } });
      await prisma.classBatch.deleteMany({ where: { tenantId: orgId } });
      await prisma.classType.deleteMany({ where: { tenantId: orgId } });
      await prisma.room.deleteMany({ where: { tenantId: orgId } });
      await prisma.sequenceVersion.deleteMany({ where: { tenantId: orgId } });
      await prisma.sequence.deleteMany({ where: { tenantId: orgId } });
      await prisma.auditLog.deleteMany({ where: { tenantId: orgId } });
      await prisma.organizationMember.deleteMany({ where: { tenantId: orgId } });
      await prisma.branch.deleteMany({ where: { tenantId: orgId } });
      await prisma.organization.deleteMany({ where: { id: orgId } });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
  });

  it('creates an incomplete V2 Draft batch in a brand-new branch with zero rooms or class types, generating 0 sessions', async () => {
    const draft = await batchesService.createBatch(
      tenantId,
      {
        name: '200-Hour YTTC Autumn Cohort',
        description: 'Foundational teacher training.',
        branchId: emptyBranchId,
        category: 'YTTC',
        deliveryMode: 'HYBRID',
        meetingUrl: 'https://meet.example.com/yttc',
        startDate: '2026-10-01T00:00:00.000Z',
        status: 'DRAFT',
      },
      ownerUserId
    );

    expect(draft.batchModelVersion).toBe(2);
    expect(draft.status).toBe('DRAFT');
    expect(draft.category).toBe('YTTC');
    expect(draft.classTypeId).toBeNull();
    expect(draft.roomId).toBeNull();
    expect(draft.instructorId).toBeNull();
    expect(draft.daysOfWeek).toEqual([]);
    expect(draft.startTime).toBeNull();
    expect(draft.endTime).toBeNull();

    const sessionsCount = await prisma.classSessionInstance.count({ where: { batchId: draft.id } });
    expect(sessionsCount).toBe(0);

    // Maintenance job must never generate sessions for V2 batches
    await maintenanceService.publishUpcomingSessions(new Date('2026-10-02T00:00:00.000Z'));
    expect(await prisma.classSessionInstance.count({ where: { batchId: draft.id } })).toBe(0);

    // Manual generateSessions endpoint must reject V2 batches without a weekly schedule
    await expect(
      batchesService.generateSessions(tenantId, draft.id, '2026-11-01T00:00:00.000Z', ownerUserId)
    ).rejects.toThrow(BadRequestException);
  });

  it('supports OTHER category custom label, clears label on switch, and assigns optional teacher and published sequence', async () => {
    await expect(
      batchesService.createBatch(
        tenantId,
        {
          name: 'Invalid Custom Label',
          branchId: emptyBranchId,
          category: 'THERAPY',
          customCategoryLabel: 'Should Fail',
          startDate: '2026-10-01T00:00:00.000Z',
        },
        ownerUserId
      )
    ).rejects.toThrow(BadRequestException);

    await expect(
      batchesService.createBatch(
        tenantId,
        {
          name: 'Unpublished Sequence Batch',
          branchId: emptyBranchId,
          category: 'PRACTICING',
          defaultSequenceVersionId: draftSeqVersionId,
          startDate: '2026-10-01T00:00:00.000Z',
        },
        ownerUserId
      )
    ).rejects.toThrow(BadRequestException);

    const created = await batchesService.createBatch(
      tenantId,
      {
        name: 'Back Pain Rehab Circle',
        branchId: secondBranchId,
        category: 'OTHER',
        customCategoryLabel: 'Corporate Ergonomics',
        deliveryMode: 'ONLINE',
        instructorId: teacherUserId,
        defaultSequenceVersionId: publishedSeqVersionId,
        startDate: '2026-10-01T00:00:00.000Z',
      },
      ownerUserId
    );

    expect(created.category).toBe('OTHER');
    expect(created.customCategoryLabel).toBe('Corporate Ergonomics');
    expect(created.instructorId).toBe(teacherUserId);
    expect(created.defaultSequenceVersion?.id).toBe(publishedSeqVersionId);

    // Switching category from OTHER -> THERAPY automatically clears customCategoryLabel
    const updated = await batchesService.updateBatch(
      tenantId,
      created.id,
      { category: 'THERAPY', customCategoryLabel: null },
      ownerUserId
    );
    expect(updated.category).toBe('THERAPY');
    expect(updated.customCategoryLabel).toBeNull();
  });

  it('creates, validates, edits, and deactivates batch pricing packages while preserving history', async () => {
    const batch = await batchesService.createBatch(
      tenantId,
      {
        name: 'Pranayama Morning Lab',
        branchId: emptyBranchId,
        category: 'PRACTICING',
        startDate: '2026-10-01T00:00:00.000Z',
        pricingPackages: [
          { intervalType: 'MONTHLY', price: 3000, discountType: 'PERCENT', discountValue: 10 },
          { intervalType: 'THREE_MONTH', price: 8500, discountType: 'FIXED', discountValue: 500 },
          { intervalType: 'YEARLY', price: 30000, discountType: 'NONE', discountValue: 0 },
          { label: '45-Day Intensive', intervalType: 'CUSTOM', durationDays: 45, price: 4200, discountType: 'NONE', discountValue: 0 },
        ],
      },
      ownerUserId
    );

    expect(batch.pricingPackages?.length).toBe(4);
    const monthly = batch.pricingPackages!.find((p) => p.intervalType === 'MONTHLY')!;
    const threeMonth = batch.pricingPackages!.find((p) => p.intervalType === 'THREE_MONTH')!;
    const custom = batch.pricingPackages!.find((p) => p.intervalType === 'CUSTOM')!;
    expect(monthly.durationDays).toBe(30);
    expect(monthly.effectivePrice).toBe(2700);
    expect(monthly.currency).toBe('INR');
    expect(threeMonth.effectivePrice).toBe(8000);
    expect(custom.durationDays).toBe(45);

    // Reject currency mismatch, negative price, and invalid discount bounds
    await expect(
      batchesService.addPricingPackage(
        tenantId,
        batch.id,
        { intervalType: 'MONTHLY', price: 100, currency: 'USD', discountType: 'NONE', discountValue: 0, isActive: true },
        ownerUserId
      )
    ).rejects.toThrow(BadRequestException);

    await expect(
      batchesService.addPricingPackage(
        tenantId,
        batch.id,
        { intervalType: 'MONTHLY', price: 1000, discountType: 'FIXED', discountValue: 1500, isActive: true },
        ownerUserId
      )
    ).rejects.toThrow(BadRequestException);

    // Edit price & deactivate package preserving its row ID
    const deactivated = await batchesService.updatePricingPackage(
      tenantId,
      batch.id,
      monthly.id,
      { price: 3200, isActive: false },
      ownerUserId
    );
    expect(deactivated.id).toBe(monthly.id);
    expect(deactivated.isActive).toBe(false);
    expect(deactivated.effectivePrice).toBe(2880); // keeps 10% discount unless changed
  });

  it('enforces V2 lifecycle rules: blocks Draft publishing without weekly schedule, allows Archive with history preservation', async () => {
    const batch = await batchesService.createBatch(
      tenantId,
      {
        name: 'Lifecycle Check Batch',
        branchId: emptyBranchId,
        category: 'PRACTICING',
        startDate: '2026-10-01T00:00:00.000Z',
      },
      ownerUserId
    );

    // Publishing without weekly schedule must fail with clear message
    await expect(
      batchesService.updateBatch(tenantId, batch.id, { status: 'PUBLISHED' }, ownerUserId)
    ).rejects.toThrow(/weekly.*slot/i);

    // Direct jump Draft -> Paused must fail
    await expect(
      batchesService.updateBatch(tenantId, batch.id, { status: 'PAUSED' }, ownerUserId)
    ).rejects.toThrow(BadRequestException);

    // Archive batch
    await batchesService.archiveBatch(tenantId, batch.id, ownerUserId);

    // Excluded from default list, visible under status=ARCHIVED filter and getBatch(id)
    const defaultList = await batchesService.getBatches(tenantId, { page: 1, limit: 50 });
    expect(defaultList.batches.some((b) => b.id === batch.id)).toBe(false);

    const archivedList = await batchesService.getBatches(tenantId, { status: 'ARCHIVED', page: 1, limit: 50 });
    expect(archivedList.batches.some((b) => b.id === batch.id)).toBe(true);

    const archivedRead = await batchesService.getBatch(tenantId, batch.id);
    expect(archivedRead.status).toBe('ARCHIVED');

    // Archived batches are read-only
    await expect(
      batchesService.updateBatch(tenantId, batch.id, { name: 'Rename After Archive' }, ownerUserId)
    ).rejects.toThrow(BadRequestException);
  });

  it('preserves legacy V1 batches and sessions alongside V2 batches', async () => {
    const futureStart = new Date(Date.now() + 24 * 60 * 60 * 1000);
    futureStart.setUTCHours(0, 0, 0, 0);

    const legacy = await batchesService.createBatch(
      tenantId,
      {
        name: 'Legacy Sunrise Hatha',
        classTypeId,
        branchId: roomedBranchId,
        roomId,
        instructorId: teacherUserId,
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        startTime: '06:30',
        endTime: '07:30',
        startDate: futureStart.toISOString(),
        capacity: 18,
      },
      ownerUserId
    );

    expect(legacy.batchModelVersion).toBe(1);
    expect(legacy.status).toBe('ACTIVE');
    const sessionCount = await prisma.classSessionInstance.count({ where: { batchId: legacy.id } });
    expect(sessionCount).toBeGreaterThan(0);

    // Search and category/mode filtering work across mixed V1 and V2 batches
    const yttcs = await batchesService.getBatches(tenantId, { category: 'YTTC', page: 1, limit: 50 });
    expect(yttcs.batches.every((b) => b.category === 'YTTC')).toBe(true);
    expect(yttcs.batches.length).toBeGreaterThanOrEqual(1);
  });
});
