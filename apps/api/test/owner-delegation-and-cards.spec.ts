import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { prisma, UserRole, MemberStatus } from '@yogaos/database';
import { AuditService } from '../src/common/services/audit.service.js';
import { CryptoService } from '../src/common/services/crypto.service.js';
import { ConflictValidationService } from '../src/modules/classes/conflict-validation.service.js';
import { SessionsService } from '../src/modules/classes/sessions.service.js';
import { SessionsController } from '../src/modules/classes/sessions.controller.js';
import { StudentsService } from '../src/modules/students/students.service.js';
import { StudentPortalService } from '../src/modules/students/student-portal.service.js';
import { StudentsController } from '../src/modules/students/students.controller.js';
import { OnlineClassroomService } from '../src/modules/bookings/online-classroom.service.js';

describe('YogaOS: Student Cards Enrichment & Owner Delegated Dashboard Access', () => {
  const audit = new AuditService();
  const crypto = new CryptoService();
  const conflicts = new ConflictValidationService();
  const sessionsService = new SessionsService(conflicts, audit);
  const studentsService = new StudentsService(crypto, audit);
  const onlineClassroom = new OnlineClassroomService(crypto);
  const studentPortalService = new StudentPortalService(
    crypto,
    null as any,
    null as any,
    onlineClassroom
  );
  const sessionsController = new SessionsController(sessionsService, audit);
  const studentsController = new StudentsController(
    studentsService,
    studentPortalService,
    audit
  );

  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];
  let tenantId: string;
  let otherTenantId: string;
  let branchId: string;
  let ownerUserId: string;
  let teacherUserId: string;
  let otherOwnerUserId: string;
  let studentId: string;
  let batchId: string;
  let completedSessionId: string;

  const utcDate = (offsetDays = 0) => {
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
          name: `Delegation Studio ${suffix}`,
          slug: `v2-del-${suffix}`,
          currency: 'INR',
          timezone: 'Asia/Kolkata',
        },
      }),
      prisma.organization.create({
        data: {
          name: `Other Delegation Studio ${suffix}`,
          slug: `v2-del-other-${suffix}`,
          currency: 'INR',
          timezone: 'Asia/Kolkata',
        },
      }),
    ]);
    tenantId = org.id;
    otherTenantId = otherOrg.id;
    createdOrgIds.push(tenantId, otherTenantId);

    const [owner, teacher, otherOwner] = await Promise.all([
      prisma.user.create({
        data: { email: `owner-${suffix}@del.test`, fullName: 'Studio Owner', isEmailVerified: true },
      }),
      prisma.user.create({
        data: { email: `teacher-${suffix}@del.test`, fullName: 'Target Teacher', isEmailVerified: true },
      }),
      prisma.user.create({
        data: { email: `otherowner-${suffix}@del.test`, fullName: 'Other Owner', isEmailVerified: true },
      }),
    ]);
    ownerUserId = owner.id;
    teacherUserId = teacher.id;
    otherOwnerUserId = otherOwner.id;
    createdUserIds.push(ownerUserId, teacherUserId, otherOwnerUserId);

    const branch = await prisma.branch.create({
      data: {
        tenantId,
        name: 'Main Wing',
        slug: `del-branch-${suffix}`,
        streetAddress: '10 Studio Rd',
        city: 'Bengaluru',
        state: 'Karnataka',
        stateCode: '29',
        postalCode: '560038',
        phone: '+918055550001',
        email: `branch-${suffix}@del.test`,
      },
    });
    branchId = branch.id;

    await prisma.organizationMember.createMany({
      data: [
        { tenantId, userId: ownerUserId, role: UserRole.OWNER, status: MemberStatus.ACTIVE, allBranches: true },
        { tenantId, userId: teacherUserId, role: UserRole.INSTRUCTOR, status: MemberStatus.ACTIVE, allBranches: true },
        { tenantId: otherTenantId, userId: otherOwnerUserId, role: UserRole.OWNER, status: MemberStatus.ACTIVE, allBranches: true },
      ],
    });

    const student = await prisma.student.create({
      data: {
        tenantId,
        homeBranchId: branchId,
        fullName: 'Riya Practitioner',
        mobilePhone: `+9199111${suffix.slice(0, 5)}`,
        status: 'ACTIVE',
        hasHealthAlert: true,
        emergencyContactName: 'Guardian Hidden',
        emergencyContactRelation: 'Parent',
        emergencyContactPhone: '+919900000099',
      },
    });
    studentId = student.id;

    const batch = await prisma.classBatch.create({
      data: {
        tenantId,
        branchId,
        name: 'Evening Hatha Batch',
        category: 'PRACTICING',
        deliveryMode: 'OFFLINE',
        status: 'PUBLISHED',
        batchModelVersion: 2,
        startDate: utcDate(-10),
        endDate: utcDate(30),
        daysOfWeek: [1, 3, 5],
        startTime: '18:00',
        endTime: '19:00',
        capacity: 15,
        instructorId: teacherUserId,
      },
    });
    batchId = batch.id;

    const enrollment = await prisma.batchEnrollment.create({
      data: {
        tenantId,
        branchId,
        batchId,
        studentId,
        status: 'ACTIVE',
        enrolledAt: utcDate(-5),
        startDate: utcDate(-5),
        endDate: utcDate(30),
      },
    });

    const session = await prisma.classSessionInstance.create({
      data: {
        tenantId,
        branchId,
        batchId,
        sessionDate: utcDate(-1),
        recurrenceDate: utcDate(-1),
        startTimestamp: new Date(utcDate(-1).getTime() + 18 * 3600 * 1000),
        endTimestamp: new Date(utcDate(-1).getTime() + 19 * 3600 * 1000),
        deliveryMode: 'OFFLINE',
        status: 'COMPLETED',
        instructorId: teacherUserId,
        title: 'Completed Hatha Flow',
      },
    });
    completedSessionId = session.id;

    await prisma.sessionAttendance.create({
      data: {
        tenantId,
        sessionInstanceId: completedSessionId,
        batchEnrollmentId: enrollment.id,
        studentId,
        status: 'PRESENT',
        recordedByUserId: teacherUserId,
      },
    });
  });

  afterAll(async () => {
    if (createdOrgIds.length > 0) {
      await prisma.organization.deleteMany({ where: { id: { in: createdOrgIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    const leftovers = await prisma.organization.findMany({
      where: { slug: { startsWith: 'v2-del-' } },
      select: { slug: true },
    });
    expect(leftovers).toEqual([]);
  });

  it('enriches StudentSummary cards with batched enrollmentStatus, activeBatchNames, and attendanceSummary', async () => {
    const res = await studentsService.getStudents(
      tenantId,
      { page: 1, limit: 20 },
      { role: UserRole.OWNER, branchScope: { allBranches: true, allowedBranchIds: [] } }
    );
    const card = res.students.find((s) => s.id === studentId);
    expect(card).toBeDefined();
    expect(card?.enrollmentStatus).toBe('ACTIVE');
    expect(card?.activeBatchNames).toEqual(['Evening Hatha Batch']);
    expect(card?.attendanceSummary).toEqual({
      present: 1,
      absent: 0,
      late: 0,
      excused: 0,
      totalMarked: 1,
    });
  });

  it('allows Owner delegated Student Dashboard view with audit attribution and zero sensitive leaks', async () => {
    const ownerActor = {
      id: ownerUserId,
      activeTenantId: tenantId,
      activeRole: UserRole.OWNER,
    } as any;

    const res = await studentsController.getDelegatedDashboard(ownerActor, studentId);
    expect(res.success).toBe(true);
    expect(res.data.student.id).toBe(studentId);
    expect(res.data.enrollments[0]?.batchName).toBe('Evening Hatha Batch');
    expect(res.data.attendanceSummary.present).toBe(1);

    // No health or guardian leaks
    const json = JSON.stringify(res.data);
    expect(json).not.toContain('hasHealthAlert');
    expect(json).not.toContain('Guardian Hidden');
    expect(json).not.toContain('emergencyContact');

    // Audit log records real Owner actor vs target student
    const auditRow = await prisma.auditLog.findFirst({
      where: {
        tenantId,
        action: 'DELEGATED_STUDENT_DASHBOARD_VIEWED',
        resourceId: studentId,
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(auditRow).toBeTruthy();
    expect(auditRow?.userId).toBe(ownerUserId);
    expect(auditRow?.branchId).toBe(branchId);

    // Cross-tenant Owner denied
    const otherOwnerActor = {
      id: otherOwnerUserId,
      activeTenantId: otherTenantId,
      activeRole: UserRole.OWNER,
    } as any;
    await expect(
      studentsController.getDelegatedDashboard(otherOwnerActor, studentId)
    ).rejects.toThrow(NotFoundException);
  });

  it('allows Owner delegated Teacher Hub view and profile update with audit attribution and cross-tenant denial', async () => {
    const ownerActor = {
      id: ownerUserId,
      activeTenantId: tenantId,
      activeRole: UserRole.OWNER,
    } as any;

    const hubRes = await sessionsController.getDelegatedInstructorHub(ownerActor, teacherUserId);
    expect(hubRes.success).toBe(true);
    expect(hubRes.data.myBatches?.some((b) => b.id === batchId)).toBe(true);
    expect(hubRes.data.recentCompletedSessions.some((s) => s.id === completedSessionId)).toBe(true);

    const viewAudit = await prisma.auditLog.findFirst({
      where: {
        tenantId,
        action: 'DELEGATED_TEACHER_DASHBOARD_VIEWED',
        resourceId: teacherUserId,
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(viewAudit?.userId).toBe(ownerUserId);

    await sessionsController.updateTeacherProfile(ownerActor, teacherUserId, {
      displayName: 'Acharya Target',
      bio: 'Updated by Owner',
      certifications: ['RYT-500'],
      teachingStyles: ['Hatha'],
      isActive: true,
    });

    const editAudit = await prisma.auditLog.findFirst({
      where: {
        tenantId,
        action: 'DELEGATED_TEACHER_PROFILE_UPDATED',
        resourceId: teacherUserId,
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(editAudit?.userId).toBe(ownerUserId);

    // Cross-tenant Owner denied
    const otherOwnerActor = {
      id: otherOwnerUserId,
      activeTenantId: otherTenantId,
      activeRole: UserRole.OWNER,
    } as any;
    await expect(
      sessionsController.getDelegatedInstructorHub(otherOwnerActor, teacherUserId)
    ).rejects.toThrow(NotFoundException);
  });
});
