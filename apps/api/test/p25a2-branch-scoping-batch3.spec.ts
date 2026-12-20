import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { ForbiddenException, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  prisma,
  UserRole,
  MemberStatus,
  NotificationDeliveryStatus,
  MembershipRenewalStatus,
} from '@yogaos/database';
import { CryptoService } from '../src/common/services/crypto.service.js';
import { AuditService } from '../src/common/services/audit.service.js';
import {
  BranchScopeGuard,
  REQUIRE_ALL_BRANCHES_KEY,
} from '../src/common/guards/branch-scope.guard.js';
import { NumberingService } from '../src/modules/billing/numbering.service.js';
import { TaxSettingsService } from '../src/modules/billing/tax-settings.service.js';
import { CollectionsSummaryService } from '../src/modules/billing/collections-summary.service.js';
import { InvoicesService } from '../src/modules/billing/invoices.service.js';
import { PaymentsService } from '../src/modules/billing/payments.service.js';
import { RefundsService } from '../src/modules/billing/refunds.service.js';
import { CreditLedgerService } from '../src/modules/student-plans/credit-ledger.service.js';
import { RemindersService } from '../src/modules/billing/reminders.service.js';
import { RenewalsService } from '../src/modules/billing/renewals.service.js';
import { GatewaysService } from '../src/modules/billing/gateways.service.js';
import { PayrollService } from '../src/modules/payroll/payroll.service.js';
import { DashboardService } from '../src/modules/dashboard/dashboard.service.js';
import { ConductorService } from '../src/modules/conductor/conductor.service.js';
import { ClassTypesService } from '../src/modules/classes/class-types.service.js';
import { BatchesService } from '../src/modules/classes/batches.service.js';
import { ConflictValidationService } from '../src/modules/classes/conflict-validation.service.js';
import { StudentsService } from '../src/modules/students/students.service.js';
import { PlansService } from '../src/modules/student-plans/plans.service.js';
import { StudentMembershipsService } from '../src/modules/student-plans/student-memberships.service.js';
import { BillingAutomationWorker } from '../../workers/src/billing-automation.worker.js';
import {
  workerContext,
  WorkerExecutionContext,
} from '../../workers/src/worker-context.js';
import { randomUUID } from 'crypto';

