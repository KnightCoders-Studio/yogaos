import crypto from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PaymentMode, PaymentStatus, ReconciliationStatus, prisma, type Prisma } from '@yogaos/database';
import type {
  BatchFeesSummary,
  EnrollmentFeeRow,
  EnrollmentFeeStatus,
  EnrollmentPaymentRow,
  RecordEnrollmentPaymentRequest,
  StudentClassesView,
} from '@yogaos/contracts';
import { AuditService } from '../../common/services/audit.service.js';
import { BranchScopeContext, applyBranchFilter, assertBranchAllowed } from '../../common/utils/branch-scope.util.js';

/**
 * Fees for class batches.
 *
 * Regular classes have no end date: each student pays per plan (monthly, 3 months, ...).
 * "Paid until" is the latest periodEnd of the student's fee payments (not the enrollment's
 * own end date, which the enroll form may fill before anything is paid). Fixed-duration
 * batches have an end date: a student is fully paid once "paid until" reaches it.
 *
 * Every fee is stored as a PaymentTransaction (linked to the enrollment with the period
 * it covers), so it shows up in Finance with no extra work.
 */

const DAY_MS = 86_400_000;
export const DEFAULT_DUE_SOON_DAYS = 7;

const FEE_INCLUDE = {
  branch: { select: { name: true } },
  batch: { select: { id: true, name: true, endDate: true } },
  student: { select: { fullName: true, mobilePhone: true } },
  pricingPackage: { select: { id: true, name: true, durationDays: true, effectivePrice: true, currency: true } },
  payments: {
    where: { status: PaymentStatus.COMPLETED },
    orderBy: { paidAt: 'desc' as const },
    select: { amount: true, paidAt: true, paymentMode: true, receiptNumber: true, periodEnd: true },
  },
  leaderboardPrizes: { where: { usedAt: null }, orderBy: [{ percent: 'desc' as const }, { month: 'asc' as const }], take: 1, select: { id: true, month: true, rank: true, percent: true } },
} satisfies Prisma.BatchEnrollmentInclude;

/** Latest day covered by completed fee payments. */
export function paidUntilFrom(payments: Array<{ periodEnd: Date | null }> | undefined): string | null {
  let max: string | null = null;
  for (const p of payments ?? []) {
    const d = storedDay(p.periodEnd);
    if (d && (!max || d > max)) max = d;
  }
  return max;
}

