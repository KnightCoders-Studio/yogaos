import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { prisma, UserRole, MemberStatus } from '@yogaos/database';
import { AuditService } from '../src/common/services/audit.service.js';
import { TIMELINE_SCHEMA_VERSION } from '@yogaos/timeline-engine';
import { CryptoService } from '../src/common/services/crypto.service.js';
import { ConflictValidationService } from '../src/modules/classes/conflict-validation.service.js';
import { SessionsService } from '../src/modules/classes/sessions.service.js';
import { ConductorV2Service } from '../src/modules/conductor/conductor-v2.service.js';
import { OnlineClassroomService } from '../src/modules/bookings/online-classroom.service.js';
import { StudentPortalService } from '../src/modules/students/student-portal.service.js';
import { SessionAttendanceService } from '../src/modules/classes/session-attendance.service.js';

function decodeJwtPayload(token: string): Record<string, any> {
  const part = token.split('.')[1];
  if (!part) throw new Error('Invalid JWT format');
  const padded = part.replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
}

describe('YogaOS Phase 5B: Unified Teacher & Student Backend', () => {
  const audit = new AuditService();
  const crypto = new CryptoService();
  const conflicts = new ConflictValidationService();
  const sessionsService = new SessionsService(conflicts, audit);
  const conductorService = new ConductorV2Service(audit);
  const attendanceService = new SessionAttendanceService(sessionsService, audit);

  let onlineClassroom: OnlineClassroomService;
  let studentPortal: StudentPortalService;

  const savedLiveKitEnv: Record<string, string | undefined> = {};
  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];

  let tenantId: string;
  let otherTenantId: string;
  let branchAId: string;
  let branchBId: string;
  let ownerUserId: string;
  let managerBranchBId: string;
  let teacherUserId: string;
  let subTeacherUserId: string;
  let unassignedTeacherId: string;
  let otherOwnerUserId: string;

  let student1Id: string;
  let student2Id: string;
  let student3Id: string;
  let student1Token: string;
  let student2Token: string;

  let pubSeqVerId: string;
  let overrideSeqVerId: string;
  let draftSeqVerId: string;

  let batchAId: string;
  let sessionTodayOnlineId: string;
  let sessionSubId: string;
  let sessionNoSeqId: string;
  let sessionDraftSeqId: string;
  let sessionOfflineId: string;
  let sessionCancelledId: string;
  let sessionCompletedId: string;
  let sessionMakeupId: string;
  let sessionLifecycleId: string;

  const utcDate = (offsetDays = 0) => {
    const d = new Date();
    d.setUTCHours(0, 0, 0, 0);
    d.setUTCDate(d.getUTCDate() + offsetDays);
    return d;
  };

  const makePortalToken = async (tid: string, sid: string): Promise<string> => {
    const raw = `phase5b-tok-${sid}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    await prisma.studentPortalSession.create({
      data: {
        tenantId: tid,
        studentId: sid,
        tokenHash: crypto.hashToken(raw),
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });
    return raw;
  };

  beforeAll(async () => {
    for (const k of [
      'LIVEKIT_SERVER_URL',
      'LIVEKIT_PUBLIC_URL',
      'LIVEKIT_API_KEY',
      'LIVEKIT_API_SECRET',
    ]) {
      savedLiveKitEnv[k] = process.env[k];
    }
    process.env.LIVEKIT_SERVER_URL = 'http://127.0.0.1:7880';
    process.env.LIVEKIT_PUBLIC_URL = 'ws://127.0.0.1:7880';
    process.env.LIVEKIT_API_KEY = 'phase5b_test_key';
    process.env.LIVEKIT_API_SECRET = 'phase5b_test_secret_with_at_least_32_chars!';

    onlineClassroom = new OnlineClassroomService(crypto);
    studentPortal = new StudentPortalService(
      crypto,
      null as any,
      null as any,
      onlineClassroom
    );

    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const [org, otherOrg] = await Promise.all([
      prisma.organization.create({
        data: {
          name: `V2 Phase5B Studio ${suffix}`,
          slug: `v2-p5b-${suffix}`,
          currency: 'INR',
          timezone: 'Asia/Kolkata',
        },
      }),
      prisma.organization.create({
        data: {
          name: `V2 Phase5B Other ${suffix}`,
          slug: `v2-p5b-other-${suffix}`,
          currency: 'INR',
          timezone: 'Asia/Kolkata',
        },
      }),
    ]);
    tenantId = org.id;
    otherTenantId = otherOrg.id;
    createdOrgIds.push(tenantId, otherTenantId);

    const [owner, mgrB, teacher, subTeacher, unassigned, otherOwner] = await Promise.all([
      prisma.user.create({
        data: { email: `owner-${suffix}@p5b.test`, fullName: 'P5B Owner', isEmailVerified: true },
      }),
      prisma.user.create({
        data: { email: `mgrb-${suffix}@p5b.test`, fullName: 'Branch B Manager', isEmailVerified: true },
      }),
      prisma.user.create({
        data: { email: `teacher-${suffix}@p5b.test`, fullName: 'Primary Teacher', isEmailVerified: true },
      }),
      prisma.user.create({
        data: { email: `sub-${suffix}@p5b.test`, fullName: 'Substitute Teacher', isEmailVerified: true },
      }),
      prisma.user.create({
        data: { email: `unassigned-${suffix}@p5b.test`, fullName: 'Unassigned Teacher', isEmailVerified: true },
      }),
      prisma.user.create({
        data: { email: `otherowner-${suffix}@p5b.test`, fullName: 'Other Owner', isEmailVerified: true },
      }),
    ]);
    ownerUserId = owner.id;
    managerBranchBId = mgrB.id;
    teacherUserId = teacher.id;
    subTeacherUserId = subTeacher.id;
    unassignedTeacherId = unassigned.id;
    otherOwnerUserId = otherOwner.id;
    createdUserIds.push(
      ownerUserId,
      managerBranchBId,
      teacherUserId,
      subTeacherUserId,
      unassignedTeacherId,
      otherOwnerUserId
    );

    const [bA, bB] = await Promise.all([
      prisma.branch.create({
        data: {
          tenantId,
          name: 'Branch A',
          slug: `p5b-a-${suffix}`,
          streetAddress: '1 Main St',
          city: 'Bengaluru',
          state: 'Karnataka',
          stateCode: '29',
          postalCode: '560038',
          phone: '+918044440001',
          email: `ba-${suffix}@p5b.test`,
        },
      }),
      prisma.branch.create({
        data: {
          tenantId,
          name: 'Branch B',
          slug: `p5b-b-${suffix}`,
          streetAddress: '2 Main St',
          city: 'Bengaluru',
          state: 'Karnataka',
          stateCode: '29',
          postalCode: '560034',
          phone: '+918044440002',
          email: `bb-${suffix}@p5b.test`,
        },
      }),
    ]);
    branchAId = bA.id;
    branchBId = bB.id;

    await prisma.organizationMember.createMany({
      data: [
        { tenantId, userId: ownerUserId, role: UserRole.OWNER, status: MemberStatus.ACTIVE, allBranches: true },
        { tenantId, userId: managerBranchBId, role: UserRole.MANAGER, status: MemberStatus.ACTIVE, allBranches: false },
        { tenantId, userId: teacherUserId, role: UserRole.INSTRUCTOR, status: MemberStatus.ACTIVE, allBranches: true },
        { tenantId, userId: subTeacherUserId, role: UserRole.INSTRUCTOR, status: MemberStatus.ACTIVE, allBranches: true },
        { tenantId, userId: unassignedTeacherId, role: UserRole.INSTRUCTOR, status: MemberStatus.ACTIVE, allBranches: true },
        { tenantId: otherTenantId, userId: otherOwnerUserId, role: UserRole.OWNER, status: MemberStatus.ACTIVE, allBranches: true },
      ],
    });

    const mgrMember = await prisma.organizationMember.findFirstOrThrow({
      where: { tenantId, userId: managerBranchBId },
    });
    await prisma.organizationMemberBranch.create({
      data: {
        memberId: mgrMember.id,
        branchId: branchBId,
      },
    });

    // Studio V3 Sequences (published, override, draft)
    const seqDef = await prisma.sequence.create({
      data: {
        tenantId,
        title: 'Morning Vinyasa Flow',
        status: 'PUBLISHED',
        creatorUserId: ownerUserId,
      },
    });
    const draftDef = await prisma.sequence.create({
      data: {
        tenantId,
        title: 'Draft Sequence',
        status: 'DRAFT',
        creatorUserId: ownerUserId,
      },
    });

    const validTimeline = {
      schemaVersion: TIMELINE_SCHEMA_VERSION,
      groups: [],
      items: [],
      totalDurationMs: 60000,
    };

    const [pubVer, overrideVer, draftVer] = await Promise.all([
      prisma.sequenceVersion.create({
        data: {
          tenantId,
          sequenceId: seqDef.id,
          versionNumber: 1,
          status: 'PUBLISHED',
          builderVersion: 2,
          notes: 'Morning Vinyasa v1',
          publishedAt: new Date(),
          totalEstimatedDurationSecs: 3600,
          timelineSnapshot: validTimeline,
        },
      }),
      prisma.sequenceVersion.create({
        data: {
          tenantId,
          sequenceId: seqDef.id,
          versionNumber: 2,
          status: 'PUBLISHED',
          builderVersion: 2,
          notes: 'Morning Vinyasa Override v2',
          publishedAt: new Date(),
          totalEstimatedDurationSecs: 3600,
          timelineSnapshot: validTimeline,
        },
      }),
      prisma.sequenceVersion.create({
        data: {
          tenantId,
          sequenceId: draftDef.id,
          versionNumber: 1,
          status: 'DRAFT',
          builderVersion: 2,
          notes: 'Unpublished Draft v1',
          totalEstimatedDurationSecs: 1800,
          timelineSnapshot: validTimeline,
        },
      }),
    ]);
    pubSeqVerId = pubVer.id;
    overrideSeqVerId = overrideVer.id;
    draftSeqVerId = draftVer.id;

    // Students
    const [s1, s2, s3] = await Promise.all([
      prisma.student.create({
        data: {
          tenantId,
          homeBranchId: branchAId,
          fullName: 'Aarav Active',
          mobilePhone: `+9198000${suffix.slice(0, 5)}1`,
          status: 'ACTIVE',
          emergencyContactName: 'Aarav Parent',
          emergencyContactRelation: 'Parent',
          emergencyContactPhone: '+919800000011',
        },
      }),
      prisma.student.create({
        data: {
          tenantId,
          homeBranchId: branchAId,
          fullName: 'Meera Paused',
          mobilePhone: `+9198000${suffix.slice(0, 5)}2`,
          status: 'ACTIVE',
          emergencyContactName: 'Meera Parent',
          emergencyContactRelation: 'Parent',
          emergencyContactPhone: '+919800000022',
        },
      }),
      prisma.student.create({
        data: {
          tenantId,
          homeBranchId: branchAId,
          fullName: 'Private Other Student',
          mobilePhone: `+9198000${suffix.slice(0, 5)}3`,
          status: 'ACTIVE',
          hasHealthAlert: true,
          emergencyContactName: 'Secret Guardian',
          emergencyContactRelation: 'Guardian',
          emergencyContactPhone: '+919999988888',
        },
      }),
    ]);
    student1Id = s1.id;
    student2Id = s2.id;
    student3Id = s3.id;

    [student1Token, student2Token] = await Promise.all([
      makePortalToken(tenantId, student1Id),
      makePortalToken(tenantId, student2Id),
    ]);

    // V2 Batch + Weekly Slot
    const batch = await prisma.classBatch.create({
      data: {
        tenantId,
        branchId: branchAId,
        name: 'Sunrise Vinyasa V2',
        description: 'Batch-centric daily flow',
        category: 'PRACTICING',
        deliveryMode: 'ONLINE',
        status: 'PUBLISHED',
        startDate: utcDate(-10),
        endDate: utcDate(30),
        daysOfWeek: [1, 3, 5],
        startTime: '06:30',
        endTime: '07:30',
        capacity: 20,
        instructorId: teacherUserId,
        defaultSequenceVersionId: pubSeqVerId,
        batchModelVersion: 2,
      },
    });
    batchAId = batch.id;

    await prisma.batchWeeklySlot.create({
      data: {
        tenantId,
        batchId: batchAId,
        dayOfWeek: 1,
        startTime: '06:30',
        endTime: '07:30',
        title: 'Monday Morning Flow',
        isActive: true,
      },
    });

    // Enrollments
    await prisma.batchEnrollment.createMany({
      data: [
        {
          tenantId,
          branchId: branchAId,
          batchId: batchAId,
          studentId: student1Id,
          status: 'ACTIVE',
          enrolledAt: utcDate(-5),
          startDate: utcDate(-5),
          endDate: utcDate(30),
        },
        {
          tenantId,
          branchId: branchAId,
          batchId: batchAId,
          studentId: student2Id,
          status: 'PAUSED',
          enrolledAt: utcDate(-5),
          startDate: utcDate(-5),
          endDate: utcDate(30),
        },
      ],
    });

    const s1Enrollment = await prisma.batchEnrollment.findFirstOrThrow({
      where: { tenantId, batchId: batchAId, studentId: student1Id },
    });

    const now = new Date();
    const todayStart = new Date(now.getTime() - 5 * 60 * 1000);
    const todayEnd = new Date(now.getTime() + 55 * 60 * 1000);

    const makeSession = (data: {
      offsetDays: number;
      startTime?: Date;
      endTime?: Date;
      deliveryMode?: 'ONLINE' | 'OFFLINE' | 'HYBRID';
      status?: 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
      instructorId?: string;
      attachedSequenceVersionId?: string | null;
      title?: string;
      isMakeup?: boolean;
      originalSessionId?: string | null;
      cancellationReason?: string | null;
    }) => {
      const start = data.startTime ?? new Date(utcDate(data.offsetDays).getTime() + 6.5 * 3600 * 1000);
      const end = data.endTime ?? new Date(start.getTime() + 60 * 60 * 1000);
      return prisma.classSessionInstance.create({
        data: {
          tenantId,
          branchId: branchAId,
          batchId: batchAId,
          sessionDate: utcDate(data.offsetDays),
          recurrenceDate: utcDate(data.offsetDays),
          startTimestamp: start,
          endTimestamp: end,
          deliveryMode: data.deliveryMode ?? 'ONLINE',
          status: data.status ?? 'SCHEDULED',
          instructorId: data.instructorId ?? teacherUserId,
          attachedSequenceVersionId: data.attachedSequenceVersionId ?? null,
          title: data.title ?? null,
          isMakeup: data.isMakeup ?? false,
          originalSessionId: data.originalSessionId ?? null,
          cancellationReason: data.cancellationReason ?? null,
        },
      });
    };

    const sToday = await makeSession({
      offsetDays: 0,
      startTime: todayStart,
      endTime: todayEnd,
      deliveryMode: 'ONLINE',
      status: 'SCHEDULED',
      instructorId: teacherUserId,
      attachedSequenceVersionId: overrideSeqVerId,
      title: 'Live Today Override',
    });
    sessionTodayOnlineId = sToday.id;

    const sSub = await makeSession({
      offsetDays: 1,
      deliveryMode: 'HYBRID',
      instructorId: subTeacherUserId,
      attachedSequenceVersionId: pubSeqVerId,
      title: 'Substitute Covered Class',
    });
    sessionSubId = sSub.id;

    const sNoSeq = await makeSession({
      offsetDays: 2,
      deliveryMode: 'ONLINE',
      instructorId: teacherUserId,
      attachedSequenceVersionId: null,
    });
    sessionNoSeqId = sNoSeq.id;

    const sDraftSeq = await makeSession({
      offsetDays: 3,
      deliveryMode: 'ONLINE',
      instructorId: teacherUserId,
      attachedSequenceVersionId: draftSeqVerId,
    });
    sessionDraftSeqId = sDraftSeq.id;

    const sOffline = await makeSession({
      offsetDays: 4,
      deliveryMode: 'OFFLINE',
      instructorId: teacherUserId,
    });
    sessionOfflineId = sOffline.id;

    const sCancelled = await makeSession({
      offsetDays: 5,
      deliveryMode: 'ONLINE',
      status: 'CANCELLED',
      cancellationReason: 'Festival holiday',
      instructorId: teacherUserId,
    });
    sessionCancelledId = sCancelled.id;

    const sCompleted = await makeSession({
      offsetDays: -1,
      deliveryMode: 'ONLINE',
      status: 'COMPLETED',
      instructorId: teacherUserId,
    });
    sessionCompletedId = sCompleted.id;

    const sMakeup = await makeSession({
      offsetDays: 6,
      deliveryMode: 'ONLINE',
      isMakeup: true,
      originalSessionId: sessionCancelledId,
      instructorId: teacherUserId,
      title: 'Makeup Flow',
    });
    sessionMakeupId = sMakeup.id;

    const sLifecycle = await makeSession({
      offsetDays: 7,
      deliveryMode: 'ONLINE',
      status: 'SCHEDULED',
      instructorId: teacherUserId,
    });
    sessionLifecycleId = sLifecycle.id;

    // One authoritative SessionAttendance record for student1 on completed session
    await prisma.sessionAttendance.create({
      data: {
        tenantId,
        batchEnrollmentId: s1Enrollment.id,
        studentId: student1Id,
        sessionInstanceId: sessionCompletedId,
        status: 'PRESENT',
        recordedByUserId: teacherUserId,
      },
    });
  });

  afterAll(async () => {
    for (const [k, v] of Object.entries(savedLiveKitEnv)) {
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
      where: { slug: { startsWith: 'v2-p5b-' } },
      select: { slug: true },
    });
    expect(leftovers).toEqual([]);
  });

  describe('1. Conductor V2 Class Session Bridge & Authorization', () => {
    it('launches idempotently using the class session override sequence', async () => {
      const first = await conductorService.launchForClassSession(
        tenantId,
        sessionTodayOnlineId,
        teacherUserId,
        UserRole.INSTRUCTOR,
        { allBranches: true, allowedBranchIds: [] }
      );
      expect(first.session.classSessionId).toBe(sessionTodayOnlineId);
      expect(first.session.sequenceVersionId).toBe(overrideSeqVerId);

      const second = await conductorService.launchForClassSession(
        tenantId,
        sessionTodayOnlineId,
        teacherUserId,
        UserRole.INSTRUCTOR,
        { allBranches: true, allowedBranchIds: [] }
      );
      expect(second.session.id).toBe(first.session.id);

      const dbCount = await prisma.conductorV2Session.count({
        where: { tenantId, classSessionId: sessionTodayOnlineId },
      });
      expect(dbCount).toBe(1);
    });

    it('preserves standalone Conductor V2 sessions with null classSessionId', async () => {
      const standalone = await conductorService.create(tenantId, teacherUserId, pubSeqVerId);
      expect(standalone.session.classSessionId).toBeNull();
      expect(standalone.session.sequenceVersionId).toBe(pubSeqVerId);
    });

    it('rejects missing sequence, unpublished sequence, and cancelled classes', async () => {
      await expect(
        conductorService.launchForClassSession(
          tenantId,
          sessionNoSeqId,
          teacherUserId,
          UserRole.INSTRUCTOR,
          { allBranches: true, allowedBranchIds: [] }
        )
      ).rejects.toThrow(BadRequestException);

      await expect(
        conductorService.launchForClassSession(
          tenantId,
          sessionDraftSeqId,
          teacherUserId,
          UserRole.INSTRUCTOR,
          { allBranches: true, allowedBranchIds: [] }
        )
      ).rejects.toThrow(BadRequestException);

      await expect(
        conductorService.launchForClassSession(
          tenantId,
          sessionCancelledId,
          teacherUserId,
          UserRole.INSTRUCTOR,
          { allBranches: true, allowedBranchIds: [] }
        )
      ).rejects.toThrow(BadRequestException);
    });

    it('enforces assigned/substitute teacher, branch-scoped manager, and tenant isolation', async () => {
      // Substitute teacher can launch their assigned session
      const subRes = await conductorService.launchForClassSession(
        tenantId,
        sessionSubId,
        subTeacherUserId,
        UserRole.INSTRUCTOR,
        { allBranches: true, allowedBranchIds: [] }
      );
      expect(subRes.session.classSessionId).toBe(sessionSubId);

      // Unassigned teacher is blocked from launch, get, and act
      await expect(
        conductorService.launchForClassSession(
          tenantId,
          sessionSubId,
          unassignedTeacherId,
          UserRole.INSTRUCTOR,
          { allBranches: true, allowedBranchIds: [] }
        )
      ).rejects.toThrow(ForbiddenException);

      await expect(
        conductorService.get(tenantId, subRes.session.id, {
          userId: unassignedTeacherId,
          role: UserRole.INSTRUCTOR,
          branchScope: { allBranches: true, allowedBranchIds: [] },
        })
      ).rejects.toThrow(ForbiddenException);

      await expect(
        conductorService.act(
          tenantId,
          subRes.session.id,
          { action: 'START' },
          {
            userId: unassignedTeacherId,
            role: UserRole.INSTRUCTOR,
            branchScope: { allBranches: true, allowedBranchIds: [] },
          }
        )
      ).rejects.toThrow(ForbiddenException);

      // Manager restricted to Branch B cannot launch Branch A class
      await expect(
        conductorService.launchForClassSession(
          tenantId,
          sessionSubId,
          managerBranchBId,
          UserRole.MANAGER,
          { allBranches: false, allowedBranchIds: [branchBId] }
        )
      ).rejects.toThrow(ForbiddenException);

      // Cross-tenant owner gets NotFound
      await expect(
        conductorService.launchForClassSession(
          otherTenantId,
          sessionSubId,
          otherOwnerUserId,
          UserRole.OWNER,
          { allBranches: true, allowedBranchIds: [] }
        )
      ).rejects.toThrow(NotFoundException);

      // OWNER with allBranches can read and act
      const started = await conductorService.act(
        tenantId,
        subRes.session.id,
        { action: 'START' },
        {
          userId: ownerUserId,
          role: UserRole.OWNER,
          branchScope: { allBranches: true, allowedBranchIds: [] },
        }
      );
      expect(started.session.status).toBe('RUNNING');
    });
  });

  describe('2. Class Session Lifecycle (No Auto Booking/Attendance)', () => {
    it('enforces SCHEDULED -> IN_PROGRESS -> COMPLETED and rejects invalid/cancelled transitions', async () => {
      const bookingsBefore = await prisma.booking.count({ where: { tenantId } });
      const attBefore = await prisma.sessionAttendance.count({ where: { tenantId } });

      // Cancelled session transition to IN_PROGRESS rejected
      await expect(
        sessionsService.updateSession(tenantId, sessionCancelledId, { status: 'IN_PROGRESS' }, teacherUserId)
      ).rejects.toThrow(BadRequestException);

      const started = await sessionsService.updateSession(
        tenantId,
        sessionLifecycleId,
        { status: 'IN_PROGRESS' },
        teacherUserId
      );
      expect(started.status).toBe('IN_PROGRESS');

      const completed = await sessionsService.updateSession(
        tenantId,
        sessionLifecycleId,
        { status: 'COMPLETED' },
        teacherUserId
      );
      expect(completed.status).toBe('COMPLETED');

      // Reopening COMPLETED -> IN_PROGRESS rejected
      await expect(
        sessionsService.updateSession(tenantId, sessionLifecycleId, { status: 'IN_PROGRESS' }, teacherUserId)
      ).rejects.toThrow(BadRequestException);

      expect(await prisma.booking.count({ where: { tenantId } })).toBe(bookingsBefore);
      expect(await prisma.sessionAttendance.count({ where: { tenantId } })).toBe(attBefore);
    });
  });

  describe('3. Teacher Hub API (getInstructorHub)', () => {
    it('returns batches, today/upcoming/completed sessions, substitute flag, and actions', async () => {
      const primaryHub = await sessionsService.getInstructorHub(tenantId, teacherUserId);
      expect(primaryHub.myBatches?.some((b) => b.id === batchAId)).toBe(true);
      expect(primaryHub.todaySessions?.some((s) => s.id === sessionTodayOnlineId)).toBe(true);
      expect(primaryHub.recentCompletedSessions.some((s) => s.id === sessionCompletedId)).toBe(true);

      const todayItem = primaryHub.todaySessions?.find((s) => s.id === sessionTodayOnlineId);
      expect(todayItem?.isSubstitute).toBe(false);
      expect(todayItem?.conductorV2SessionId).toBeTruthy();
      expect(todayItem?.actions?.canLaunchSequence).toBe(true);
      expect(todayItem?.actions?.canJoinLive).toBe(true);
      expect(todayItem?.actions?.canTakeAttendance).toBe(true);

      const subHub = await sessionsService.getInstructorHub(tenantId, subTeacherUserId);
      const subItem = subHub.upcomingSessions.find((s) => s.id === sessionSubId);
      expect(subItem).toBeDefined();
      expect(subItem?.isSubstitute).toBe(true);
    });
  });

  describe('4. Student V2 Dashboard & Privacy Scoping', () => {
    it('returns enrolled batches, weekly slots, sessions, attendance summary, and leaks no staff/other-student data', async () => {
      const dash = await studentPortal.getV2Dashboard(student1Token);
      expect(dash.enrollments.length).toBe(1);
      expect(dash.enrollments[0].batchId).toBe(batchAId);
      expect(dash.enrollments[0].weeklySlots.length).toBe(1);

      expect(dash.upcomingSessions.some((s) => s.id === sessionTodayOnlineId)).toBe(true);
      expect(dash.upcomingSessions.some((s) => s.id === sessionCancelledId)).toBe(true);
      expect(dash.upcomingSessions.some((s) => s.id === sessionMakeupId)).toBe(true);

      const liveToday = dash.upcomingSessions.find((s) => s.id === sessionTodayOnlineId);
      expect(liveToday?.canJoinLive).toBe(true);
      expect(dash.nextClass?.id).toBe(sessionTodayOnlineId);

      expect(dash.attendanceSummary.present).toBe(1);
      expect(dash.attendanceSummary.totalMarked).toBe(1);

      const serialized = JSON.stringify(dash);
      expect(serialized).not.toContain('hasHealthAlert');
      expect(dash.student.emergencyContactName).toBe('Aarav Parent'); // their own contact only
      expect(serialized).not.toContain('Meera Parent');
      expect(serialized).not.toContain('Secret Guardian');
      expect(serialized).not.toContain('Private Other Student');
      expect(serialized).not.toContain('Meera Paused');
    });
  });

  describe('5. Enrollment-Based Student LiveKit Access & Attendance Independence', () => {
    it('issues participant-only LiveKit token for ACTIVE enrolled student without creating Booking or Attendance', async () => {
      const bookingsBefore = await prisma.booking.count({ where: { tenantId } });
      const attBefore = await prisma.sessionAttendance.count({ where: { tenantId } });

      const access = await studentPortal.getEnrolledStudentVideoAccess(
        student1Token,
        sessionTodayOnlineId
      );
      expect(access.serverUrl).toBe('ws://127.0.0.1:7880');
      expect(access.token).toBeTruthy();

      const claims = decodeJwtPayload(access.token);
      expect(claims.video?.room).toBe(`yogaos-class-${sessionTodayOnlineId}`);
      expect(claims.video?.canPublishData).toBe(false);
      expect(claims.video?.canPublishSources).toContain('camera');
      expect(claims.video?.canPublishSources).toContain('microphone');
      expect(claims.video?.canPublishSources).not.toContain('screen_share');

      // Zero bookings or attendance created automatically on LiveKit join
      expect(await prisma.booking.count({ where: { tenantId } })).toBe(bookingsBefore);
      expect(await prisma.sessionAttendance.count({ where: { tenantId } })).toBe(attBefore);
    });

    it('rejects PAUSED enrollment, OFFLINE class, and CANCELLED class', async () => {
      await expect(
        studentPortal.getEnrolledStudentVideoAccess(student2Token, sessionTodayOnlineId)
      ).rejects.toThrow(ForbiddenException);

      await expect(
        studentPortal.getEnrolledStudentVideoAccess(student1Token, sessionOfflineId)
      ).rejects.toThrow(BadRequestException);

      await expect(
        studentPortal.getEnrolledStudentVideoAccess(student1Token, sessionCancelledId)
      ).rejects.toThrow(BadRequestException);
    });

    it('serves V2 session roster independent of Booking', async () => {
      const roster = await attendanceService.getSessionRoster(tenantId, sessionTodayOnlineId, {
        allBranches: true,
        allowedBranchIds: [],
      });
      expect(roster.eligibleStudents.some((r) => r.studentId === student1Id)).toBe(true);
      expect(roster.eligibleStudents.some((r) => r.studentId === student2Id)).toBe(false);
    });
  });
});