describe('P25a-2 Branch Scoping: Batch 3 (Billing, Payroll, Dashboard, Conductor) + Workers', () => {
  const crypto = new CryptoService();
  const audit = new AuditService();
  const numbering = new NumberingService();
  const taxSettings = new TaxSettingsService(audit);
  const collectionsSummary = new CollectionsSummaryService();
  const creditLedger = new CreditLedgerService(audit);
  const invoicesService = new InvoicesService(numbering, taxSettings, audit);
  const paymentsService = new PaymentsService(numbering, audit);
  const refundsService = new RefundsService(numbering, creditLedger, audit);
  const remindersService = new RemindersService(audit);
  const renewalsService = new RenewalsService(invoicesService, paymentsService, audit);
  const gatewaysService = new GatewaysService(audit);
  const payrollService = new PayrollService(audit, invoicesService, paymentsService);
  const dashboardService = new DashboardService();
  const conductorService = new ConductorService(audit);
  const conflicts = new ConflictValidationService();
  const classTypesService = new ClassTypesService(audit);
  const batchesService = new BatchesService(conflicts, audit);
  const studentsService = new StudentsService(crypto, audit);
  const plansService = new PlansService(audit);
  const studentMembershipsService = new StudentMembershipsService(audit);

  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];

  let tenantId: string;
  let otherTenantId: string;
  let branchAId: string;
  let branchBId: string;
  let otherBranchId: string;

  let ownerUserId: string;
  let managerAUserId: string;
  let instructorAUserId: string;
  let instructorBUserId: string;
  let instructorMultiUserId: string;

  let studentAId: string;
  let studentBId: string;
  let studentOtherId: string;

  let planId: string;
  let otherPlanId: string;
  let membershipAId: string;
  let membershipBId: string;

  let invoiceAId: string;
  let invoiceBId: string;
  let paymentAId: string;
  let paymentBId: string;
  let reminderAId: string;
  let reminderBId: string;

  let sessionAId: string;
  let sessionBId: string;
  let sequenceVersionId: string;

  beforeAll(async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const [org, otherOrg] = await Promise.all([
      prisma.organization.create({
        data: { name: `Ananda Studio ${suffix}`, slug: `ananda-${suffix}` },
      }),
      prisma.organization.create({
        data: { name: `Prana Studio ${suffix}`, slug: `prana-${suffix}` },
      }),
    ]);
    tenantId = org.id;
    otherTenantId = otherOrg.id;
    createdOrgIds.push(tenantId, otherTenantId);

    const [bA, bB, bOther] = await Promise.all([
      prisma.branch.create({
        data: {
          tenantId,
          name: 'Indiranagar',
          slug: `ind-${suffix}`,
          streetAddress: '100 Ft Rd',
          city: 'Bengaluru',
          state: 'Karnataka',
          stateCode: '29',
          postalCode: '560038',
          phone: '+918011110001',
          email: `ind-${suffix}@yogaos-test.in`,
        },
      }),
      prisma.branch.create({
        data: {
          tenantId,
          name: 'Koramangala',
          slug: `krm-${suffix}`,
          streetAddress: '80 Ft Rd',
          city: 'Bengaluru',
          state: 'Karnataka',
          stateCode: '29',
          postalCode: '560034',
          phone: '+918011110002',
          email: `krm-${suffix}@yogaos-test.in`,
        },
      }),
      prisma.branch.create({
        data: {
          tenantId: otherTenantId,
          name: 'Bandra',
          slug: `bnd-${suffix}`,
          streetAddress: 'Hill Rd',
          city: 'Mumbai',
          state: 'Maharashtra',
          stateCode: '27',
          postalCode: '400050',
          phone: '+912211110003',
          email: `bnd-${suffix}@yogaos-test.in`,
        },
      }),
    ]);
    branchAId = bA.id;
    branchBId = bB.id;
    otherBranchId = bOther.id;

    const [owner, mgrA, instA, instB, instMulti] = await Promise.all([
      prisma.user.create({ data: { email: `own-b3-${suffix}@yogaos-test.in`, fullName: 'Owner' } }),
      prisma.user.create({ data: { email: `mgra-b3-${suffix}@yogaos-test.in`, fullName: 'Manager A' } }),
      prisma.user.create({ data: { email: `insta-b3-${suffix}@yogaos-test.in`, fullName: 'Instructor A' } }),
      prisma.user.create({ data: { email: `instb-b3-${suffix}@yogaos-test.in`, fullName: 'Instructor B' } }),
      prisma.user.create({ data: { email: `instm-b3-${suffix}@yogaos-test.in`, fullName: 'Instructor Multi' } }),
    ]);
    ownerUserId = owner.id;
    managerAUserId = mgrA.id;
    instructorAUserId = instA.id;
    instructorBUserId = instB.id;
    instructorMultiUserId = instMulti.id;
    createdUserIds.push(ownerUserId, managerAUserId, instructorAUserId, instructorBUserId, instructorMultiUserId);

    const [mOwner, mMgrA, mInstA, mInstB, mInstMulti] = await Promise.all([
      prisma.organizationMember.create({
        data: { tenantId, userId: ownerUserId, role: UserRole.OWNER, status: MemberStatus.ACTIVE, allBranches: true },
      }),
      prisma.organizationMember.create({
        data: { tenantId, userId: managerAUserId, role: UserRole.MANAGER, status: MemberStatus.ACTIVE, allBranches: false },
      }),
      prisma.organizationMember.create({
        data: { tenantId, userId: instructorAUserId, role: UserRole.INSTRUCTOR, status: MemberStatus.ACTIVE, allBranches: false },
      }),
      prisma.organizationMember.create({
        data: { tenantId, userId: instructorBUserId, role: UserRole.INSTRUCTOR, status: MemberStatus.ACTIVE, allBranches: false },
      }),
      prisma.organizationMember.create({
        data: { tenantId, userId: instructorMultiUserId, role: UserRole.INSTRUCTOR, status: MemberStatus.ACTIVE, allBranches: true },
      }),
    ]);

    await prisma.organizationMemberBranch.createMany({
      data: [
        { memberId: mMgrA.id, branchId: branchAId },
        { memberId: mInstA.id, branchId: branchAId },
        { memberId: mInstB.id, branchId: branchBId },
      ],
    });
    void mOwner;
    void mInstMulti;

    const [roomA, roomB] = await Promise.all([
      prisma.room.create({ data: { tenantId, branchId: branchAId, name: 'Shala A', maxMatCapacity: 20 } }),
      prisma.room.create({ data: { tenantId, branchId: branchBId, name: 'Shala B', maxMatCapacity: 20 } }),
    ]);

    const ct = await classTypesService.createClassType(
      tenantId,
      { name: 'Vinyasa', durationMins: 60 },
      ownerUserId
    );

    const now = new Date();
    const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const tomorrowEnd = new Date(tomorrow.getTime() + 2 * 24 * 60 * 60 * 1000);

    const [batchA, batchB] = await Promise.all([
      batchesService.createBatch(
        tenantId,
        {
          name: 'Morning A',
          classTypeId: ct.id,
          branchId: branchAId,
          roomId: roomA.id,
          instructorId: instructorAUserId,
          scheduleType: 'RECURRING_WEEKLY',
          startDate: tomorrow.toISOString(),
          endDate: tomorrowEnd.toISOString(),
          capacity: 15,
          sessionDurationMins: 60,
          daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
          startTime: '06:00',
          endTime: '07:00',
        },
        ownerUserId
      ),
      batchesService.createBatch(
        tenantId,
        {
          name: 'Morning B',
          classTypeId: ct.id,
          branchId: branchBId,
          roomId: roomB.id,
          instructorId: instructorBUserId,
          scheduleType: 'RECURRING_WEEKLY',
          startDate: tomorrow.toISOString(),
          endDate: tomorrowEnd.toISOString(),
          capacity: 15,
          sessionDurationMins: 60,
          daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
          startTime: '06:00',
          endTime: '07:00',
        },
        ownerUserId
      ),
    ]);

    // Also add today's sessions (for dashboard and multi-branch instructor payroll aggregation)
    const todayStartA = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9, 0, 0);
    const todayEndA = new Date(todayStartA.getTime() + 60 * 60 * 1000);
    const todayStartB = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 11, 0, 0);
    const todayEndB = new Date(todayStartB.getTime() + 60 * 60 * 1000);

    const [sAFirst, sBFirst] = await Promise.all([
      prisma.classSessionInstance.findFirstOrThrow({ where: { tenantId, batchId: batchA.id } }),
      prisma.classSessionInstance.findFirstOrThrow({ where: { tenantId, batchId: batchB.id } }),
    ]);

    // Create published sequence & attach to sessionA and sessionB
    const asana = await prisma.asana.create({
      data: {
        tenantId,
        sanskritName: 'Tadasana',
        englishName: 'Mountain Pose',
        category: 'STANDING',
      },
    });
    const seq = await prisma.sequence.create({
      data: {
        tenantId,
        creatorUserId: ownerUserId,
        title: 'Foundations Flow',
        status: 'PUBLISHED',
      },
    });
    const seqVer = await prisma.sequenceVersion.create({
      data: {
        tenantId,
        sequenceId: seq.id,
        versionNumber: 1,
        status: 'PUBLISHED',
        totalEstimatedDurationSecs: 60,
        publishedAt: now,
      },
    });
    sequenceVersionId = seqVer.id;
    await prisma.sequenceStep.create({
      data: {
        tenantId,
        sequenceVersionId,
        stepOrder: 1,
        asanaId: asana.id,
        asanaNameSnapshot: 'Mountain Pose',
        durationSeconds: 60,
      },
    });

    await Promise.all([
      prisma.classSessionInstance.update({
        where: { id: sAFirst.id },
        data: {
          startTimestamp: todayStartA,
          endTimestamp: todayEndA,
          sessionDate: new Date(now.getFullYear(), now.getMonth(), now.getDate()),
          attachedSequenceVersionId: sequenceVersionId,
        },
      }),
      prisma.classSessionInstance.update({
        where: { id: sBFirst.id },
        data: {
          startTimestamp: todayStartB,
          endTimestamp: todayEndB,
          sessionDate: new Date(now.getFullYear(), now.getMonth(), now.getDate()),
          attachedSequenceVersionId: sequenceVersionId,
        },
      }),
      // Multi-branch instructor sessions: 1 in Branch A, 2 in Branch B
      prisma.classSessionInstance.create({
        data: {
          tenantId,
          batchId: batchA.id,
          classTypeId: ct.id,
          branchId: branchAId,
          roomId: roomA.id,
          instructorId: instructorMultiUserId,
          sessionDate: new Date(now.getFullYear(), now.getMonth(), now.getDate()),
          startTimestamp: new Date(todayStartA.getTime() + 4 * 60 * 60 * 1000),
          endTimestamp: new Date(todayEndA.getTime() + 4 * 60 * 60 * 1000),
          capacity: 15,
          status: 'COMPLETED',
        },
      }),
      prisma.classSessionInstance.create({
        data: {
          tenantId,
          batchId: batchB.id,
          classTypeId: ct.id,
          branchId: branchBId,
          roomId: roomB.id,
          instructorId: instructorMultiUserId,
          sessionDate: new Date(now.getFullYear(), now.getMonth(), now.getDate()),
          startTimestamp: new Date(todayStartB.getTime() + 4 * 60 * 60 * 1000),
          endTimestamp: new Date(todayEndB.getTime() + 4 * 60 * 60 * 1000),
          capacity: 15,
          status: 'COMPLETED',
        },
      }),
      prisma.classSessionInstance.create({
        data: {
          tenantId,
          batchId: batchB.id,
          classTypeId: ct.id,
          branchId: branchBId,
          roomId: roomB.id,
          instructorId: instructorMultiUserId,
          sessionDate: new Date(now.getFullYear(), now.getMonth(), now.getDate()),
          startTimestamp: new Date(todayStartB.getTime() + 6 * 60 * 60 * 1000),
          endTimestamp: new Date(todayEndB.getTime() + 6 * 60 * 60 * 1000),
          capacity: 15,
          status: 'COMPLETED',
        },
      }),
    ]);
    sessionAId = sAFirst.id;
    sessionBId = sBFirst.id;

    // Students
    const [stA, stB, stOther] = await Promise.all([
      studentsService.createStudent(
        tenantId,
        {
          homeBranchId: branchAId,
          fullName: 'Aarav BranchA',
          mobilePhone: `+919871${Math.floor(100000 + Math.random() * 899999)}`,
          email: `aarav-${suffix}@yogaos-test.in`,
          emergencyContactName: 'Parent A',
          emergencyContactPhone: '+919871000001',
          emergencyContactRelation: 'Parent',
        },
        ownerUserId
      ),
      studentsService.createStudent(
        tenantId,
        {
          homeBranchId: branchBId,
          fullName: 'Meera BranchB',
          mobilePhone: `+919872${Math.floor(100000 + Math.random() * 899999)}`,
          email: `meera-${suffix}@yogaos-test.in`,
          emergencyContactName: 'Parent B',
          emergencyContactPhone: '+919872000002',
          emergencyContactRelation: 'Parent',
        },
        ownerUserId
      ),
      studentsService.createStudent(
        otherTenantId,
        {
          homeBranchId: otherBranchId,
          fullName: 'Rohan OtherOrg',
          mobilePhone: `+919873${Math.floor(100000 + Math.random() * 899999)}`,
          email: `rohan-${suffix}@yogaos-test.in`,
          emergencyContactName: 'Parent C',
          emergencyContactPhone: '+919873000003',
          emergencyContactRelation: 'Parent',
        },
        ownerUserId
      ),
    ]);
    studentAId = stA.id;
    studentBId = stB.id;
    studentOtherId = stOther.id;

    // Plans & active memberships expiring in 3 days (for reminders + renewals)
    const [pMain, pOther] = await Promise.all([
      plansService.createPlan(
        tenantId,
        { name: 'Monthly Studio', planType: 'TIME_UNLIMITED', price: 2500, validityDays: 30, isMultiBranchValid: true },
        ownerUserId
      ),
      plansService.createPlan(
        otherTenantId,
        { name: 'Other Monthly', planType: 'TIME_UNLIMITED', price: 3000, validityDays: 30, isMultiBranchValid: true },
        ownerUserId
      ),
    ]);
    planId = pMain.id;
    otherPlanId = pOther.id;

    const expIn3Days = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
    const [mA, mB] = await Promise.all([
      studentMembershipsService.assignMembership(
        tenantId,
        { studentId: studentAId, membershipPlanId: planId, homeBranchId: branchAId },
        ownerUserId
      ),
      studentMembershipsService.assignMembership(
        tenantId,
        { studentId: studentBId, membershipPlanId: planId, homeBranchId: branchBId },
        ownerUserId
      ),
    ]);
    membershipAId = mA.id;
    membershipBId = mB.id;
    await prisma.studentMembership.updateMany({
      where: { id: { in: [membershipAId, membershipBId] } },
      data: { expiryDate: expIn3Days },
    });

    // Leads for Dashboard
    await prisma.lead.createMany({
      data: [
        { tenantId, branchId: branchAId, fullName: 'Lead Alpha', phone: '+919800000001', status: 'NEW' },
        { tenantId, branchId: branchBId, fullName: 'Lead Beta', phone: '+919800000002', status: 'NEW' },
      ],
    });

    // Invoices, payments & refunds across Branch A and Branch B (sequential to avoid invoice/receipt numbering race)
    const invA = await invoicesService.createInvoice(
      tenantId,
      {
        studentId: studentAId,
        branchId: branchAId,
        lineItems: [{ description: 'Branch A Fee', quantity: 1, unitPrice: 1000, taxRatePercent: 0 }],
      },
      ownerUserId
    );
    const invB = await invoicesService.createInvoice(
      tenantId,
      {
        studentId: studentBId,
        branchId: branchBId,
        lineItems: [{ description: 'Branch B Fee', quantity: 1, unitPrice: 5000, taxRatePercent: 0 }],
      },
      ownerUserId
    );
    invoiceAId = invA.id;
    invoiceBId = invB.id;

    const payA = await paymentsService.recordPayment(
      tenantId,
      { studentId: studentAId, invoiceId: invoiceAId, branchId: branchAId, amount: 1000, paymentMode: 'UPI' },
      ownerUserId
    );
    const payB = await paymentsService.recordPayment(
      tenantId,
      { studentId: studentBId, invoiceId: invoiceBId, branchId: branchBId, amount: 5000, paymentMode: 'CASH' },
      ownerUserId
    );
    paymentAId = payA.id;
    paymentBId = payB.id;

    await refundsService.processRefund(
      tenantId,
      { paymentTransactionId: paymentAId, amount: 200, reason: 'Branch A partial refund', restoreMembershipCredit: false },
      ownerUserId
    );
    await refundsService.processRefund(
      tenantId,
      { paymentTransactionId: paymentBId, amount: 1500, reason: 'Branch B partial refund', restoreMembershipCredit: false },
      ownerUserId
    );

    // Reminders in Branch A and Branch B
    const futureRemind = new Date(now.getTime() + 60 * 60 * 1000).toISOString();
    const remA = await remindersService.createReminder(
      tenantId,
      {
        studentId: studentAId,
        invoiceId: invoiceAId,
        reminderType: 'INVOICE_OVERDUE',
        channel: 'EMAIL',
        messageBody: 'Hello Branch A',
        scheduledFor: futureRemind,
      },
      ownerUserId
    );
    const remB = await remindersService.createReminder(
      tenantId,
      {
        studentId: studentBId,
        invoiceId: invoiceBId,
        reminderType: 'INVOICE_OVERDUE',
        channel: 'EMAIL',
        messageBody: 'Hello Branch B',
        scheduledFor: futureRemind,
      },
      ownerUserId
    );
    reminderAId = remA.id;
    reminderBId = remB.id;
  });

  afterAll(async () => {
    await prisma.organization.deleteMany({ where: { id: { in: createdOrgIds } } });
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  });

  it('1. Billing (invoices, payments, refunds, collections summary, reminders, renewals, tax/gateways) enforces branch isolation', async () => {
    const scopeA = { allBranches: false, allowedBranchIds: [branchAId] };

    // Invoices
    const listA = await invoicesService.getInvoices(tenantId, {}, scopeA);
    expect(listA.some((i) => i.id === invoiceAId)).toBe(true);
    expect(listA.some((i) => i.id === invoiceBId)).toBe(false);
    await expect(invoicesService.getInvoices(tenantId, { branchId: branchBId }, scopeA)).rejects.toThrow(
      ForbiddenException
    );
    await expect(invoicesService.getInvoice(tenantId, invoiceBId, scopeA)).rejects.toThrow(
      ForbiddenException
    );
    await expect(
      invoicesService.createInvoice(
        tenantId,
        {
          studentId: studentBId,
          branchId: branchBId,
          lineItems: [{ description: 'Cross branch', quantity: 1, unitPrice: 500 }],
        },
        managerAUserId,
        scopeA
      )
    ).rejects.toThrow(ForbiddenException);

    const unpaidBInv = await invoicesService.createInvoice(
      tenantId,
      { studentId: studentBId, branchId: branchBId, lineItems: [{ description: 'Void test', quantity: 1, unitPrice: 100 }] },
      ownerUserId
    );
    await expect(
      invoicesService.voidInvoice(tenantId, unpaidBInv.id, 'Unauthorized void', managerAUserId, scopeA)
    ).rejects.toThrow(ForbiddenException);

    // Payments
    const paysA = await paymentsService.getPayments(tenantId, {}, scopeA);
    expect(paysA.some((p) => p.id === paymentAId)).toBe(true);
    expect(paysA.some((p) => p.id === paymentBId)).toBe(false);
    await expect(paymentsService.getPayment(tenantId, paymentBId, scopeA)).rejects.toThrow(ForbiddenException);
    await expect(paymentsService.getStudentPayments(tenantId, studentBId, scopeA)).rejects.toThrow(
      ForbiddenException
    );
    await expect(
      paymentsService.recordPayment(
        tenantId,
        { studentId: studentBId, branchId: branchBId, amount: 100, paymentMode: 'CASH' },
        managerAUserId,
        scopeA
      )
    ).rejects.toThrow(ForbiddenException);

    // Refunds & Credit Notes
    const refundsA = await refundsService.getRefunds(tenantId, {}, scopeA);
    expect(refundsA.some((r) => r.paymentTransactionId === paymentAId)).toBe(true);
    expect(refundsA.some((r) => r.paymentTransactionId === paymentBId)).toBe(false);
    await expect(
      refundsService.processRefund(
        tenantId,
        { paymentTransactionId: paymentBId, amount: 100, reason: 'Cross branch refund', restoreMembershipCredit: false },
        managerAUserId,
        scopeA
      )
    ).rejects.toThrow(ForbiddenException);

    const notesA = await refundsService.getCreditNotes(tenantId, undefined, scopeA);
    expect(notesA.some((cn) => cn.invoiceId === invoiceAId)).toBe(true);
    expect(notesA.some((cn) => cn.invoiceId === invoiceBId)).toBe(false);

    // Collections summary excludes Branch B (pass undefined for local "today")
    const summaryA = await collectionsSummary.getDailySummary(tenantId, undefined, scopeA);
    expect(summaryA.totalCollected).toBe(1000);
    expect(summaryA.totalRefunded).toBe(200);
    expect(summaryA.netCollected).toBe(800);

    // Reminders
    const remListA = await remindersService.getReminders(tenantId, {}, scopeA);
    expect(remListA.items.some((r) => r.id === reminderAId)).toBe(true);
    expect(remListA.items.some((r) => r.id === reminderBId)).toBe(false);
    await expect(
      remindersService.createReminder(
        tenantId,
        { studentId: studentBId, reminderType: 'INVOICE_OVERDUE', channel: 'EMAIL', messageBody: 'Denied' },
        managerAUserId,
        scopeA
      )
    ).rejects.toThrow(ForbiddenException);
    await expect(
      remindersService.dispatchReminder(tenantId, reminderBId, managerAUserId, scopeA)
    ).rejects.toThrow(ForbiddenException);
    await expect(
      remindersService.retryReminder(tenantId, reminderBId, managerAUserId, scopeA)
    ).rejects.toThrow(ForbiddenException);

    const scanResultA = await remindersService.scanAndGenerateReminders(tenantId, scopeA);
    expect(scanResultA.scannedExpiringMemberships).toBe(1);

    // Renewals
    const upcomingA = await renewalsService.getUpcomingRenewals(tenantId, { daysAhead: 7 }, scopeA);
    expect(upcomingA.items.some((m) => m.id === membershipAId)).toBe(true);
    expect(upcomingA.items.some((m) => m.id === membershipBId)).toBe(false);
    await expect(
      renewalsService.getUpcomingRenewals(tenantId, { branchId: branchBId }, scopeA)
    ).rejects.toThrow(ForbiddenException);
    await expect(
      renewalsService.renewMembership(
        tenantId,
        { studentMembershipId: membershipBId, collectPaymentNow: false },
        managerAUserId,
        scopeA
      )
    ).rejects.toThrow(ForbiddenException);

    // Tax settings & Gateways require allBranches
    await expect(
      taxSettings.updateTaxSettings(tenantId, { defaultTaxRatePercent: 12 }, managerAUserId, scopeA)
    ).rejects.toThrow(ForbiddenException);
    await expect(gatewaysService.getConfigs(tenantId, scopeA)).rejects.toThrow(ForbiddenException);
    await expect(
      gatewaysService.upsertConfig(tenantId, { provider: 'RAZORPAY', isEnabled: true }, managerAUserId, scopeA)
    ).rejects.toThrow(ForbiddenException);
    await expect(gatewaysService.getWebhookEvents(tenantId, {}, scopeA)).rejects.toThrow(
      ForbiddenException
    );
    // Staff-side online checkout is switched off for everyone (manual verified payments only).
    await expect(
      gatewaysService.initiateCheckout(tenantId, { invoiceId: unpaidBInv.id, provider: 'RAZORPAY' }, managerAUserId, scopeA)
    ).rejects.toThrow(/not implemented/);

    // Guard check with @RequireAllBranches metadata
    const guard = new BranchScopeGuard(new Reflector());
    class OrgConfigCtrl {
      updateTax() {}
    }
    Reflect.defineMetadata(
      REQUIRE_ALL_BRANCHES_KEY,
      true,
      OrgConfigCtrl.prototype.updateTax
    );
    const fakeCtx = {
      getHandler: () => OrgConfigCtrl.prototype.updateTax,
      getClass: () => OrgConfigCtrl,
      switchToHttp: () => ({
        getRequest: () => ({
          user: { id: managerAUserId, allBranches: false, allowedBranchIds: [branchAId] },
        }),
      }),
    } as unknown as ExecutionContext;
    expect(() => guard.canActivate(fakeCtx)).toThrow(ForbiddenException);
  });

  it('2. Payroll scopes session aggregation to allowedBranches and blocks Branch B / multi-branch payouts', async () => {
    const scopeA = { allBranches: false, allowedBranchIds: [branchAId] };

    // Create payout for Branch B teacher by owner first so we also check list filtering
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59).toISOString();

    const payoutB = await payrollService.createTeacherPayout(
      tenantId,
      { instructorId: instructorBUserId, periodStart: monthStart, periodEnd: monthEnd },
      ownerUserId
    );

    const overviewA = await payrollService.getOverview(tenantId, monthStart, monthEnd, scopeA);
    // Only Instructor A and Multi appear; Instructor B is excluded
    expect(overviewA.teachers.some((t) => t.instructorId === instructorAUserId)).toBe(true);
    expect(overviewA.teachers.some((t) => t.instructorId === instructorBUserId)).toBe(false);
    // Multi-branch instructor has 1 session in Branch A + 2 in Branch B -> overviewA counts only 1!
    const multiRow = overviewA.teachers.find((t) => t.instructorId === instructorMultiUserId);
    expect(multiRow?.periodSessionsCount).toBe(1);
    // Student fees exclude Student B; payouts exclude Instructor B
    expect(overviewA.studentFees.some((s) => s.studentId === studentAId)).toBe(true);
    expect(overviewA.studentFees.some((s) => s.studentId === studentBId)).toBe(false);
    expect(overviewA.payouts.some((p) => p.id === payoutB.id)).toBe(false);

    // Branch A manager CAN manage & settle single-branch Instructor A
    await payrollService.updateTeacherCompensation(
      tenantId,
      instructorAUserId,
      { payModel: 'PER_SESSION', perSessionRate: 750 },
      managerAUserId,
      scopeA
    );
    // Payouts pay only for classes already taught (completed or ended) in the period.
    const instASessions = await prisma.classSessionInstance.findMany({
      where: { tenantId, instructorId: instructorAUserId, branchId: branchAId, status: { not: 'CANCELLED' }, startTimestamp: { gte: new Date(monthStart), lte: new Date(monthEnd) } },
      select: { status: true, endTimestamp: true },
    });
    const expectedInstASessions = instASessions.filter((s) => s.status === 'COMPLETED' || s.endTimestamp <= new Date()).length;
    const payoutA = await payrollService.createTeacherPayout(
      tenantId,
      { instructorId: instructorAUserId, periodStart: monthStart, periodEnd: monthEnd },
      managerAUserId,
      scopeA
    );
    expect(payoutA.sessionsCount).toBe(expectedInstASessions);
    await payrollService.markPayoutPaid(
      tenantId,
      payoutA.id,
      { paymentMode: 'BANK_TRANSFER', payoutReference: 'UTR-A-1' },
      managerAUserId,
      scopeA
    );

    // Branch A manager CANNOT manage/create/pay for Branch B teacher OR multi-branch org teacher
    await expect(
      payrollService.updateTeacherCompensation(
        tenantId,
        instructorBUserId,
        { payModel: 'PER_SESSION', perSessionRate: 500 },
        managerAUserId,
        scopeA
      )
    ).rejects.toThrow(ForbiddenException);
    await expect(
      payrollService.createTeacherPayout(
        tenantId,
        { instructorId: instructorMultiUserId, periodStart: monthStart, periodEnd: monthEnd },
        managerAUserId,
        scopeA
      )
    ).rejects.toThrow(ForbiddenException);
    await expect(
      payrollService.markPayoutPaid(
        tenantId,
        payoutB.id,
        { paymentMode: 'CASH' },
        managerAUserId,
        scopeA
      )
    ).rejects.toThrow(ForbiddenException);
  });

  it('3. Dashboard KPIs/schedules/financials isolate by branch and reject disallowed ?branchId', async () => {
    const managerAUser: any = {
      id: managerAUserId,
      email: 'mgr@yogaos-test.in',
      fullName: 'Manager A',
      activeTenantId: tenantId,
      activeRole: UserRole.MANAGER,
      allBranches: false,
      allowedBranchIds: [branchAId],
    };

    // Add one COMPLETED payment in Branch A and one COMPLETED payment in Branch B so COMPLETED financial totals differ per branch
    await paymentsService.recordPayment(
      tenantId,
      { studentId: studentAId, branchId: branchAId, amount: 750, paymentMode: 'UPI' },
      ownerUserId
    );
    await paymentsService.recordPayment(
      tenantId,
      { studentId: studentBId, branchId: branchBId, amount: 4000, paymentMode: 'CASH' },
      ownerUserId
    );

    const opsA = await dashboardService.getOperationsData(tenantId, {}, managerAUser);
    expect(opsA.todaySessions.every((s) => s.branchId === branchAId)).toBe(true);
    expect(opsA.leadPipeline.totalLeads).toBe(1);
    expect(opsA.financialSummary?.totalCollectedMonth).toBe(750);

    await expect(
      dashboardService.getOperationsData(tenantId, { branchId: branchBId }, managerAUser)
    ).rejects.toThrow(ForbiddenException);
  });

  it('4. Conductor enforces sessionInstance.branchId across init, read, actions, sync, recovery, history, abandoned', async () => {
    const scopeA = { allBranches: false, allowedBranchIds: [branchAId] };

    // Initialize Branch B session as owner so Branch B conductor session exists
    await conductorService.initSession(
      tenantId,
      { sessionInstanceId: sessionBId, sequenceVersionId },
      ownerUserId,
      UserRole.OWNER
    );

    // Branch A manager succeeds on Branch A
    const cA = await conductorService.initSession(
      tenantId,
      { sessionInstanceId: sessionAId, sequenceVersionId },
      managerAUserId,
      UserRole.MANAGER,
      scopeA
    );
    expect(cA.sessionInstanceId).toBe(sessionAId);
    const manifestA = await conductorService.getMediaManifest(
      tenantId,
      sessionAId,
      managerAUserId,
      UserRole.MANAGER,
      scopeA
    );
    expect(manifestA.sessionInstanceId).toBe(sessionAId);

    // Branch A manager blocked on ALL Branch B conductor operations
    await expect(
      conductorService.initSession(
        tenantId,
        { sessionInstanceId: sessionBId, sequenceVersionId },
        managerAUserId,
        UserRole.MANAGER,
        scopeA
      )
    ).rejects.toThrow(ForbiddenException);
    await expect(
      conductorService.getSession(tenantId, sessionBId, managerAUserId, UserRole.MANAGER, scopeA)
    ).rejects.toThrow(ForbiddenException);
    await expect(
      conductorService.getMediaManifest(tenantId, sessionBId, managerAUserId, UserRole.MANAGER, scopeA)
    ).rejects.toThrow(ForbiddenException);
    await expect(
      conductorService.submitPreparation(
        tenantId,
        sessionBId,
        {
          clientEventUuid: randomUUID(),
          status: 'OFFLINE_READY',
          verifiedAssetsCount: 0,
          totalBytesVerified: 0,
          verificationErrors: [],
        },
        managerAUserId,
        UserRole.MANAGER,
        scopeA
      )
    ).rejects.toThrow(ForbiddenException);
    await expect(
      conductorService.executeAction(
        tenantId,
        sessionBId,
        {
          action: 'START',
          clientEventUuid: randomUUID(),
          clientTimestamp: new Date().toISOString(),
        },
        managerAUserId,
        UserRole.MANAGER,
        scopeA
      )
    ).rejects.toThrow(ForbiddenException);
    await expect(
      conductorService.syncEvents(
        tenantId,
        sessionBId,
        { events: [] },
        managerAUserId,
        UserRole.MANAGER,
        scopeA
      )
    ).rejects.toThrow(ForbiddenException);
    await expect(
      conductorService.getRecoveryState(tenantId, sessionBId, managerAUserId, UserRole.MANAGER, scopeA)
    ).rejects.toThrow(ForbiddenException);
    await expect(
      conductorService.recoverSession(
        tenantId,
        sessionBId,
        { action: 'RESUME', clientEventUuid: randomUUID() },
        managerAUserId,
        UserRole.MANAGER,
        scopeA
      )
    ).rejects.toThrow(ForbiddenException);
    await expect(
      conductorService.getSessionEvents(tenantId, sessionBId, managerAUserId, UserRole.MANAGER, scopeA)
    ).rejects.toThrow(ForbiddenException);

    // History hides Branch B and rejects ?branchId=branchBId
    const histA = await conductorService.getSessionHistory(
      tenantId,
      { limit: 50, offset: 0 },
      managerAUserId,
      UserRole.MANAGER,
      scopeA
    );
    expect(histA.items.every((h) => h.sessionInstanceId === sessionAId)).toBe(true);
    await expect(
      conductorService.getSessionHistory(
        tenantId,
        { branchId: branchBId, limit: 50, offset: 0 },
        managerAUserId,
        UserRole.MANAGER,
        scopeA
      )
    ).rejects.toThrow(ForbiddenException);

    // Abandoned sweep scoped to Branch A leaves Branch B untouched
    const staleDate = new Date(Date.now() - 120 * 60 * 1000);
    await prisma.conductorSession.updateMany({
      where: { tenantId, sessionInstanceId: { in: [sessionAId, sessionBId] } },
      data: { lastHeartbeatAt: staleDate },
    });
    const abandonedCountA = await conductorService.checkAbandonedSessions(tenantId, 30, scopeA);
    expect(abandonedCountA).toBe(1);
    const [afterA, afterB] = await Promise.all([
      prisma.conductorSession.findUniqueOrThrow({ where: { sessionInstanceId: sessionAId } }),
      prisma.conductorSession.findUniqueOrThrow({ where: { sessionInstanceId: sessionBId } }),
    ]);
    expect(afterA.status).toBe('INTERRUPTED_ABANDONED');
    expect(afterB.status).toBe('READY');
  });

  it('5. Worker executes each reminder and lapsed membership group in isolated { tenantId, branchId } AsyncLocalStorage context', async () => {
    const pastTime = new Date(Date.now() - 5 * 60 * 1000);
    const fortyDaysAgo = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);

    // Make reminder A & B due + create 1 due reminder in otherTenantId
    await prisma.billingReminder.updateMany({
      where: { id: { in: [reminderAId, reminderBId] } },
      data: { scheduledFor: pastTime, status: NotificationDeliveryStatus.PENDING },
    });
    const remOther = await prisma.billingReminder.create({
      data: {
        tenantId: otherTenantId,
        studentId: studentOtherId,
        reminderType: 'INVOICE_OVERDUE',
        channel: 'EMAIL',
        recipient: 'rohan@yogaos-test.in',
        messageBody: 'Other tenant due reminder',
        status: NotificationDeliveryStatus.PENDING,
        scheduledFor: pastTime,
      },
    });

    // Create 3 expired memberships (> 30 days) across (tenantId, branchA), (tenantId, branchB), (otherTenantId, otherBranch)
    const expStart = new Date(Date.now() - 75 * 24 * 60 * 60 * 1000);
    const [expA, expB, expOther] = await Promise.all([
      prisma.studentMembership.create({
        data: {
          tenantId,
          studentId: studentAId,
          membershipPlanId: planId,
          homeBranchId: branchAId,
          planNameSnapshot: 'Expired A',
          planTypeSnapshot: 'TIME_UNLIMITED',
          priceSnapshot: 1000,
          startDate: expStart,
          expiryDate: fortyDaysAgo,
          status: 'ACTIVE',
          renewalStatus: MembershipRenewalStatus.UPCOMING,
        },
      }),
      prisma.studentMembership.create({
        data: {
          tenantId,
          studentId: studentBId,
          membershipPlanId: planId,
          homeBranchId: branchBId,
          planNameSnapshot: 'Expired B',
          planTypeSnapshot: 'TIME_UNLIMITED',
          priceSnapshot: 1000,
          startDate: expStart,
          expiryDate: fortyDaysAgo,
          status: 'ACTIVE',
          renewalStatus: MembershipRenewalStatus.UPCOMING,
        },
      }),
      prisma.studentMembership.create({
        data: {
          tenantId: otherTenantId,
          studentId: studentOtherId,
          membershipPlanId: otherPlanId,
          homeBranchId: otherBranchId,
          planNameSnapshot: 'Expired Other',
          planTypeSnapshot: 'TIME_UNLIMITED',
          priceSnapshot: 1000,
          startDate: expStart,
          expiryDate: fortyDaysAgo,
          status: 'ACTIVE',
          renewalStatus: MembershipRenewalStatus.UPCOMING,
        },
      }),
    ]);

    const observedContexts: WorkerExecutionContext[] = [];
    const worker = new BillingAutomationWorker();
    await worker.processBillingAutomation({
      onContextEnter: (ctx) => observedContexts.push(ctx),
    });

    // Context does not leak outside workerContext.run()
    expect(workerContext.get()).toBeUndefined();

    // Verify all 3 tenant/branch combinations were isolated cleanly
    expect(
      observedContexts.some(
        (c) =>
          c.tenantId === tenantId &&
          c.branchId === branchAId &&
          c.actorType === 'SYSTEM_WORKER' &&
          !c.branchScope.allBranches &&
          c.branchScope.allowedBranchIds.join(',') === branchAId
      )
    ).toBe(true);
    expect(
      observedContexts.some(
        (c) =>
          c.tenantId === tenantId &&
          c.branchId === branchBId &&
          c.branchScope.allowedBranchIds.join(',') === branchBId
      )
    ).toBe(true);
    expect(
      observedContexts.some(
        (c) =>
          c.tenantId === otherTenantId &&
          c.branchId === otherBranchId &&
          c.branchScope.allowedBranchIds.join(',') === otherBranchId
      )
    ).toBe(true);

    // Every restricted context contains strictly ONE tenant's branchId and never cross-mixes
    for (const ctx of observedContexts) {
      if (ctx.tenantId === otherTenantId && ctx.branchId) {
        expect(ctx.branchId).toBe(otherBranchId);
        expect(ctx.branchScope.allowedBranchIds).not.toContain(branchAId);
        expect(ctx.branchScope.allowedBranchIds).not.toContain(branchBId);
      }
      if (ctx.tenantId === tenantId && ctx.branchId) {
        expect(ctx.branchScope.allowedBranchIds).not.toContain(otherBranchId);
      }
    }

    const [rA, rB, rO, mA, mB, mO] = await Promise.all([
      prisma.billingReminder.findUniqueOrThrow({ where: { id: reminderAId } }),
      prisma.billingReminder.findUniqueOrThrow({ where: { id: reminderBId } }),
      prisma.billingReminder.findUniqueOrThrow({ where: { id: remOther.id } }),
      prisma.studentMembership.findUniqueOrThrow({ where: { id: expA.id } }),
      prisma.studentMembership.findUniqueOrThrow({ where: { id: expB.id } }),
      prisma.studentMembership.findUniqueOrThrow({ where: { id: expOther.id } }),
    ]);

    expect(rA.status).toBe(NotificationDeliveryStatus.DELIVERED);
    expect(rB.status).toBe(NotificationDeliveryStatus.DELIVERED);
    expect(rO.status).toBe(NotificationDeliveryStatus.DELIVERED);
    expect(mA.renewalStatus).toBe(MembershipRenewalStatus.LAPSED);
    expect(mB.renewalStatus).toBe(MembershipRenewalStatus.LAPSED);
    expect(mO.renewalStatus).toBe(MembershipRenewalStatus.LAPSED);
  });
});