/** YYYY-MM-DD of an instant in the studio's timezone. */
export function localDay(at: Date, timezone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
  } catch {
    return at.toISOString().slice(0, 10);
  }
}
/** Stored enrollment/batch dates are calendar days kept as UTC timestamps. */
export function storedDay(d: Date | null | undefined): string | null {
  return d ? d.toISOString().slice(0, 10) : null;
}
export function addDays(day: string, n: number): string {
  return new Date(new Date(`${day}T00:00:00Z`).getTime() + n * DAY_MS).toISOString().slice(0, 10);
}
export function daysBetween(from: string, to: string): number {
  return Math.round((new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / DAY_MS);
}

/** Fee status of one enrollment on a given day. */
export function feeStatusFor(params: {
  paidUntil: string | null;
  batchEndDate: string | null;
  today: string;
  dueSoonDays: number;
}): { feeStatus: EnrollmentFeeStatus; daysLeft: number | null } {
  const { paidUntil, batchEndDate, today, dueSoonDays } = params;
  if (!paidUntil) return { feeStatus: 'NOT_SET', daysLeft: null };
  const daysLeft = daysBetween(today, paidUntil);
  if (batchEndDate && paidUntil >= batchEndDate) return { feeStatus: 'COMPLETE', daysLeft };
  if (daysLeft < 0) return { feeStatus: 'OVERDUE', daysLeft };
  if (daysLeft <= dueSoonDays) return { feeStatus: 'DUE_SOON', daysLeft };
  return { feeStatus: 'PAID', daysLeft };
}

/** Period a new payment covers: continues from "paid until", capped at a fixed batch's end. */
export function nextPeriod(params: {
  paidUntil: string | null;
  enrollmentStart: string | null;
  today: string;
  durationDays: number;
  batchEndDate: string | null;
  periodStart?: string | null;
}): { periodStart: string; periodEnd: string } {
  const start = params.periodStart || (params.paidUntil ? addDays(params.paidUntil, 1) : params.enrollmentStart || params.today);
  let end = addDays(start, Math.max(1, params.durationDays) - 1);
  if (params.batchEndDate && end > params.batchEndDate) end = params.batchEndDate;
  if (end < start) end = start;
  return { periodStart: start, periodEnd: end };
}

@Injectable()
export class BatchFeesService {
  constructor(private readonly audit: AuditService) {}

  private async tenantInfo(tenantId: string) {
    const org = await prisma.organization.findUnique({ where: { id: tenantId }, select: { timezone: true, currency: true } });
    return { timezone: org?.timezone || 'Asia/Kolkata', currency: org?.currency || 'INR' };
  }

  private toRow(e: any, today: string, dueSoonDays: number, currency: string): EnrollmentFeeRow {
    const paidUntil = paidUntilFrom(e.payments);
    const batchEndDate = storedDay(e.batch?.endDate);
    const { feeStatus, daysLeft } = feeStatusFor({ paidUntil, batchEndDate, today, dueSoonDays });
    const last = e.payments?.[0];
    return {
      enrollmentId: e.id,
      enrollmentStatus: e.status,
      studentId: e.studentId,
      studentName: e.student?.fullName ?? '',
      studentPhone: e.student?.mobilePhone ?? '',
      batchId: e.batchId,
      batchName: e.batch?.name ?? '',
      branchName: e.branch?.name ?? '',
      fixedDuration: Boolean(batchEndDate),
      batchEndDate,
      pricingPackageId: e.pricingPackageId ?? null,
      packageName: e.pricingPackage?.name ?? null,
      packagePrice: e.pricingPackage ? Number(e.pricingPackage.effectivePrice) : null,
      packageDurationDays: e.pricingPackage?.durationDays ?? null,
      currency: e.pricingPackage?.currency || currency,
      paidUntil,
      daysLeft,
      feeStatus,
      lastPayment: last
        ? { amount: Number(last.amount), paidAt: last.paidAt.toISOString(), paymentMode: last.paymentMode, receiptNumber: last.receiptNumber ?? null }
        : null,
      totalPaid: (e.payments ?? []).reduce((sum: number, p: any) => sum + Number(p.amount), 0),
      prize: e.leaderboardPrizes?.[0] ?? null,
    };
  }

  private summarize(rows: EnrollmentFeeRow[], today: string, dueSoonDays: number, currency: string, collectedThisMonth: number): BatchFeesSummary {
    const counts: Record<EnrollmentFeeStatus, number> = { PAID: 0, DUE_SOON: 0, OVERDUE: 0, NOT_SET: 0, COMPLETE: 0 };
    let overdueAmount = 0;
    let dueSoonAmount = 0;
    for (const r of rows) {
      counts[r.feeStatus] += 1;
      if (r.feeStatus === 'OVERDUE') overdueAmount += r.packagePrice ?? 0;
      if (r.feeStatus === 'DUE_SOON') dueSoonAmount += r.packagePrice ?? 0;
    }
    const order: Record<EnrollmentFeeStatus, number> = { OVERDUE: 0, DUE_SOON: 1, NOT_SET: 2, PAID: 3, COMPLETE: 4 };
    rows.sort((a, b) => order[a.feeStatus] - order[b.feeStatus] || (a.daysLeft ?? 0) - (b.daysLeft ?? 0) || a.studentName.localeCompare(b.studentName));
    return { today, dueSoonDays, counts, overdueAmount, dueSoonAmount, collectedThisMonth, currency, rows };
  }

  private async collectedThisMonth(tenantId: string, today: string, timezone: string, where: Record<string, unknown>) {
    // Fetch from a day early, then keep payments whose studio-local day falls in this month.
    const monthStart = `${today.slice(0, 7)}-01`;
    const rows = await prisma.paymentTransaction.findMany({
      where: { tenantId, status: PaymentStatus.COMPLETED, batchEnrollmentId: { not: null }, paidAt: { gte: new Date(new Date(`${monthStart}T00:00:00Z`).getTime() - DAY_MS) }, ...where },
      select: { amount: true, paidAt: true },
    });
    return rows.filter((r) => localDay(r.paidAt, timezone) >= monthStart).reduce((s, r) => s + Number(r.amount), 0);
  }

  async batchFees(tenantId: string, batchId: string, branchScope?: BranchScopeContext, dueSoonDays = DEFAULT_DUE_SOON_DAYS): Promise<BatchFeesSummary> {
    const batch = await prisma.classBatch.findFirst({ where: { id: batchId, tenantId }, select: { id: true, branchId: true } });
    if (!batch) throw new NotFoundException('Batch not found');
    assertBranchAllowed(batch.branchId, branchScope);
    const { timezone, currency } = await this.tenantInfo(tenantId);
    const today = localDay(new Date(), timezone);
    const enrollments = await prisma.batchEnrollment.findMany({
      where: { tenantId, batchId, status: { in: ['ACTIVE', 'PAUSED'] } },
      include: FEE_INCLUDE,
    });
    const rows = enrollments.map((e) => this.toRow(e, today, dueSoonDays, currency));
    const collected = await this.collectedThisMonth(tenantId, today, timezone, { batchEnrollment: { batchId } });
    return this.summarize(rows, today, dueSoonDays, currency, collected);
  }

  /** Studio-wide list of students whose fee is overdue or due soon (active enrollments only). */
  async feesDue(tenantId: string, branchScope?: BranchScopeContext, dueSoonDays = DEFAULT_DUE_SOON_DAYS): Promise<BatchFeesSummary> {
    const { timezone, currency } = await this.tenantInfo(tenantId);
    const today = localDay(new Date(), timezone);
    const branchWhere = applyBranchFilter('branchId', undefined, branchScope);
    const enrollments = await prisma.batchEnrollment.findMany({
      where: {
        tenantId,
        status: 'ACTIVE',
        ...branchWhere,
        batch: { deletedAt: null, status: { not: 'ARCHIVED' } },
      },
      include: FEE_INCLUDE,
      take: 2000,
    });
    const rows = enrollments
      .map((e) => this.toRow(e, today, dueSoonDays, currency))
      .filter((r) => r.feeStatus === 'OVERDUE' || r.feeStatus === 'DUE_SOON' || r.feeStatus === 'NOT_SET');
    const collected = await this.collectedThisMonth(tenantId, today, timezone, branchWhere);
    return this.summarize(rows, today, dueSoonDays, currency, collected);
  }

  async listPayments(tenantId: string, enrollmentId: string, branchScope?: BranchScopeContext): Promise<EnrollmentPaymentRow[]> {
    const e = await prisma.batchEnrollment.findFirst({ where: { id: enrollmentId, tenantId }, select: { branchId: true } });
    if (!e) throw new NotFoundException('Batch enrollment not found');
    assertBranchAllowed(e.branchId, branchScope);
    const rows = await prisma.paymentTransaction.findMany({
      where: { tenantId, batchEnrollmentId: enrollmentId },
      orderBy: { paidAt: 'desc' },
      take: 100,
    });
    return rows.map((p) => ({
      id: p.id,
      receiptNumber: p.receiptNumber,
      amount: Number(p.amount),
      currency: p.currency,
      paymentMode: p.paymentMode,
      utrReference: p.utrReference,
      paidAt: p.paidAt.toISOString(),
      periodStart: storedDay(p.periodStart),
      periodEnd: storedDay(p.periodEnd),
      notes: p.notes,
    }));
  }

  /** Record a fee payment ("Renew / Mark paid"): saves the payment and moves "paid until" forward. */
  async recordPayment(
    tenantId: string,
    enrollmentId: string,
    dto: RecordEnrollmentPaymentRequest,
    actorUserId: string,
    branchScope?: BranchScopeContext,
  ): Promise<{ payment: EnrollmentPaymentRow; fee: EnrollmentFeeRow }> {
    const { timezone, currency } = await this.tenantInfo(tenantId);
    const today = localDay(new Date(), timezone);

    const existing = await prisma.paymentTransaction.findUnique({
      where: { tenantId_idempotencyKey: { tenantId, idempotencyKey: dto.idempotencyKey } },
    });
    if (existing) {
      if (existing.batchEnrollmentId !== enrollmentId) throw new BadRequestException('This payment was already recorded for another enrollment.');
      const e = await prisma.batchEnrollment.findFirstOrThrow({ where: { id: enrollmentId, tenantId }, include: FEE_INCLUDE });
      return { payment: (await this.listPayments(tenantId, enrollmentId, branchScope)).find((p) => p.id === existing.id)!, fee: this.toRow(e, today, DEFAULT_DUE_SOON_DAYS, currency) };
    }

    const enrollment = await prisma.batchEnrollment.findFirst({
      where: { id: enrollmentId, tenantId },
      include: {
        batch: { select: { id: true, name: true, endDate: true } },
        payments: { where: { status: PaymentStatus.COMPLETED }, select: { periodEnd: true } },
      },
    });
    if (!enrollment) throw new NotFoundException('Batch enrollment not found');
    assertBranchAllowed(enrollment.branchId, branchScope);
    if (enrollment.status === 'COMPLETED' || enrollment.status === 'CANCELLED') {
      throw new BadRequestException('Fees cannot be recorded for a completed or cancelled enrollment.');
    }

    const packageId = dto.pricingPackageId || enrollment.pricingPackageId;
    if (!packageId) throw new BadRequestException('Choose a fee plan for this student first.');
    const pkg = await prisma.batchPricingPackage.findFirst({
      where: { id: packageId, tenantId, batchId: enrollment.batchId },
      select: { id: true, name: true, durationDays: true, effectivePrice: true, currency: true },
    });
    if (!pkg) throw new BadRequestException('Selected fee plan does not belong to this batch.');

    const batchEndDate = storedDay(enrollment.batch.endDate);
    const paidUntil = paidUntilFrom(enrollment.payments);
    if (batchEndDate && paidUntil && paidUntil >= batchEndDate && !dto.periodStart) {
      throw new BadRequestException('This student has already paid until the end of this batch.');
    }
    const { periodStart, periodEnd } = nextPeriod({
      paidUntil,
      enrollmentStart: storedDay(enrollment.startDate),
      today,
      durationDays: pkg.durationDays,
      batchEndDate,
      periodStart: dto.periodStart,
    });
    const prize = dto.prizeId ? await prisma.leaderboardPrize.findFirst({ where: { id: dto.prizeId, tenantId, batchEnrollmentId: enrollment.id, usedAt: null } }) : null;
    if (dto.prizeId && !prize) throw new BadRequestException('This leaderboard discount was already used. Refresh and try again.');
    const amount = Math.round((dto.amount ?? Number(pkg.effectivePrice) * (1 - (prize?.percent ?? 0) / 100)) * 100) / 100;
    if (!(amount > 0)) throw new BadRequestException('Enter the amount received.');

    const created = await prisma.$transaction(async (tx) => {
      const payment = await tx.paymentTransaction.create({
        data: {
          tenantId,
          branchId: enrollment.branchId,
          studentId: enrollment.studentId,
          batchEnrollmentId: enrollment.id,
          periodStart: new Date(`${periodStart}T00:00:00Z`),
          periodEnd: new Date(`${periodEnd}T00:00:00Z`),
          receiptNumber: `RCPT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
          amount,
          currency: pkg.currency || currency,
          paymentMode: dto.paymentMode as PaymentMode,
          utrReference: dto.utrReference?.trim() || null,
          idempotencyKey: dto.idempotencyKey,
          status: PaymentStatus.COMPLETED,
          recordedByUserId: actorUserId,
          notes: dto.notes?.trim() || `Class fee · ${enrollment.batch.name} · ${pkg.name} (${periodStart} to ${periodEnd})${prize ? ` · ${prize.percent}% leaderboard discount` : ''}`,
          reconciliationStatus: ReconciliationStatus.MANUALLY_RECONCILED,
        },
      });
      if (prize) {
        const { count } = await tx.leaderboardPrize.updateMany({ where: { id: prize.id, usedAt: null }, data: { usedAt: payment.paidAt, paymentId: payment.id } });
        if (!count) throw new BadRequestException('This leaderboard discount was already used. Refresh and try again.');
      }
      await tx.batchEnrollment.update({
        where: { id: enrollment.id },
        data: {
          pricingPackageId: pkg.id,
          startDate: enrollment.startDate ?? new Date(`${periodStart}T00:00:00Z`),
          // An enrollment with an end date before the paid period is stretched to cover it;
          // open-ended (regular) enrollments stay open.
          endDate: enrollment.endDate && storedDay(enrollment.endDate)! < periodEnd ? new Date(`${periodEnd}T00:00:00Z`) : enrollment.endDate,
        },
      });
      return payment;
    });

    await this.audit.log({
      tenantId,
      branchId: enrollment.branchId,
      userId: actorUserId,
      action: 'BATCH_FEE_RECORDED',
      resourceType: 'PaymentTransaction',
      resourceId: created.id,
      details: { enrollmentId, batchId: enrollment.batchId, studentId: enrollment.studentId, amount, periodStart, periodEnd, paymentMode: dto.paymentMode, ...(prize ? { leaderboardDiscount: prize.percent } : {}) },
    });

    const fresh = await prisma.batchEnrollment.findFirstOrThrow({ where: { id: enrollmentId, tenantId }, include: FEE_INCLUDE });
    return {
      payment: {
        id: created.id,
        receiptNumber: created.receiptNumber,
        amount: Number(created.amount),
        currency: created.currency,
        paymentMode: created.paymentMode,
        utrReference: created.utrReference,
        paidAt: created.paidAt.toISOString(),
        periodStart,
        periodEnd,
        notes: created.notes,
      },
      fee: this.toRow(fresh, today, DEFAULT_DUE_SOON_DAYS, currency),
    };
  }

  /**
   * Student portal "Classes & fees": all active classes of the student's studio (regular
   * monthly and fixed-duration) with their fee plans, and the student's own fee status.
   */
  async studentClasses(tenantId: string, studentId: string): Promise<StudentClassesView> {
    const org = await prisma.organization.findUnique({ where: { id: tenantId }, select: { name: true, slug: true, timezone: true, currency: true } });
    const timezone = org?.timezone || 'Asia/Kolkata';
    const currency = org?.currency || 'INR';
    const today = localDay(new Date(), timezone);
    const [batches, enrollments, payments] = await Promise.all([
      prisma.classBatch.findMany({
        // YTTC batches belong to a course, so only someone already in one sees it here.
        where: { tenantId, status: { in: ['ACTIVE', 'PUBLISHED'] }, deletedAt: null, OR: [{ category: { not: 'YTTC' } }, { enrollments: { some: { studentId, status: { in: ['ACTIVE', 'PAUSED'] } } } }] },
        include: {
          branch: { select: { name: true, city: true, streetAddress: true } },
          instructor: { select: { fullName: true, instructorProfiles: { where: { tenantId, isActive: true }, select: { displayName: true, bio: true }, take: 1 } } },
          weeklySlots: { where: { isActive: true }, orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }], select: { id: true, dayOfWeek: true, startTime: true, endTime: true, title: true } },
          pricingPackages: {
            where: { isActive: true },
            orderBy: [{ sortOrder: 'asc' }, { effectivePrice: 'asc' }],
            select: { id: true, name: true, intervalType: true, durationDays: true, price: true, effectivePrice: true, currency: true, discountType: true, discountValue: true },
          },
        },
        orderBy: [{ startDate: 'asc' }, { name: 'asc' }],
        take: 100,
      }),
      prisma.batchEnrollment.findMany({ where: { tenantId, studentId, status: { in: ['ACTIVE', 'PAUSED'] } }, include: FEE_INCLUDE }),
      prisma.paymentTransaction.findMany({
        where: { tenantId, studentId, batchEnrollmentId: { not: null } },
        include: { batchEnrollment: { select: { batch: { select: { name: true } } } } },
        orderBy: { paidAt: 'desc' },
        take: 50,
      }),
    ]);
    // Hide classes that already ended, unless the student is enrolled in them.
    const enrolledBatchIds = new Set(enrollments.map((e) => e.batchId));
    return {
      studioName: org?.name ?? '',
      studioSlug: org?.slug ?? '',
      currency,
      today,
      batches: batches
        .filter((b) => enrolledBatchIds.has(b.id) || !b.endDate || storedDay(b.endDate)! >= today)
        .map((b) => {
          const profile = b.instructor?.instructorProfiles?.[0];
          return {
            id: b.id,
            name: b.name,
            description: b.description,
            category: b.category,
            customCategoryLabel: b.customCategoryLabel,
            deliveryMode: b.deliveryMode as 'OFFLINE' | 'ONLINE' | 'HYBRID',
            branchName: b.branch.name,
            branchCity: b.branch.city,
            branchAddress: b.branch.streetAddress,
            instructorName: profile?.displayName ?? b.instructor?.fullName ?? null,
            instructorBio: profile?.bio ?? null,
            startDate: b.startDate.toISOString(),
            endDate: b.endDate ? b.endDate.toISOString() : null,
            capacity: b.capacity,
            sessionDurationMins: b.sessionDurationMins,
            dropInPrice: b.dropInPrice !== null ? Number(b.dropInPrice) : null,
            currency,
            weeklySlots: b.weeklySlots,
            pricingPackages: b.pricingPackages.map((p) => ({
              id: p.id,
              name: p.name,
              intervalType: p.intervalType,
              durationDays: p.durationDays,
              price: Number(p.price),
              effectivePrice: Number(p.effectivePrice),
              currency: p.currency || currency,
              discountType: p.discountType,
              discountValue: Number(p.discountValue),
            })),
            enrolled: enrolledBatchIds.has(b.id),
          };
        }),
      myFees: enrollments.map((e) => this.toRow(e, today, DEFAULT_DUE_SOON_DAYS, currency)),
      myPayments: payments.map((p) => ({
        id: p.id,
        receiptNumber: p.receiptNumber,
        amount: Number(p.amount),
        currency: p.currency,
        paymentMode: p.paymentMode,
        utrReference: p.utrReference,
        paidAt: p.paidAt.toISOString(),
        periodStart: storedDay(p.periodStart),
        periodEnd: storedDay(p.periodEnd),
        notes: null,
        batchName: p.batchEnrollment?.batch?.name ?? '',
      })),
    };
  }

}
