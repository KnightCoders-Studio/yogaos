import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { prisma, UserRole, MemberStatus } from '@yogaos/database';
import { CryptoService } from '../src/common/services/crypto.service.js';
import { AuditService } from '../src/common/services/audit.service.js';
import { ConflictValidationService } from '../src/modules/classes/conflict-validation.service.js';
import { ClassTypesService } from '../src/modules/classes/class-types.service.js';
import { BatchesService } from '../src/modules/classes/batches.service.js';
import { SessionsService } from '../src/modules/classes/sessions.service.js';
import { BookingsService } from '../src/modules/bookings/bookings.service.js';
import { WaitlistService } from '../src/modules/bookings/waitlist.service.js';
import { AttendanceService } from '../src/modules/bookings/attendance.service.js';
import { EligibilityService } from '../src/modules/student-plans/eligibility.service.js';
import { CreditLedgerService } from '../src/modules/student-plans/credit-ledger.service.js';
import { PlansService } from '../src/modules/student-plans/plans.service.js';
import { StudentMembershipsService } from '../src/modules/student-plans/student-memberships.service.js';
import { StudentsService } from '../src/modules/students/students.service.js';

describe('P25a-2 Branch Scoping: Batch 2 Isolation (Classes, Bookings, Student Plans)', () => {
  const crypto = new CryptoService();
  const audit = new AuditService();
  const conflicts = new ConflictValidationService();
  const classTypesService = new ClassTypesService(audit);
  const batchesService = new BatchesService(conflicts, audit);
  const sessionsService = new SessionsService(conflicts, audit);
  const eligibilityService = new EligibilityService();
  const creditLedgerService = new CreditLedgerService(audit);
  const bookingsService = new BookingsService(audit, eligibilityService, creditLedgerService);
  const waitlistService = new WaitlistService(audit);
  const attendanceService = new AttendanceService(audit, creditLedgerService);
  const plansService = new PlansService(audit);
  const studentMembershipsService = new StudentMembershipsService(audit);
  const studentsService = new StudentsService(crypto, audit);

  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];

  let tenantId: string;
  let branchAId: string;
  let branchBId: string;
  let ownerUserId: string;
  let staffAUserId: string;
  let instructorUserId: string;
  let classTypeId: string;
  let roomAId: string;
  let roomBId: string;
  let batchAId: string;
  let batchBId: string;
  let sessionAId: string;
  let sessionBId: string;
  let studentAId: string;
  let studentBId: string;
  let bookingBId: string;
  let waitlistBId: string;
  let multiBranchPlanId: string;
  let planBId: string;
  let membershipAId: string;
  let membershipBId: string;

  beforeAll(async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const org = await prisma.organization.create({
      data: { name: `Shakti Studio ${suffix}`, slug: `shakti-${suffix}` },
    });
    tenantId = org.id;
    createdOrgIds.push(tenantId);

    const [bA, bB] = await Promise.all([
      prisma.branch.create({
        data: {
          tenantId,
          name: 'Branch A',
          slug: `b-a-${suffix}`,
          streetAddress: '1 Road A',
          city: 'Pune',
          state: 'Maharashtra',
          stateCode: '27',
          postalCode: '411001',
          phone: '+912011110001',
          email: `ba-${suffix}@yogaos-test.in`,
        },
      }),
      prisma.branch.create({
        data: {
          tenantId,
          name: 'Branch B',
          slug: `b-b-${suffix}`,
          streetAddress: '2 Road B',
          city: 'Pune',
          state: 'Maharashtra',
          stateCode: '27',
          postalCode: '411002',
          phone: '+912011110002',
          email: `bb-${suffix}@yogaos-test.in`,
        },
      }),
    ]);
    branchAId = bA.id;
    branchBId = bB.id;

    const [owner, staffA, instructor] = await Promise.all([
      prisma.user.create({ data: { email: `own-b2-${suffix}@yogaos-test.in`, fullName: 'Owner' } }),
      prisma.user.create({ data: { email: `stf-b2-${suffix}@yogaos-test.in`, fullName: 'Staff A' } }),
      prisma.user.create({ data: { email: `inst-b2-${suffix}@yogaos-test.in`, fullName: 'Teacher' } }),
    ]);
    ownerUserId = owner.id;
    staffAUserId = staffA.id;
    instructorUserId = instructor.id;
    createdUserIds.push(ownerUserId, staffAUserId, instructorUserId);

    await prisma.organizationMember.createMany({
      data: [
        { tenantId, userId: ownerUserId, role: UserRole.OWNER, status: MemberStatus.ACTIVE, allBranches: true },
        { tenantId, userId: staffAUserId, role: UserRole.MANAGER, status: MemberStatus.ACTIVE, allBranches: false },
        { tenantId, userId: instructorUserId, role: UserRole.INSTRUCTOR, status: MemberStatus.ACTIVE, allBranches: true },
      ],
    });

    const [rA, rB] = await Promise.all([
      prisma.room.create({ data: { tenantId, branchId: branchAId, name: 'Hall A', maxMatCapacity: 10 } }),
      prisma.room.create({ data: { tenantId, branchId: branchBId, name: 'Hall B', maxMatCapacity: 10 } }),
    ]);
    roomAId = rA.id;
    roomBId = rB.id;

    const ct = await classTypesService.createClassType(
      tenantId,
      { name: 'Morning Hatha', defaultDurationMins: 60, defaultCapacity: 10 },
      ownerUserId
    );
    classTypeId = ct.id;

    const futureStart = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const futureEnd = new Date(Date.now() + 20 * 24 * 60 * 60 * 1000);

    const batA = await batchesService.createBatch(
      tenantId,
      {
        name: 'Batch Alpha',
        classTypeId,
        branchId: branchAId,
        roomId: roomAId,
        instructorId: instructorUserId,
        scheduleType: 'RECURRING_WEEKLY',
        startDate: futureStart.toISOString(),
        endDate: futureEnd.toISOString(),
        capacity: 10,
        sessionDurationMins: 60,
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        startTime: '07:00',
        endTime: '08:00',
      },
      ownerUserId
    );
    const batB = await batchesService.createBatch(
      tenantId,
      {
        name: 'Batch Beta',
        classTypeId,
        branchId: branchBId,
        roomId: roomBId,
        instructorId: instructorUserId,
        scheduleType: 'RECURRING_WEEKLY',
        startDate: futureStart.toISOString(),
        endDate: futureEnd.toISOString(),
        capacity: 1,
        sessionDurationMins: 60,
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        startTime: '09:00',
        endTime: '10:00',
      },
      ownerUserId
    );
    batchAId = batA.id;
    batchBId = batB.id;

    const [sessA, sessB] = await Promise.all([
      prisma.classSessionInstance.findFirstOrThrow({ where: { tenantId, batchId: batchAId } }),
      prisma.classSessionInstance.findFirstOrThrow({ where: { tenantId, batchId: batchBId } }),
    ]);
    sessionAId = sessA.id;
    sessionBId = sessB.id;

    const [sA, sB] = await Promise.all([
      studentsService.createStudent(
        tenantId,
        {
          homeBranchId: branchAId,
          fullName: 'Student Alpha',
          mobilePhone: `+919850${Math.floor(100000 + Math.random() * 899999)}`,
          emergencyContactName: 'Guardian A',
          emergencyContactPhone: '+919850000001',
          emergencyContactRelation: 'Parent',
        },
        ownerUserId
      ),
      studentsService.createStudent(
        tenantId,
        {
          homeBranchId: branchBId,
          fullName: 'Student Beta',
          mobilePhone: `+919860${Math.floor(100000 + Math.random() * 899999)}`,
          emergencyContactName: 'Guardian B',
          emergencyContactPhone: '+919860000002',
          emergencyContactRelation: 'Parent',
        },
        ownerUserId
      ),
    ]);
    studentAId = sA.id;
    studentBId = sB.id;

    const [pAll, pB] = await Promise.all([
      plansService.createPlan(
        tenantId,
        { name: 'All-Studio Pack', planType: 'CLASS_PACK', price: 3000, validityDays: 30, creditCount: 10, isMultiBranchValid: true },
        ownerUserId
      ),
      plansService.createPlan(
        tenantId,
        { name: 'Branch B Only Pack', planType: 'CLASS_PACK', price: 2000, validityDays: 30, creditCount: 5, isMultiBranchValid: false, homeBranchId: branchBId },
        ownerUserId
      ),
    ]);
    multiBranchPlanId = pAll.id;
    planBId = pB.id;

    const [mA, mB] = await Promise.all([
      studentMembershipsService.assignMembership(
        tenantId,
        { studentId: studentAId, membershipPlanId: multiBranchPlanId, homeBranchId: branchAId },
        ownerUserId
      ),
      studentMembershipsService.assignMembership(
        tenantId,
        { studentId: studentBId, membershipPlanId: planBId, homeBranchId: branchBId },
        ownerUserId
      ),
    ]);
    membershipAId = mA.id;
    membershipBId = mB.id;

    // Fill Branch B session capacity (1) with Student B and put Student A on Branch B waitlist
    const bkB = await bookingsService.createBooking(
      tenantId,
      { studentId: studentBId, sessionInstanceId: sessionBId, source: 'FRONT_DESK' },
      ownerUserId
    );
    bookingBId = bkB.id;

    const wlB = await waitlistService.joinWaitlist(
      tenantId,
      { studentId: studentAId, sessionInstanceId: sessionBId },
      ownerUserId
    );
    waitlistBId = wlB.id;
  });

  afterAll(async () => {
    await prisma.organization.deleteMany({ where: { id: { in: createdOrgIds } } });
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  });

  it('1. Classes (batches & sessions) block cross-branch reads/mutations while keeping ClassTypes visible', async () => {
    const scopeA = { allBranches: false, allowedBranchIds: [branchAId] };

    // ClassTypes remain org-wide
    const cts = await classTypesService.getClassTypes(tenantId);
    expect(cts.classTypes.some((c) => c.id === classTypeId)).toBe(true);

    // Batches list omits Branch B
    const visibleBatches = await batchesService.getBatches(tenantId, {}, scopeA);
    expect(visibleBatches.batches.map((b) => b.id)).toEqual([batchAId]);

    await expect(batchesService.getBatch(tenantId, batchBId, scopeA)).rejects.toThrow(
      ForbiddenException
    );
    await expect(
      batchesService.createBatch(
        tenantId,
        {
          name: 'Rogue Batch',
          classTypeId,
          branchId: branchBId,
          roomId: roomBId,
          instructorId: instructorUserId,
          scheduleType: 'RECURRING_WEEKLY',
          startDate: new Date(Date.now() + 86400000).toISOString(),
          capacity: 5,
          sessionDurationMins: 60,
          daysOfWeek: [1],
          startTime: '11:00',
          endTime: '12:00',
        },
        staffAUserId,
        scopeA
      )
    ).rejects.toThrow(ForbiddenException);
    await expect(
      batchesService.updateBatch(tenantId, batchBId, { name: 'Hacked' }, staffAUserId, scopeA)
    ).rejects.toThrow(ForbiddenException);
    await expect(
      batchesService.archiveBatch(tenantId, batchBId, staffAUserId, scopeA)
    ).rejects.toThrow(ForbiddenException);

    // Sessions calendar & mutations omit Branch B and block Branch B session edits
    const sessionsList = await sessionsService.getSessions(
      tenantId,
      {
        startDate: new Date().toISOString(),
        endDate: new Date(Date.now() + 30 * 86400000).toISOString(),
      },
      scopeA
    );
    expect(sessionsList.every((s) => s.branchId === branchAId)).toBe(true);

    await expect(sessionsService.getSession(tenantId, sessionBId, scopeA)).rejects.toThrow(
      ForbiddenException
    );
    await expect(
      sessionsService.updateSession(tenantId, sessionBId, { notes: 'Hack' }, staffAUserId, scopeA)
    ).rejects.toThrow(ForbiddenException);
    await expect(
      sessionsService.cancelSession(
        tenantId,
        sessionBId,
        { cancellationReason: 'Unauthorized' },
        staffAUserId,
        scopeA
      )
    ).rejects.toThrow(ForbiddenException);
  });

  it('2. Bookings, waitlist & attendance block Branch B session access for Branch A staff', async () => {
    const scopeA = { allBranches: false, allowedBranchIds: [branchAId] };

    // Bookings list omits Branch B bookings
    const visibleBookings = await bookingsService.getBookings(tenantId, {}, scopeA);
    expect(visibleBookings.bookings.some((b) => b.id === bookingBId)).toBe(false);

    await expect(bookingsService.getBooking(tenantId, bookingBId, scopeA)).rejects.toThrow(
      ForbiddenException
    );
    await expect(
      bookingsService.createBooking(
        tenantId,
        { studentId: studentAId, sessionInstanceId: sessionBId, source: 'FRONT_DESK' },
        staffAUserId,
        undefined,
        scopeA
      )
    ).rejects.toThrow(ForbiddenException);
    await expect(
      bookingsService.cancelBooking(tenantId, bookingBId, { reason: 'Hack' }, staffAUserId, scopeA)
    ).rejects.toThrow(ForbiddenException);

    // Waitlist blocked on Branch B session
    await expect(
      waitlistService.cancelWaitlist(tenantId, waitlistBId, staffAUserId, scopeA)
    ).rejects.toThrow(ForbiddenException);
    await expect(
      waitlistService.promoteWaitlistEntry(tenantId, waitlistBId, staffAUserId, scopeA)
    ).rejects.toThrow(ForbiddenException);

    // Attendance & roster blocked on Branch B session
    await expect(attendanceService.getSessionRoster(tenantId, sessionBId, scopeA)).rejects.toThrow(
      ForbiddenException
    );
    await expect(
      attendanceService.markAttendance(
        tenantId,
        bookingBId,
        { status: 'ATTENDED', checkInMethod: 'FRONT_DESK_ROSTER' },
        staffAUserId,
        scopeA
      )
    ).rejects.toThrow(ForbiddenException);
  });

  it('3. Student-plans allow multi-branch plan reads while blocking Branch-B plans, memberships & credit adjustments', async () => {
    const scopeA = { allBranches: false, allowedBranchIds: [branchAId] };

    // Multi-branch plans (homeBranchId=null) stay visible, Branch B plan excluded
    const visiblePlans = await plansService.getPlans(tenantId, {}, scopeA);
    expect(visiblePlans.some((p) => p.id === multiBranchPlanId)).toBe(true);
    expect(visiblePlans.some((p) => p.id === planBId)).toBe(false);

    await expect(plansService.getPlan(tenantId, planBId, scopeA)).rejects.toThrow(ForbiddenException);
    await expect(
      plansService.updatePlan(tenantId, planBId, { price: 100 }, staffAUserId, scopeA)
    ).rejects.toThrow(ForbiddenException);
    // Scoped manager cannot edit/create org-wide multi-branch plan (homeBranchId = null)
    await expect(
      plansService.updatePlan(tenantId, multiBranchPlanId, { price: 100 }, staffAUserId, scopeA)
    ).rejects.toThrow(ForbiddenException);

    // Student memberships omit Branch B and block assign/freeze/adjust on Branch B student/membership
    const visibleMemberships = await studentMembershipsService.getMemberships(tenantId, {}, scopeA);
    expect(visibleMemberships.map((m) => m.id)).toEqual([membershipAId]);

    await expect(
      studentMembershipsService.getMembership(tenantId, membershipBId, scopeA)
    ).rejects.toThrow(ForbiddenException);
    await expect(
      studentMembershipsService.assignMembership(
        tenantId,
        { studentId: studentAId, membershipPlanId: planBId, homeBranchId: branchBId },
        staffAUserId,
        scopeA
      )
    ).rejects.toThrow(ForbiddenException);
    await expect(
      studentMembershipsService.freezeMembership(
        tenantId,
        membershipBId,
        { freezeReason: 'Unauthorized' },
        staffAUserId,
        scopeA
      )
    ).rejects.toThrow(ForbiddenException);
    await expect(
      creditLedgerService.manualAdjustment(
        tenantId,
        membershipBId,
        { creditsDelta: 2, reason: 'Unauthorized' },
        staffAUserId,
        scopeA
      )
    ).rejects.toThrow(ForbiddenException);
    await expect(
      eligibilityService.checkEligibility(tenantId, studentAId, sessionBId, scopeA)
    ).rejects.toThrow(ForbiddenException);

    const ledgerEntries = await creditLedgerService.getLedgerEntries(tenantId, {}, scopeA);
    expect(ledgerEntries.every((e) => e.studentMembershipId === membershipAId)).toBe(true);
    // Avoid unused warning on sessionAId
    expect(sessionAId).toBeTruthy();
  });
});
