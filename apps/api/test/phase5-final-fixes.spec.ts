import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { prisma, UserRole, MemberStatus } from '@yogaos/database';
import { TIMELINE_SCHEMA_VERSION } from '@yogaos/timeline-engine';
import { AuditService } from '../src/common/services/audit.service.js';
import { CryptoService } from '../src/common/services/crypto.service.js';
import { ConflictValidationService } from '../src/modules/classes/conflict-validation.service.js';
import { SessionsController } from '../src/modules/classes/sessions.controller.js';
import { SessionsService } from '../src/modules/classes/sessions.service.js';
import { SessionAttendanceService } from '../src/modules/classes/session-attendance.service.js';
import { ConductorV2Service } from '../src/modules/conductor/conductor-v2.service.js';
import { OnlineClassroomService } from '../src/modules/bookings/online-classroom.service.js';
import { StudentPortalService } from '../src/modules/students/student-portal.service.js';

describe('YogaOS Phase 5 Final Fixes: Attendance Idempotency, Practice Sequences & Live Presentation', () => {
  const audit = new AuditService();
  const crypto = new CryptoService();
  const conflicts = new ConflictValidationService();
  const sessionsService = new SessionsService(conflicts, audit);
  const attendanceService = new SessionAttendanceService(sessionsService, audit);
  const conductorService = new ConductorV2Service(audit);
  const onlineClassroom = new OnlineClassroomService(crypto);
  const portalService = new StudentPortalService(
    crypto,
    null as any,
    null as any,
    onlineClassroom,
    audit,
    attendanceService
  );

  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];
  let tenantId: string;
  let branchId: string;
  let teacherId: string;
  let studentId: string;
  let otherStudentId: string;
  let studentToken: string;
  let otherStudentToken: string;
  let batchId: string;
  let sessionId: string;
  let draftSessionId: string;
  let pubSeqVerId: string;

  const utcDate = (offsetDays = 0) => {
    const d = new Date();
    d.setUTCHours(0, 0, 0, 0);
    d.setUTCDate(d.getUTCDate() + offsetDays);
    return d;
  };

  beforeAll(async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const org = await prisma.organization.create({
      data: { name: `Final Fixes ${suffix}`, slug: `v2-ff-${suffix}`, currency: 'INR', timezone: 'Asia/Kolkata' },
    });
    tenantId = org.id;
    createdOrgIds.push(tenantId);

    const teacher = await prisma.user.create({
      data: { email: `teacher-${suffix}@ff.test`, fullName: 'Teacher FF', isEmailVerified: true },
    });
    teacherId = teacher.id;
    createdUserIds.push(teacherId);

    await prisma.organizationMember.create({
      data: { tenantId, userId: teacherId, role: UserRole.INSTRUCTOR, status: MemberStatus.ACTIVE, allBranches: true },
    });

    const branch = await prisma.branch.create({
      data: {
        tenantId,
        name: 'FF Branch',
        slug: `ff-b-${suffix}`,
        streetAddress: '1 St',
        city: 'Bengaluru',
        state: 'Karnataka',
        stateCode: '29',
        postalCode: '560038',
        phone: '+918011112222',
        email: `b-${suffix}@ff.test`,
      },
    });
    branchId = branch.id;

    const seq = await prisma.sequence.create({
      data: { tenantId, title: 'Surya Practice', status: 'PUBLISHED', creatorUserId: teacherId },
    });
    const draftSeq = await prisma.sequence.create({
      data: { tenantId, title: 'Secret Draft', status: 'DRAFT', creatorUserId: teacherId },
    });

    const timeline = {
      schemaVersion: TIMELINE_SCHEMA_VERSION,
      groups: [],
      items: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          type: 'TIMER',
          track: 'elements',
          label: 'Mountain Pose',
          startMs: 0,
          durationMs: 60000,
          laneIndex: 0,
          keyframes: [],
          config: { mode: 'COUNTDOWN', title: 'Mountain Pose', durationMs: 60000 },
        },
        {
          id: '22222222-2222-4222-8222-222222222222',
          type: 'TIMER',
          track: 'elements',
          label: 'Sun Salutation',
          startMs: 60000,
          durationMs: 120000,
          laneIndex: 0,
          keyframes: [],
          config: { mode: 'COUNTDOWN', title: 'Sun Salutation', durationMs: 120000 },
        },
      ],
      totalDurationMs: 180000,
    };

    const [pubVer, draftVer] = await Promise.all([
      prisma.sequenceVersion.create({
        data: {
          tenantId,
          sequenceId: seq.id,
          versionNumber: 1,
          status: 'PUBLISHED',
          builderVersion: 2,
          publishedAt: new Date(),
          totalEstimatedDurationSecs: 180,
          timelineSnapshot: timeline,
        },
      }),
      prisma.sequenceVersion.create({
        data: {
          tenantId,
          sequenceId: draftSeq.id,
          versionNumber: 1,
          status: 'DRAFT',
          builderVersion: 2,
          totalEstimatedDurationSecs: 60,
          timelineSnapshot: timeline,
        },
      }),
    ]);
    pubSeqVerId = pubVer.id;

    const [s1, s2] = await Promise.all([
      prisma.student.create({
        data: {
          tenantId,
          homeBranchId: branchId,
          fullName: 'Enrolled Student',
          mobilePhone: `+9199333${suffix.slice(0, 5)}1`,
          status: 'ACTIVE',
          emergencyContactName: 'P',
          emergencyContactRelation: 'P',
          emergencyContactPhone: '+919900000001',
        },
      }),
      prisma.student.create({
        data: {
          tenantId,
          homeBranchId: branchId,
          fullName: 'Not Enrolled Student',
          mobilePhone: `+9199333${suffix.slice(0, 5)}2`,
          status: 'ACTIVE',
          emergencyContactName: 'P',
          emergencyContactRelation: 'P',
          emergencyContactPhone: '+919900000002',
        },
      }),
    ]);
    studentId = s1.id;
    otherStudentId = s2.id;

    studentToken = `ff-tok-1-${suffix}`;
    otherStudentToken = `ff-tok-2-${suffix}`;
    await prisma.studentPortalSession.createMany({
      data: [
        { tenantId, studentId, tokenHash: crypto.hashToken(studentToken), expiresAt: new Date(Date.now() + 3600_000) },
        { tenantId, studentId: otherStudentId, tokenHash: crypto.hashToken(otherStudentToken), expiresAt: new Date(Date.now() + 3600_000) },
      ],
    });

    const batch = await prisma.classBatch.create({
      data: {
        tenantId,
        branchId,
        name: 'FF Batch',
        category: 'PRACTICING',
        deliveryMode: 'ONLINE',
        status: 'PUBLISHED',
        batchModelVersion: 2,
        startDate: utcDate(-5),
        endDate: utcDate(30),
        daysOfWeek: [1, 3, 5],
        startTime: '07:00',
        endTime: '08:00',
        capacity: 20,
        instructorId: teacherId,
        defaultSequenceVersionId: pubSeqVerId,
      },
    });
    batchId = batch.id;

    await prisma.batchEnrollment.create({
      data: {
        tenantId,
        branchId,
        batchId,
        studentId,
        status: 'ACTIVE',
        enrolledAt: utcDate(-3),
        startDate: utcDate(-3),
        endDate: utcDate(30),
      },
    });

    const [sPub, sDraft] = await Promise.all([
      prisma.classSessionInstance.create({
        data: {
          tenantId,
          branchId,
          batchId,
          sessionDate: utcDate(0),
          recurrenceDate: utcDate(0),
          startTimestamp: new Date(),
          endTimestamp: new Date(Date.now() + 3600_000),
          deliveryMode: 'ONLINE',
          status: 'SCHEDULED',
          instructorId: teacherId,
          attachedSequenceVersionId: pubSeqVerId,
          title: 'Live Practice Class',
        },
      }),
      prisma.classSessionInstance.create({
        data: {
          tenantId,
          branchId,
          batchId,
          sessionDate: utcDate(1),
          recurrenceDate: utcDate(1),
          startTimestamp: new Date(Date.now() + 86400_000),
          endTimestamp: new Date(Date.now() + 90000_000),
          deliveryMode: 'ONLINE',
          status: 'SCHEDULED',
          instructorId: teacherId,
          attachedSequenceVersionId: draftVer.id,
          title: 'Unpublished Draft Class',
        },
      }),
    ]);
    sessionId = sPub.id;
    draftSessionId = sDraft.id;
  });

  afterAll(async () => {
    if (createdOrgIds.length > 0) {
      await prisma.organization.deleteMany({ where: { id: { in: createdOrgIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
  });

  it('Issue 2: enforces single attendance row, skips duplicate audit on repeat, and updates cleanly on correction', async () => {
    const scope = { allBranches: true, allowedBranchIds: [] };

    await attendanceService.markAttendance(tenantId, sessionId, studentId, { status: 'PRESENT' }, teacherId, scope);
    await attendanceService.markAttendance(tenantId, sessionId, studentId, { status: 'PRESENT' }, teacherId, scope);
    await Promise.all([
      attendanceService.markAttendance(tenantId, sessionId, studentId, { status: 'PRESENT' }, teacherId, scope),
      attendanceService.markAttendance(tenantId, sessionId, studentId, { status: 'PRESENT' }, teacherId, scope),
    ]);

    expect(await prisma.sessionAttendance.count({ where: { tenantId, sessionInstanceId: sessionId, studentId } })).toBe(1);
    const initialAudits = await prisma.auditLog.count({
      where: { tenantId, resourceId: sessionId, action: 'SESSION_ATTENDANCE_MARKED' },
    });
    expect(initialAudits).toBe(1);

    // Correction PRESENT -> ABSENT updates existing row
    await attendanceService.markAttendance(tenantId, sessionId, studentId, { status: 'ABSENT' }, teacherId, scope);
    const rows = await prisma.sessionAttendance.findMany({ where: { tenantId, sessionInstanceId: sessionId, studentId } });
    expect(rows.length).toBe(1);
    expect(rows[0].status).toBe('ABSENT');
  });

  it('Issue 4: allows enrolled student read-only published Sequence view and blocks unpublished/un-enrolled access', async () => {
    const view = await portalService.getSessionSequenceForStudent(studentToken, sessionId);
    expect(view.readOnly).toBe(true);
    expect(view.sequenceTitle).toBe('Surya Practice');
    expect(view.items.length).toBe(2);

    // Non-enrolled student rejected
    await expect(
      portalService.getSessionSequenceForStudent(otherStudentToken, sessionId)
    ).rejects.toThrow(BadRequestException);

    // Unpublished draft sequence rejected
    await expect(
      portalService.getSessionSequenceForStudent(studentToken, draftSessionId)
    ).rejects.toThrow(NotFoundException);
  });

  it('Issue 5: syncs live Teacher-to-Student Conductor V2 presentation read-only and ends on completion', async () => {
    const scope = { allBranches: true, allowedBranchIds: [] };
    const launched = await conductorService.launchForClassSession(tenantId, sessionId, teacherId, UserRole.INSTRUCTOR, scope);

    // Teacher starts & seeks into step 2
    await conductorService.act(tenantId, launched.session.id, { action: 'START' }, { userId: teacherId, role: UserRole.INSTRUCTOR, branchScope: scope });
    await conductorService.act(tenantId, launched.session.id, { action: 'SEEK', positionMs: 65000 }, { userId: teacherId, role: UserRole.INSTRUCTOR, branchScope: scope });

    const live = await portalService.getLivePresentationForStudent(studentToken, sessionId);
    expect(live.readOnly).toBe(true);
    expect(live.active).toBe(true);
    expect(live.conductorStatus).toBe('RUNNING');
    expect(live.activeStep?.title).toBe('Sun Salutation');
    expect(live.display?.session.id).toBe(launched.session.id);
    expect(live.display?.session.timeline).toEqual((await conductorService.get(tenantId, launched.session.id)).session.timeline);

    // Non-enrolled student blocked from live presentation
    await expect(
      portalService.getLivePresentationForStudent(otherStudentToken, sessionId)
    ).rejects.toThrow(BadRequestException);

    // Teacher completes -> Student sees presentation ended
    await conductorService.act(tenantId, launched.session.id, { action: 'COMPLETE' }, { userId: teacherId, role: UserRole.INSTRUCTOR, branchScope: scope });
    const ended = await portalService.getLivePresentationForStudent(studentToken, sessionId);
    expect(ended.active).toBe(false);
    expect(ended.conductorStatus).toBe('COMPLETED');
  });
  it('enforces per-class access and verifies the connected participant before attendance', async () => {
    const config = { classTimeAccess: false, viewSequence: false, livePresentation: false };
    await prisma.classSessionInstance.update({ where: { id: sessionId }, data: { studentAccessConfig: config } });
    await expect(portalService.getSessionSequenceForStudent(studentToken, sessionId)).rejects.toThrow();
    await expect(portalService.getLivePresentationForStudent(studentToken, sessionId)).rejects.toThrow();
    await expect(portalService.getEnrolledStudentVideoAccess(studentToken, sessionId)).rejects.toThrow();
    const dashboard = await portalService.getV2Dashboard(studentToken);
    expect(dashboard.upcomingSessions.find(s => s.id === sessionId)?.studentAccess).toEqual(config);
    await prisma.classSessionInstance.update({ where: { id: sessionId }, data: { studentAccessConfig: { classTimeAccess: true, viewSequence: true, livePresentation: true } } });
    const connected = vi.spyOn(onlineClassroom, 'assertEnrolledStudentConnected').mockRejectedValueOnce(new Error('Disconnected'));
    await expect(portalService.confirmClassJoin(studentToken, sessionId)).rejects.toThrow('Disconnected');
    connected.mockResolvedValue(undefined);
    await expect(portalService.confirmClassJoin(otherStudentToken, sessionId)).rejects.toThrow();
    // The prior manual ABSENT decision must survive verified re-entry.
    expect(await portalService.confirmClassJoin(studentToken, sessionId)).toEqual({ recorded: false });
    expect(await prisma.sessionAttendance.findUnique({ where: { sessionInstanceId_studentId: { sessionInstanceId: sessionId, studentId } } })).toMatchObject({ status: 'ABSENT' });
    // Use the second isolated test class as a fresh join target.
    await prisma.classSessionInstance.update({ where: { id: draftSessionId }, data: { startTimestamp: new Date(Date.now()-1000), endTimestamp: new Date(Date.now()+60000) } });
    expect(await portalService.confirmClassJoin(studentToken, draftSessionId)).toEqual({ recorded: true });
    expect(await portalService.confirmClassJoin(studentToken, draftSessionId)).toEqual({ recorded: false });
    expect(await prisma.sessionAttendance.count({ where: { sessionInstanceId: draftSessionId, studentId, status: 'PRESENT' } })).toBe(1);
    connected.mockRestore();
  });

  it('persists each access combination through the assigned teacher endpoint and rejects another teacher', async () => {
    const controller = new SessionsController(sessionsService, audit);
    const teacher = { id: teacherId, activeTenantId: tenantId, activeRole: 'INSTRUCTOR', allBranches: true } as any;
    for (const config of [
      { classTimeAccess: false, viewSequence: true, livePresentation: false },
      { classTimeAccess: false, viewSequence: false, livePresentation: true },
      { classTimeAccess: true, viewSequence: false, livePresentation: false },
      { classTimeAccess: true, viewSequence: true, livePresentation: true },
      { classTimeAccess: false, viewSequence: false, livePresentation: false },
    ]) {
      await controller.updateSession(teacher, sessionId, { studentAccessConfig: config });
      expect((await portalService.getV2Dashboard(studentToken)).upcomingSessions.find(s => s.id === sessionId)?.studentAccess).toEqual(config);
    }
    await expect(controller.updateSession({ ...teacher, id: otherStudentId }, sessionId, { studentAccessConfig: { classTimeAccess: true, viewSequence: true, livePresentation: true } })).rejects.toThrow();
    await expect(controller.updateSession(teacher, sessionId, { studentAccessConfig: { classTimeAccess: 'yes' } } as any)).rejects.toThrow();
  });

});
