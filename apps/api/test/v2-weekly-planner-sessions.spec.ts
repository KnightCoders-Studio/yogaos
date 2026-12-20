import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { prisma, UserRole, MemberStatus } from '@yogaos/database';
import { AuditService } from '../src/common/services/audit.service.js';
import { ConflictValidationService } from '../src/modules/classes/conflict-validation.service.js';
import { BatchesService } from '../src/modules/classes/batches.service.js';
import { SessionsService } from '../src/modules/classes/sessions.service.js';
import { ClassScheduleMaintenance } from '../src/modules/classes/class-schedule-maintenance.service.js';
import { ClassTypesService } from '../src/modules/classes/class-types.service.js';
import { SequencesV2Service } from '../src/modules/sequences/sequences-v2.service.js';

describe('YogaOS V2 Prompt 2: Weekly Planner & Class Session Engine', () => {
  const audit = new AuditService();
  const conflicts = new ConflictValidationService();
  const batchesService = new BatchesService(conflicts, audit);
  const sessionsService = new SessionsService(conflicts, audit);
  const maintenanceService = new ClassScheduleMaintenance(batchesService);
  const classTypesService = new ClassTypesService(audit);
  const sequencesV2Service = new SequencesV2Service();

  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];

  let tenantId: string;
  let otherTenantId: string;
  let nyTenantId: string;
  let branchAId: string;
  let branchBId: string;
  let nyBranchId: string;
  let ownerUserId: string;
  let teacherAId: string;
  let teacherBId: string;
  let outsiderTeacherId: string;
  let nyTeacherId: string;
  let seq1VersionId: string;
  let seq2VersionId: string;
  let seq2Id: string;
  let draftSeqVersionId: string;
  let otherTenantSeqVersionId: string;

  const todayUtcDate = (offsetDays = 0) => {
    const d = new Date();
    d.setUTCHours(0, 0, 0, 0);
    d.setUTCDate(d.getUTCDate() + offsetDays);
    return d;
  };

  const weekdayTomorrow = () => todayUtcDate(1).getUTCDay();
  const weekdayDayAfter = () => todayUtcDate(2).getUTCDay();

  beforeAll(async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const [org, otherOrg, nyOrg] = await Promise.all([
      prisma.organization.create({
        data: {
          name: `V2 Planner Studio ${suffix}`,
          slug: `v2-planner-${suffix}`,
          currency: 'INR',
          timezone: 'Asia/Kolkata',
        },
      }),
      prisma.organization.create({
        data: {
          name: `V2 Other Studio ${suffix}`,
          slug: `v2-other-${suffix}`,
          currency: 'INR',
          timezone: 'Asia/Kolkata',
        },
      }),
      prisma.organization.create({
        data: {
          name: `V2 NY DST Studio ${suffix}`,
          slug: `v2-ny-${suffix}`,
          currency: 'USD',
          timezone: 'America/New_York',
        },
      }),
    ]);

    tenantId = org.id;
    otherTenantId = otherOrg.id;
    nyTenantId = nyOrg.id;
    createdOrgIds.push(tenantId, otherTenantId, nyTenantId);

    const [owner, tA, tB, tOut, tNy] = await Promise.all([
      prisma.user.create({
        data: { email: `owner-${suffix}@v2p2.test`, fullName: 'Planner Owner', isEmailVerified: true },
      }),
      prisma.user.create({
        data: { email: `ta-${suffix}@v2p2.test`, fullName: 'Acharya Ananya', isEmailVerified: true },
      }),
      prisma.user.create({
        data: { email: `tb-${suffix}@v2p2.test`, fullName: 'Guru Vikram', isEmailVerified: true },
      }),
      prisma.user.create({
        data: { email: `tout-${suffix}@v2p2.test`, fullName: 'External Teacher', isEmailVerified: true },
      }),
      prisma.user.create({
        data: { email: `tny-${suffix}@v2p2.test`, fullName: 'NY Instructor', isEmailVerified: true },
      }),
    ]);
    ownerUserId = owner.id;
    teacherAId = tA.id;
    teacherBId = tB.id;
    outsiderTeacherId = tOut.id;
    nyTeacherId = tNy.id;
    createdUserIds.push(ownerUserId, teacherAId, teacherBId, outsiderTeacherId, nyTeacherId);

    await prisma.organizationMember.createMany({
      data: [
        { tenantId, userId: ownerUserId, role: UserRole.OWNER, status: MemberStatus.ACTIVE, allBranches: true },
        { tenantId, userId: teacherAId, role: UserRole.INSTRUCTOR, status: MemberStatus.ACTIVE, allBranches: true },
        { tenantId, userId: teacherBId, role: UserRole.INSTRUCTOR, status: MemberStatus.ACTIVE, allBranches: true },
        { tenantId: otherTenantId, userId: outsiderTeacherId, role: UserRole.INSTRUCTOR, status: MemberStatus.ACTIVE, allBranches: true },
        { tenantId: nyTenantId, userId: ownerUserId, role: UserRole.OWNER, status: MemberStatus.ACTIVE, allBranches: true },
        { tenantId: nyTenantId, userId: nyTeacherId, role: UserRole.INSTRUCTOR, status: MemberStatus.ACTIVE, allBranches: true },
      ],
    });

    const [bA, bB, bNy] = await Promise.all([
      prisma.branch.create({
        data: {
          tenantId,
          name: 'Indiranagar Studio (No Rooms)',
          slug: `branch-a-${suffix}`,
          streetAddress: '100 12th Main',
          city: 'Bengaluru',
          state: 'Karnataka',
          stateCode: '29',
          postalCode: '560038',
          phone: '+918022220001',
          email: `ba-${suffix}@v2p2.test`,
        },
      }),
      prisma.branch.create({
        data: {
          tenantId,
          name: 'Jayanagar Studio (No Rooms)',
          slug: `branch-b-${suffix}`,
          streetAddress: '200 4th Block',
          city: 'Bengaluru',
          state: 'Karnataka',
          stateCode: '29',
          postalCode: '560011',
          phone: '+918022220002',
          email: `bb-${suffix}@v2p2.test`,
        },
      }),
      prisma.branch.create({
        data: {
          tenantId: nyTenantId,
          name: 'SoHo Loft',
          slug: `branch-ny-${suffix}`,
          streetAddress: '50 Mercer St',
          city: 'New York',
          state: 'NY',
          stateCode: 'NY',
          postalCode: '10013',
          phone: '+12125550199',
          email: `ny-${suffix}@v2p2.test`,
        },
      }),
    ]);
    branchAId = bA.id;
    branchBId = bB.id;
    nyBranchId = bNy.id;

    const seq1 = await prisma.sequence.create({
      data: {
        tenantId,
        creatorUserId: ownerUserId,
        title: 'Ashtanga Primary Series',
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
    seq1VersionId = seq1.versions[0].id;

    const seq2 = await prisma.sequence.create({
      data: {
        tenantId,
        creatorUserId: ownerUserId,
        title: 'Restorative Pranayama',
        builderVersion: 2,
        status: 'PUBLISHED',
        versions: {
          create: {
            tenantId,
            versionNumber: 2,
            builderVersion: 2,
            status: 'PUBLISHED',
            publishedAt: new Date(),
            totalEstimatedDurationSecs: 2700,
          },
        },
      },
      include: { versions: true },
    });
    seq2Id = seq2.id;
    seq2VersionId = seq2.versions[0].id;

    const draftSeq = await prisma.sequence.create({
      data: {
        tenantId,
        creatorUserId: ownerUserId,
        title: 'Draft Sequence',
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

    const otherSeq = await prisma.sequence.create({
      data: {
        tenantId: otherTenantId,
        creatorUserId: outsiderTeacherId,
        title: 'Other Tenant Sequence',
        builderVersion: 2,
        status: 'PUBLISHED',
        versions: {
          create: {
            tenantId: otherTenantId,
            versionNumber: 1,
            builderVersion: 2,
            status: 'PUBLISHED',
            publishedAt: new Date(),
            totalEstimatedDurationSecs: 1800,
          },
        },
      },
      include: { versions: true },
    });
    otherTenantSeqVersionId = otherSeq.versions[0].id;
  });

  afterAll(async () => {
    for (const orgId of createdOrgIds) {
      await prisma.classSessionInstance.updateMany({
        where: { tenantId: orgId, originalSessionId: { not: null } },
        data: { originalSessionId: null },
      });
      await prisma.classSessionInstance.deleteMany({ where: { tenantId: orgId } });
      await prisma.batchWeeklySlot.deleteMany({ where: { tenantId: orgId } });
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

  it('supports multiple slots on the same weekday, ON/OFF days, inheritance/overrides, optional sequence, and rejects invalid teacher/sequence', async () => {
    const start = todayUtcDate(1);
    const dTomorrow = weekdayTomorrow();

    const batch = await batchesService.createBatch(
      tenantId,
      {
        name: '200H YTTC Planner Validation',
        branchId: branchAId,
        category: 'YTTC',
        deliveryMode: 'HYBRID',
        meetingUrl: 'https://meet.example.com/yttc-p2',
        instructorId: teacherAId,
        defaultSequenceVersionId: seq1VersionId,
        startDate: start.toISOString(),
        status: 'DRAFT',
      },
      ownerUserId
    );

    // Draft batch generates zero sessions even after adding weekly slots
    const slot1 = await batchesService.createWeeklySlot(
      tenantId,
      batch.id,
      {
        dayOfWeek: dTomorrow,
        startTime: '06:00',
        endTime: '07:30',
        title: 'Morning Asana (Inherited)',
        inheritDefaultSequence: true,
        isActive: true,
      },
      ownerUserId
    );
    expect(slot1.instructorId).toBeNull();
    expect(slot1.effectiveInstructorId).toBe(teacherAId);
    expect(slot1.inheritDefaultSequence).toBe(true);
    expect(slot1.effectiveSequenceVersion?.id).toBe(seq1VersionId);

    // Second slot on SAME weekday: overrides teacher -> teacherB, sequence -> Explicit None (inherit=false, null)
    const slot2 = await batchesService.createWeeklySlot(
      tenantId,
      batch.id,
      {
        dayOfWeek: dTomorrow,
        startTime: '18:00',
        endTime: '19:00',
        title: 'Philosophy Lecture (No Sequence)',
        instructorId: teacherBId,
        inheritDefaultSequence: false,
        defaultSequenceVersionId: null,
        isActive: true,
      },
      ownerUserId
    );
    expect(slot2.effectiveInstructorId).toBe(teacherBId);
    expect(slot2.effectiveSequenceVersion).toBeNull();

    // Draft must have 0 sessions
    expect(await prisma.classSessionInstance.count({ where: { batchId: batch.id } })).toBe(0);

    // Reject invalid instructor (outsider)
    await expect(
      batchesService.createWeeklySlot(
        tenantId,
        batch.id,
        {
          dayOfWeek: weekdayDayAfter(),
          startTime: '08:00',
          endTime: '09:00',
          instructorId: outsiderTeacherId,
          inheritDefaultSequence: true,
          isActive: true,
        },
        ownerUserId
      )
    ).rejects.toThrow(BadRequestException);

    // Reject unpublished DRAFT sequence
    await expect(
      batchesService.createWeeklySlot(
        tenantId,
        batch.id,
        {
          dayOfWeek: weekdayDayAfter(),
          startTime: '08:00',
          endTime: '09:00',
          inheritDefaultSequence: false,
          defaultSequenceVersionId: draftSeqVersionId,
          isActive: true,
        },
        ownerUserId
      )
    ).rejects.toThrow(BadRequestException);

    // Reject cross-tenant published sequence
    await expect(
      batchesService.createWeeklySlot(
        tenantId,
        batch.id,
        {
          dayOfWeek: weekdayDayAfter(),
          startTime: '08:00',
          endTime: '09:00',
          inheritDefaultSequence: false,
          defaultSequenceVersionId: otherTenantSeqVersionId,
          isActive: true,
        },
        ownerUserId
      )
    ).rejects.toThrow(BadRequestException);

    // Reject intra-batch teacher overlap for teacherA (06:00-07:30 vs 07:00-08:00 on same weekday)
    await expect(
      batchesService.createWeeklySlot(
        tenantId,
        batch.id,
        {
          dayOfWeek: dTomorrow,
          startTime: '07:00',
          endTime: '08:00',
          inheritDefaultSequence: true,
          isActive: true,
        },
        ownerUserId
      )
    ).rejects.toThrow(ConflictException);
  });

  it('publishes valid V2 batch -> generates rolling 30-day multi-slot sessions idempotently & skips OFF days and Draft/Paused/Completed/Archived batches', async () => {
    const start = todayUtcDate(1);
    const end = todayUtcDate(20);
    const d1 = weekdayTomorrow();
    const dOff = (d1 + 2) % 7;

    // Batch with NO sequence & NO default teacher — slot supplies teacher explicitly (sequence remains optional!)
    const batch = await batchesService.createBatch(
      tenantId,
      {
        name: 'Published Hatha Rolling Engine',
        branchId: branchAId,
        category: 'PRACTICING',
        deliveryMode: 'OFFLINE',
        startDate: start.toISOString(),
        endDate: end.toISOString(),
        status: 'DRAFT',
      },
      ownerUserId
    );

    // Publishing without slots fails
    await expect(
      batchesService.updateBatch(tenantId, batch.id, { status: 'PUBLISHED' }, ownerUserId)
    ).rejects.toThrow(BadRequestException);

    // Add 2 slots on d1 + 1 inactive (OFF) slot on dOff
    await batchesService.saveWeeklySchedule(
      tenantId,
      batch.id,
      {
        slots: [
          {
            dayOfWeek: d1,
            startTime: '07:00',
            endTime: '08:00',
            instructorId: teacherAId,
            inheritDefaultSequence: false,
            defaultSequenceVersionId: null,
            title: 'Morning Practice',
            isActive: true,
          },
          {
            dayOfWeek: d1,
            startTime: '17:30',
            endTime: '18:30',
            instructorId: teacherBId,
            inheritDefaultSequence: false,
            defaultSequenceVersionId: seq1VersionId,
            title: 'Evening Flow',
            isActive: true,
          },
          {
            dayOfWeek: dOff,
            startTime: '09:00',
            endTime: '10:00',
            instructorId: teacherAId,
            inheritDefaultSequence: false,
            defaultSequenceVersionId: null,
            isActive: false,
          },
        ],
      },
      ownerUserId
    );

    // Publish -> immediately generates upcoming sessions up to min(endDate, +30d)
    const published = await batchesService.updateBatch(
      tenantId,
      batch.id,
      { status: 'PUBLISHED' },
      ownerUserId
    );
    expect(published.status).toBe('PUBLISHED');

    const firstSessions = await prisma.classSessionInstance.findMany({
      where: { batchId: batch.id },
      orderBy: { startTimestamp: 'asc' },
    });
    // 20 days starting tomorrow has ~3 occurrences of weekday d1, 2 slots each -> 6 sessions, and 0 on dOff
    expect(firstSessions.length).toBeGreaterThanOrEqual(4);
    expect(firstSessions.every((s) => s.sessionDate.getUTCDay() === d1)).toBe(true);
    expect(firstSessions.some((s) => s.sessionDate.getUTCDay() === dOff)).toBe(false);
    expect(firstSessions.some((s) => s.title === 'Morning Practice' && s.attachedSequenceVersionId === null)).toBe(true);
    expect(firstSessions.some((s) => s.title === 'Evening Flow' && s.attachedSequenceVersionId === seq1VersionId)).toBe(true);

    // Idempotent & concurrent generation must not duplicate
    const upTo = todayUtcDate(30);
    const [r1, r2] = await Promise.all([
      batchesService.generateBatchSessionsInternal(tenantId, batch.id, upTo),
      batchesService.generateBatchSessionsInternal(tenantId, batch.id, upTo),
      maintenanceService.publishUpcomingSessions(),
    ]);
    expect(r1.generatedCount + r2.generatedCount).toBe(0);
    const afterCount = await prisma.classSessionInstance.count({ where: { batchId: batch.id } });
    expect(afterCount).toBe(firstSessions.length);

    // Paused batch must not generate new sessions
    await batchesService.updateBatch(tenantId, batch.id, { status: 'PAUSED' }, ownerUserId);
    const pausedRes = await batchesService.generateBatchSessionsInternal(tenantId, batch.id, todayUtcDate(60));
    expect(pausedRes.generatedCount).toBe(0);

    // Repost / resume -> Completed -> no further generation
    await batchesService.updateBatch(tenantId, batch.id, { status: 'PUBLISHED' }, ownerUserId);
    await batchesService.updateBatch(tenantId, batch.id, { status: 'COMPLETED' }, ownerUserId);
    const completedRes = await batchesService.generateBatchSessionsInternal(tenantId, batch.id, todayUtcDate(60));
    expect(completedRes.generatedCount).toBe(0);
  });

  it('respects studio timezone DST transitions and preserves session SequenceVersion snapshot if source sequence is later archived', async () => {
    // 2027-03-14 is US Spring Forward (America/New_York shifts EST -05:00 -> EDT -04:00)
    const dstStart = new Date('2027-03-12T00:00:00.000Z');
    const dstEnd = new Date('2027-03-17T00:00:00.000Z');
    const fakeNow = new Date('2027-03-10T12:00:00.000Z');

    const nyBatch = await batchesService.createBatch(
      nyTenantId,
      {
        name: 'NY DST Flow',
        branchId: nyBranchId,
        category: 'PRACTICING',
        deliveryMode: 'OFFLINE',
        instructorId: nyTeacherId,
        startDate: dstStart.toISOString(),
        endDate: dstEnd.toISOString(),
      },
      ownerUserId
    );

    // Add Saturday (6) and Monday (1) at 07:00 America/New_York
    await batchesService.saveWeeklySchedule(
      nyTenantId,
      nyBatch.id,
      {
        slots: [
          { dayOfWeek: 6, startTime: '07:00', endTime: '08:00', inheritDefaultSequence: true, isActive: true },
          { dayOfWeek: 1, startTime: '07:00', endTime: '08:00', inheritDefaultSequence: true, isActive: true },
        ],
      },
      ownerUserId
    );

    await prisma.classBatch.update({ where: { id: nyBatch.id }, data: { status: 'PUBLISHED' } });
    const gen = await batchesService.generateBatchSessionsInternal(nyTenantId, nyBatch.id, dstEnd, fakeNow);
    expect(gen.generatedCount).toBe(2);

    const nySessions = await prisma.classSessionInstance.findMany({
      where: { batchId: nyBatch.id },
      orderBy: { startTimestamp: 'asc' },
    });
    // Sat 2027-03-13 07:00 EST (UTC-5) => 12:00:00Z
    expect(nySessions[0].startTimestamp.toISOString()).toBe('2027-03-13T12:00:00.000Z');
    // Mon 2027-03-15 07:00 EDT (UTC-4) => 11:00:00Z
    expect(nySessions[1].startTimestamp.toISOString()).toBe('2027-03-15T11:00:00.000Z');

    // Sequence snapshot preservation on historical / generated sessions when source sequence is edited or archived
    const seqBatch = await batchesService.createBatch(
      tenantId,
      {
        name: 'Sequence Snapshot Test',
        branchId: branchAId,
        category: 'THERAPY',
        instructorId: teacherBId,
        defaultSequenceVersionId: seq2VersionId,
        startDate: todayUtcDate(3).toISOString(),
        endDate: todayUtcDate(15).toISOString(),
      },
      ownerUserId
    );
    await batchesService.createWeeklySlot(
      tenantId,
      seqBatch.id,
      {
        dayOfWeek: todayUtcDate(4).getUTCDay(),
        startTime: '11:00',
        endTime: '12:00',
        inheritDefaultSequence: true,
        isActive: true,
      },
      ownerUserId
    );
    await batchesService.updateBatch(tenantId, seqBatch.id, { status: 'PUBLISHED' }, ownerUserId);

    const beforeArchiveSessions = await prisma.classSessionInstance.findMany({
      where: { batchId: seqBatch.id },
    });
    expect(beforeArchiveSessions.length).toBeGreaterThanOrEqual(1);
    expect(beforeArchiveSessions.every((s) => s.attachedSequenceVersionId === seq2VersionId)).toBe(true);

    // Archiving seq2 clears batch & slot default pointers but preserves generated session snapshots
    await sequencesV2Service.archive(tenantId, seq2Id);
    const afterArchiveBatch = await batchesService.getBatch(tenantId, seqBatch.id);
    expect(afterArchiveBatch.defaultSequenceVersion).toBeNull();
    const afterArchiveSessions = await prisma.classSessionInstance.findMany({
      where: { batchId: seqBatch.id },
    });
    expect(afterArchiveSessions.every((s) => s.attachedSequenceVersionId === seq2VersionId)).toBe(true);
  });

  it('syncs weekly slot edits safely onto untouched future sessions while preserving manual overrides, cancelled/completed sessions, makeups, and audit logs', async () => {
    const start = todayUtcDate(2);
    const d1 = todayUtcDate(2).getUTCDay();
    const d3 = todayUtcDate(4).getUTCDay();

    const batch = await batchesService.createBatch(
      tenantId,
      {
        name: 'Sync & Operations Cohort',
        branchId: branchAId,
        category: 'PRACTICING',
        deliveryMode: 'OFFLINE',
        instructorId: teacherAId,
        defaultSequenceVersionId: seq1VersionId,
        startDate: start.toISOString(),
        endDate: todayUtcDate(26).toISOString(),
      },
      ownerUserId
    );

    const slot = await batchesService.createWeeklySlot(
      tenantId,
      batch.id,
      {
        dayOfWeek: d1,
        startTime: '09:00',
        endTime: '10:00',
        title: 'Original Slot Title',
        inheritDefaultSequence: true,
        isActive: true,
      },
      ownerUserId
    );
    await batchesService.updateBatch(tenantId, batch.id, { status: 'PUBLISHED' }, ownerUserId);

    const sessions = await prisma.classSessionInstance.findMany({
      where: { batchId: batch.id },
      orderBy: { startTimestamp: 'asc' },
    });
    expect(sessions.length).toBeGreaterThanOrEqual(3);

    const [firstSession, secondSession, thirdSession] = sessions;

    // 1) Reschedule + substitute teacher + remove Sequence on firstSession -> marks manual override
    const rescheduledStart = new Date(firstSession.startTimestamp.getTime() + 2 * 3600 * 1000);
    const rescheduledEnd = new Date(firstSession.endTimestamp.getTime() + 2 * 3600 * 1000);
    const updated1 = await sessionsService.updateSession(
      tenantId,
      firstSession.id,
      {
        startTimestamp: rescheduledStart.toISOString(),
        endTimestamp: rescheduledEnd.toISOString(),
        instructorId: teacherBId,
        attachedSequenceVersionId: null,
        title: 'Special Sub Session',
      },
      ownerUserId
    );
    expect(updated1.isManualOverride).toBe(true);
    expect(updated1.instructorId).toBe(teacherBId);
    expect(updated1.attachedSequenceVersionId).toBeNull();
    expect(updated1.title).toBe('Special Sub Session');

    // 2) Cancel secondSession with required reason & create a Makeup Class linked to it
    const cancelled2 = await sessionsService.cancelSession(
      tenantId,
      secondSession.id,
      { cancellationReason: 'Studio maintenance' },
      ownerUserId
    );
    expect(cancelled2.status).toBe('CANCELLED');
    expect(cancelled2.cancellationReason).toBe('Studio maintenance');

    const makeupStart = todayUtcDate(5);
    makeupStart.setUTCHours(10, 0, 0, 0);
    const makeupEnd = new Date(makeupStart.getTime() + 3600 * 1000);
    const makeup = await sessionsService.createMakeupSession(
      tenantId,
      {
        batchId: batch.id,
        originalSessionId: secondSession.id,
        startTimestamp: makeupStart.toISOString(),
        endTimestamp: makeupEnd.toISOString(),
        instructorId: teacherBId,
        title: 'Weekend Makeup',
        attachedSequenceVersionId: seq1VersionId,
      },
      ownerUserId
    );
    expect(makeup.isMakeup).toBe(true);
    expect(makeup.originalSessionId).toBe(secondSession.id);

    // 3) Transition thirdSession SCHEDULED -> IN_PROGRESS -> COMPLETED, then enforce immutability
    await sessionsService.updateSession(tenantId, thirdSession.id, { status: 'IN_PROGRESS' }, ownerUserId);
    await sessionsService.updateSession(tenantId, thirdSession.id, { status: 'COMPLETED' }, ownerUserId);
    await expect(
      sessionsService.updateSession(tenantId, thirdSession.id, { status: 'SCHEDULED' }, ownerUserId)
    ).rejects.toThrow(BadRequestException);
    await expect(
      sessionsService.cancelSession(tenantId, thirdSession.id, { cancellationReason: 'Too late' }, ownerUserId)
    ).rejects.toThrow(BadRequestException);

    // 4) Edit the Weekly Slot (shift weekday d1 -> d3, new time 15:00-16:00, new title)
    await batchesService.updateWeeklySlot(
      tenantId,
      batch.id,
      slot.id,
      {
        dayOfWeek: d3,
        startTime: '15:00',
        endTime: '16:00',
        title: 'Synced Shifted Class',
      },
      ownerUserId
    );

    // Re-running generation MUST NOT regenerate cancelled secondSession
    const regen = await batchesService.generateBatchSessionsInternal(tenantId, batch.id, todayUtcDate(26));
    const afterSyncSessions = await prisma.classSessionInstance.findMany({
      where: { batchId: batch.id },
    });

    const firstAfter = afterSyncSessions.find((s) => s.id === firstSession.id)!;
    const secondAfter = afterSyncSessions.find((s) => s.id === secondSession.id)!;
    const thirdAfter = afterSyncSessions.find((s) => s.id === thirdSession.id)!;

    // Preserved untouched override, cancelled, and completed instances
    expect(firstAfter.isManualOverride).toBe(true);
    expect(firstAfter.startTimestamp.getTime()).toBe(rescheduledStart.getTime());
    expect(secondAfter.status).toBe('CANCELLED');
    expect(thirdAfter.status).toBe('COMPLETED');
    // Still only one row for the cancelled occurrence date
    expect(
      afterSyncSessions.filter(
        (s) =>
          s.sourceWeeklySlotId === slot.id &&
          s.recurrenceDate?.toISOString().slice(0, 10) === secondSession.recurrenceDate?.toISOString().slice(0, 10)
      ).length
    ).toBe(1);
    expect(regen.generatedCount).toBe(0);

    // Newly shifted untouched sessions reflect new dayOfWeek & title
    const shiftedSessions = afterSyncSessions.filter(
      (s) => s.sourceWeeklySlotId === slot.id && s.status === 'SCHEDULED' && !s.isManualOverride
    );
    expect(shiftedSessions.length).toBeGreaterThanOrEqual(1);
    expect(shiftedSessions.every((s) => s.sessionDate.getUTCDay() === d3 && s.title === 'Synced Shifted Class')).toBe(
      true
    );

    // Verify audit history recorded for key operations
    const logs = await prisma.auditLog.findMany({
      where: { tenantId, resourceId: { in: [batch.id, slot.id, firstSession.id, secondSession.id, thirdSession.id, makeup.id] } },
    });
    const actions = new Set(logs.map((l) => l.action));
    expect(actions.has('BATCH_PUBLISHED')).toBe(true);
    expect(actions.has('BATCH_WEEKLY_SLOT_UPDATED')).toBe(true);
    expect(actions.has('CLASS_SESSION_RESCHEDULED')).toBe(true);
    expect(actions.has('CLASS_SESSION_TEACHER_SUBSTITUTED')).toBe(true);
    expect(actions.has('CLASS_SESSION_SEQUENCE_UPDATED')).toBe(true);
    expect(actions.has('CLASS_SESSION_CANCELLED')).toBe(true);
    expect(actions.has('CLASS_SESSION_MAKEUP_CREATED')).toBe(true);
    expect(actions.has('CLASS_SESSION_STATUS_UPDATED')).toBe(true);
  });

  it('enforces tenant and branch isolation on Weekly Planner and Sessions, and preserves historical V1 batches', async () => {
    const start = todayUtcDate(1);
    const branchBBatch = await batchesService.createBatch(
      tenantId,
      {
        name: 'Branch B Restricted Cohort',
        branchId: branchBId,
        category: 'OTHER',
        customCategoryLabel: 'Senior Care',
        instructorId: teacherAId,
        startDate: start.toISOString(),
      },
      ownerUserId
    );

    const branchAScope = { allBranches: false, allowedBranchIds: [branchAId] };

    // Cross-tenant access blocked
    await expect(
      batchesService.getWeeklySchedule(otherTenantId, branchBBatch.id)
    ).rejects.toThrow();

    // Branch-scoped manager in Branch A cannot mutate Branch B weekly planner
    await expect(
      batchesService.createWeeklySlot(
        tenantId,
        branchBBatch.id,
        {
          dayOfWeek: weekdayTomorrow(),
          startTime: '10:00',
          endTime: '11:00',
          inheritDefaultSequence: true,
          isActive: true,
        },
        ownerUserId,
        branchAScope
      )
    ).rejects.toThrow(ForbiddenException);

    // Historical V1 compatibility check
    const ct = await classTypesService.createClassType(
      tenantId,
      { name: 'V1 Hatha Classic', category: 'Hatha', level: 'ALL_LEVELS', defaultDurationMins: 60, defaultCapacity: 15, deliveryMode: 'OFFLINE' },
      ownerUserId
    );
    const legacy = await batchesService.createBatch(
      tenantId,
      {
        name: 'Legacy V1 Active Cohort',
        classTypeId: ct.id,
        branchId: branchAId,
        instructorId: teacherBId,
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        startTime: '05:30',
        endTime: '06:30',
        startDate: start.toISOString(),
        capacity: 15,
      },
      ownerUserId
    );
    expect(legacy.batchModelVersion).toBe(1);
    const legacySessions = await sessionsService.getSessions(tenantId, {
      batchId: legacy.id,
      startDate: todayUtcDate(0).toISOString(),
      endDate: todayUtcDate(35).toISOString(),
    });
    expect(legacySessions.length).toBeGreaterThan(0);
    expect(legacySessions.every((s) => s.batchId === legacy.id)).toBe(true);
  });
});
