import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { prisma, UserRole, MemberStatus } from '@yogaos/database';
import { AuditService } from '../src/common/services/audit.service.js';
import { ConflictValidationService } from '../src/modules/classes/conflict-validation.service.js';
import { BatchesService } from '../src/modules/classes/batches.service.js';
import { SessionsService } from '../src/modules/classes/sessions.service.js';
import { BatchEnrollmentsService } from '../src/modules/classes/batch-enrollments.service.js';
import { SessionAttendanceService } from '../src/modules/classes/session-attendance.service.js';
import { backfillV2EnrollmentsAndAttendance } from '../src/scripts/backfill-v2-enrollment-attendance.js';

describe('YogaOS V2 Prompt 3: Batch Enrollment, Session Attendance & Historical Compatibility', () => {
  const audit = new AuditService();
  const conflicts = new ConflictValidationService();
  const batchesService = new BatchesService(conflicts, audit);
  const sessionsService = new SessionsService(conflicts, audit);
  const enrollmentsService = new BatchEnrollmentsService(audit);
  const attendanceService = new SessionAttendanceService(sessionsService, audit);

  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];

  let tenantId: string;
  let otherTenantId: string;
  let branchAId: string;
  let branchBId: string;
  let ownerUserId: string;
  let teacherUserId: string;
  let student1Id: string;
  let student2Id: string;
  let otherStudentId: string;

  const todayUtcDate = (offsetDays = 0) => {
    const d = new Date();
    d.setUTCHours(0, 0, 0, 0);
    d.setUTCDate(d.getUTCDate() + offsetDays);
    return d;
  };

  beforeAll(async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const [org, otherOrg] = await Promise.all([
      prisma.organization.create({
        data: {
          name: `V2 Enrollment Studio ${suffix}`,
          slug: `v2-enr-${suffix}`,
          currency: 'INR',
          timezone: 'Asia/Kolkata',
        },
      }),
      prisma.organization.create({
        data: {
          name: `V2 Other Enr Studio ${suffix}`,
          slug: `v2-enr-other-${suffix}`,
          currency: 'INR',
          timezone: 'Asia/Kolkata',
        },
      }),
    ]);
    tenantId = org.id;
    otherTenantId = otherOrg.id;
    createdOrgIds.push(tenantId, otherTenantId);

    const [owner, teacher] = await Promise.all([
      prisma.user.create({
        data: { email: `owner-${suffix}@v2p3.test`, fullName: 'Enrollment Owner', isEmailVerified: true },
      }),
      prisma.user.create({
        data: { email: `teacher-${suffix}@v2p3.test`, fullName: 'Session Teacher', isEmailVerified: true },
      }),
    ]);
    ownerUserId = owner.id;
    teacherUserId = teacher.id;
    createdUserIds.push(ownerUserId, teacherUserId);

    await prisma.organizationMember.createMany({
      data: [
        { tenantId, userId: ownerUserId, role: UserRole.OWNER, status: MemberStatus.ACTIVE, allBranches: true },
        { tenantId, userId: teacherUserId, role: UserRole.INSTRUCTOR, status: MemberStatus.ACTIVE, allBranches: true },
        { tenantId: otherTenantId, userId: ownerUserId, role: UserRole.OWNER, status: MemberStatus.ACTIVE, allBranches: true },
      ],
    });

    const [bA, bB, bOther] = await Promise.all([
      prisma.branch.create({
        data: {
          tenantId,
          name: 'Indiranagar Wing',
          slug: `enr-a-${suffix}`,
          streetAddress: '100 12th Main',
          city: 'Bengaluru',
          state: 'Karnataka',
          stateCode: '29',
          postalCode: '560038',
          phone: '+918033330001',
          email: `ba-${suffix}@v2p3.test`,
        },
      }),
      prisma.branch.create({
        data: {
          tenantId,
          name: 'Koramangala Wing',
          slug: `enr-b-${suffix}`,
          streetAddress: '200 80ft Rd',
          city: 'Bengaluru',
          state: 'Karnataka',
          stateCode: '29',
          postalCode: '560034',
          phone: '+918033330002',
          email: `bb-${suffix}@v2p3.test`,
        },
      }),
      prisma.branch.create({
        data: {
          tenantId: otherTenantId,
          name: 'Other Org Branch',
          slug: `enr-o-${suffix}`,
          streetAddress: '1 Other St',
          city: 'Mumbai',
          state: 'Maharashtra',
          stateCode: '27',
          postalCode: '400001',
          phone: '+912233330003',
          email: `bo-${suffix}@v2p3.test`,
        },
      }),
    ]);
    branchAId = bA.id;
    branchBId = bB.id;

    const [s1, s2, sOther] = await Promise.all([
      prisma.student.create({
        data: {
          tenantId,
          homeBranchId: branchAId,
          fullName: 'Aarav Sharma',
          mobilePhone: '+919900011111',
          email: `aarav-${suffix}@v2p3.test`,
          emergencyContactName: 'Parent',
          emergencyContactPhone: '+919900011112',
          emergencyContactRelation: 'Parent',
          hasHealthAlert: true,
        },
      }),
      prisma.student.create({
        data: {
          tenantId,
          homeBranchId: branchAId,
          fullName: 'Meera Nair',
          mobilePhone: '+919900022222',
          email: `meera-${suffix}@v2p3.test`,
          emergencyContactName: 'Spouse',
          emergencyContactPhone: '+919900022223',
          emergencyContactRelation: 'Spouse',
        },
      }),
      prisma.student.create({
        data: {
          tenantId: otherTenantId,
          homeBranchId: bOther.id,
          fullName: 'External Student',
          mobilePhone: '+919900033333',
          emergencyContactName: 'Parent',
          emergencyContactPhone: '+919900033334',
          emergencyContactRelation: 'Parent',
        },
      }),
    ]);
    student1Id = s1.id;
    student2Id = s2.id;
    otherStudentId = sOther.id;
  });

  afterAll(async () => {
    for (const orgId of createdOrgIds) {
      await prisma.sessionAttendance.deleteMany({ where: { tenantId: orgId } });
      await prisma.attendanceRecord.deleteMany({ where: { tenantId: orgId } });
      await prisma.booking.deleteMany({ where: { tenantId: orgId } });
      await prisma.batchEnrollment.deleteMany({ where: { tenantId: orgId } });
      await prisma.instituteEnrollment.deleteMany({ where: { tenantId: orgId } });
      await prisma.instituteCourse.deleteMany({ where: { tenantId: orgId } });
      await prisma.instituteCourseCategory.deleteMany({ where: { tenantId: orgId } });
      await prisma.classSessionInstance.updateMany({
        where: { tenantId: orgId, originalSessionId: { not: null } },
        data: { originalSessionId: null },
      });
      await prisma.classSessionInstance.deleteMany({ where: { tenantId: orgId } });
      await prisma.batchWeeklySlot.deleteMany({ where: { tenantId: orgId } });
      await prisma.batchPricingPackage.deleteMany({ where: { tenantId: orgId } });
      await prisma.classBatch.deleteMany({ where: { tenantId: orgId } });
      await prisma.student.deleteMany({ where: { tenantId: orgId } });
      await prisma.auditLog.deleteMany({ where: { tenantId: orgId } });
      await prisma.organizationMember.deleteMany({ where: { tenantId: orgId } });
      await prisma.branch.deleteMany({ where: { tenantId: orgId } });
      await prisma.organization.deleteMany({ where: { id: orgId } });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
  });

  it('enrolls existing student in Batch, rejects duplicate active enrollment, enforces lifecycle, allows re-enrollment, and rejects cross-tenant/branch access', async () => {
    const batch = await batchesService.createBatch(
      tenantId,
      {
        name: 'Morning Vinyasa Cohort',
        branchId: branchAId,
        category: 'PRACTICING',
        deliveryMode: 'HYBRID',
        meetingUrl: 'https://meet.example.com/vinyasa',
        instructorId: teacherUserId,
        startDate: todayUtcDate(1).toISOString(),
        pricingPackages: [{ intervalType: 'MONTHLY', price: 3000, discountType: 'NONE', discountValue: 0 }],
      },
      ownerUserId
    );
    const pkgId = batch.pricingPackages![0].id;

    // Enroll student1 with optional pricing package; zero bookings or invoices created
    const enr1 = await enrollmentsService.enrollStudent(
      tenantId,
      batch.id,
      { studentId: student1Id, pricingPackageId: pkgId, notes: 'First cohort term' },
      ownerUserId
    );
    expect(enr1.status).toBe('ACTIVE');
    expect(enr1.pricingPackage?.id).toBe(pkgId);
    expect(enr1.hasHealthAlert).toBe(true);
    expect(await prisma.booking.count({ where: { tenantId, studentId: student1Id } })).toBe(0);
    expect(await prisma.taxInvoice.count({ where: { tenantId, studentId: student1Id } })).toBe(0);

    // Reject duplicate ACTIVE enrollment
    await expect(
      enrollmentsService.enrollStudent(tenantId, batch.id, { studentId: student1Id }, ownerUserId)
    ).rejects.toThrow(ConflictException);

    // Cross-tenant rejection
    await expect(
      enrollmentsService.enrollStudent(tenantId, batch.id, { studentId: otherStudentId }, ownerUserId)
    ).rejects.toThrow(NotFoundException);
    await expect(
      enrollmentsService.listBatchEnrollments(otherTenantId, batch.id)
    ).rejects.toThrow(NotFoundException);

    // Branch isolation rejection
    const branchBScope = { allBranches: false, allowedBranchIds: [branchBId] };
    await expect(
      enrollmentsService.enrollStudent(tenantId, batch.id, { studentId: student2Id }, ownerUserId, branchBScope)
    ).rejects.toThrow(ForbiddenException);

    // Lifecycle: ACTIVE -> PAUSED -> ACTIVE -> COMPLETED, then terminal block & re-enrollment
    const paused = await enrollmentsService.transitionEnrollment(
      tenantId,
      enr1.id,
      { status: 'PAUSED' },
      ownerUserId
    );
    expect(paused.status).toBe('PAUSED');

    const resumed = await enrollmentsService.transitionEnrollment(
      tenantId,
      enr1.id,
      { status: 'ACTIVE' },
      ownerUserId
    );
    expect(resumed.status).toBe('ACTIVE');

    const completed = await enrollmentsService.transitionEnrollment(
      tenantId,
      enr1.id,
      { status: 'COMPLETED' },
      ownerUserId
    );
    expect(completed.status).toBe('COMPLETED');

    await expect(
      enrollmentsService.transitionEnrollment(tenantId, enr1.id, { status: 'ACTIVE' }, ownerUserId)
    ).rejects.toThrow(BadRequestException);

    // Re-enrollment allowed after COMPLETED while preserving prior history
    const reEnrolled = await enrollmentsService.enrollStudent(
      tenantId,
      batch.id,
      { studentId: student1Id, notes: 'Second term' },
      ownerUserId
    );
    expect(reEnrolled.id).not.toBe(enr1.id);
    expect(reEnrolled.status).toBe('ACTIVE');

    const history = await enrollmentsService.getStudentEnrollments(tenantId, student1Id);
    expect(history.length).toBe(2);
  });

  it('records session attendance without Booking, enforces roster eligibility, handles bulk/corrections/cancelled/makeup, and preserves history', async () => {
    const start = todayUtcDate(1);
    const d1 = start.getUTCDay();

    const batch = await batchesService.createBatch(
      tenantId,
      {
        name: 'Attendance Verification Batch',
        branchId: branchAId,
        category: 'THERAPY',
        deliveryMode: 'HYBRID',
        meetingUrl: 'https://meet.example.com/therapy-live',
        instructorId: teacherUserId,
        startDate: start.toISOString(),
        endDate: todayUtcDate(20).toISOString(),
      },
      ownerUserId
    );
    await batchesService.createWeeklySlot(
      tenantId,
      batch.id,
      { dayOfWeek: d1, startTime: '08:00', endTime: '09:00', inheritDefaultSequence: true, isActive: true },
      ownerUserId
    );
    await batchesService.updateBatch(tenantId, batch.id, { status: 'PUBLISHED' }, ownerUserId);

    const sessions = await prisma.classSessionInstance.findMany({
      where: { batchId: batch.id },
      orderBy: { startTimestamp: 'asc' },
    });
    expect(sessions.length).toBeGreaterThanOrEqual(2);
    const [sess1, sess2] = sessions;

    // Enroll student1 (active) & student2 (active -> then paused)
    const enr1 = await enrollmentsService.enrollStudent(tenantId, batch.id, { studentId: student1Id }, ownerUserId);
    const enr2 = await enrollmentsService.enrollStudent(tenantId, batch.id, { studentId: student2Id }, ownerUserId);
    await enrollmentsService.transitionEnrollment(tenantId, enr2.id, { status: 'PAUSED' }, ownerUserId);

    // Roster on sess1 shows only eligible ACTIVE student1 (student2 is PAUSED -> excluded), all unmarked
    const rosterBefore = await attendanceService.getSessionRoster(tenantId, sess1.id);
    expect(rosterBefore.eligibleStudents.map((s) => s.studentId)).toEqual([student1Id]);
    expect(rosterBefore.summary.unmarked).toBe(1);
    expect(rosterBefore.summary.present).toBe(0);

    // Paused student2 cannot be marked on scheduled session
    await expect(
      attendanceService.markAttendance(tenantId, sess1.id, student2Id, { status: 'PRESENT' }, teacherUserId)
    ).rejects.toThrow(BadRequestException);

    // Resume student2 -> bulk mark student1 PRESENT and student2 LATE without any Booking
    await enrollmentsService.transitionEnrollment(tenantId, enr2.id, { status: 'ACTIVE' }, ownerUserId);
    const bulk = await attendanceService.bulkMarkAttendance(
      tenantId,
      sess1.id,
      {
        records: [
          { studentId: student1Id, status: 'PRESENT' },
          { studentId: student2Id, status: 'LATE', notes: 'Traffic' },
        ],
      },
      teacherUserId
    );
    expect(bulk.length).toBe(2);
    expect(await prisma.booking.count({ where: { sessionInstanceId: sess1.id } })).toBe(0);

    // Upsert keeps ONE authoritative record per student per session
    await attendanceService.markAttendance(tenantId, sess1.id, student2Id, { status: 'EXCUSED' }, ownerUserId);
    expect(
      await prisma.sessionAttendance.count({ where: { sessionInstanceId: sess1.id, studentId: student2Id } })
    ).toBe(1);

    // Completed session allows authorized correction with ADMIN_CORRECTION & audit event
    await sessionsService.updateSession(tenantId, sess1.id, { status: 'IN_PROGRESS' }, ownerUserId);
    await sessionsService.updateSession(tenantId, sess1.id, { status: 'COMPLETED' }, ownerUserId);
    const corrected = await attendanceService.markAttendance(
      tenantId,
      sess1.id,
      student1Id,
      { status: 'ABSENT', notes: 'Admin correction' },
      ownerUserId
    );
    expect(corrected.source).toBe('ADMIN_CORRECTION');
    expect(corrected.status).toBe('ABSENT');

    // Historical attendance remains readable even after enrollment is CANCELLED
    await enrollmentsService.transitionEnrollment(tenantId, enr1.id, { status: 'CANCELLED' }, ownerUserId);
    const rosterAfterCancel = await attendanceService.getSessionRoster(tenantId, sess1.id);
    expect(rosterAfterCancel.eligibleStudents.some((s) => s.studentId === student1Id && s.attendance?.status === 'ABSENT')).toBe(true);
    const enrHistory = await attendanceService.getEnrollmentAttendanceHistory(tenantId, enr1.id);
    expect(enrHistory.length).toBe(1);

    // Cancelled session rejects attendance marking, while Makeup session accepts it & preserves LiveKit URL
    await sessionsService.cancelSession(tenantId, sess2.id, { cancellationReason: 'Holiday' }, ownerUserId);
    await expect(
      attendanceService.markAttendance(tenantId, sess2.id, student2Id, { status: 'PRESENT' }, ownerUserId)
    ).rejects.toThrow(BadRequestException);

    const makeupStart = todayUtcDate(6);
    makeupStart.setUTCHours(11, 0, 0, 0);
    const makeup = await sessionsService.createMakeupSession(
      tenantId,
      {
        batchId: batch.id,
        originalSessionId: sess2.id,
        startTimestamp: makeupStart.toISOString(),
        endTimestamp: new Date(makeupStart.getTime() + 3600 * 1000).toISOString(),
        instructorId: teacherUserId,
        deliveryMode: 'HYBRID',
      },
      ownerUserId
    );
    expect(makeup.meetingUrl).toBe('https://meet.example.com/therapy-live');
    const makeupMarked = await attendanceService.markAttendance(
      tenantId,
      makeup.id,
      student2Id,
      { status: 'PRESENT' },
      teacherUserId
    );
    expect(makeupMarked.status).toBe('PRESENT');

    const batchSummary = await attendanceService.getBatchAttendanceSummary(tenantId, batch.id);
    expect(batchSummary.attendanceCounts.totalMarked).toBe(3); // 2 on sess1 + 1 on makeup
  });

  it('safely and idempotently backfills historical InstituteEnrollment & AttendanceRecord without inventing ambiguous enrollments', async () => {
    const batch = await batchesService.createBatch(
      tenantId,
      {
        name: 'Legacy Backfill Cohort',
        branchId: branchAId,
        category: 'YTTC',
        instructorId: teacherUserId,
        startDate: todayUtcDate(2).toISOString(),
      },
      ownerUserId
    );

    const cat = await prisma.instituteCourseCategory.create({
      data: { tenantId, name: `YTTC-${Date.now()}` },
    });
    const course = await prisma.instituteCourse.create({
      data: {
        tenantId,
        categoryId: cat.id,
        name: '200H Legacy Course',
        kind: 'YTTC',
        hours: 200,
        durationDays: 30,
        feeMinor: 1500000,
        capacity: 20,
        syllabus: 'Core Yoga',
        requiredAttendance: 80,
        passPercent: 75,
        status: 'OPEN',
      },
    });

    await prisma.instituteEnrollment.create({
      data: {
        tenantId,
        courseId: course.id,
        studentId: student1Id,
        batchId: batch.id,
        trainingMinutes: 120,
        attendancePercent: 100,
        status: 'ACTIVE',
      },
    });

    const session = await prisma.classSessionInstance.create({
      data: {
        tenantId,
        batchId: batch.id,
        branchId: branchAId,
        instructorId: teacherUserId,
        sessionDate: todayUtcDate(2),
        startTimestamp: todayUtcDate(2),
        endTimestamp: new Date(todayUtcDate(2).getTime() + 3600000),
      },
    });

    const booking1 = await prisma.booking.create({
      data: {
        tenantId,
        sessionInstanceId: session.id,
        studentId: student1Id,
        status: 'ATTENDED',
      },
    });
    await prisma.attendanceRecord.create({
      data: {
        tenantId,
        bookingId: booking1.id,
        checkedInByUserId: ownerUserId,
        checkInMethod: 'FRONT_DESK_ROSTER',
      },
    });

    // Ambiguous standalone booking for student2 without AttendanceRecord or Enrollment
    await prisma.booking.create({
      data: {
        tenantId,
        sessionInstanceId: session.id,
        studentId: student2Id,
        status: 'BOOKED',
      },
    });

    const run1 = await backfillV2EnrollmentsAndAttendance(prisma, { tenantId });
    expect(run1.enrollmentsMigrated).toBe(1);
    expect(run1.attendanceMigrated).toBe(1);
    expect(run1.ambiguousBookingsPreserved).toBe(1);

    // Student2's ambiguous BOOKED row must NOT fabricate a BatchEnrollment
    expect(
      await prisma.batchEnrollment.count({ where: { tenantId, batchId: batch.id, studentId: student2Id } })
    ).toBe(0);

    // Idempotent second run produces zero duplicates
    const run2 = await backfillV2EnrollmentsAndAttendance(prisma, { tenantId });
    expect(run2.enrollmentsMigrated).toBe(0);
    expect(run2.attendanceMigrated).toBe(0);
    expect(run2.enrollmentsSkippedExisting).toBe(1);
    expect(run2.attendanceSkippedExisting).toBe(1);
  });
});
