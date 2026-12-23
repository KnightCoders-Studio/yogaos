import { BadRequestException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { prisma, type Prisma } from '@yogaos/database';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
import { assertStudentSessionOrigin } from '../../common/security/student-session-policy.js';
import { CryptoService } from '../../common/services/crypto.service.js';
import { serializableTransaction } from '../../common/utils/serializable-transaction.js';
import { InvoicesService } from '../billing/invoices.service.js';
import { NumberingService } from '../billing/numbering.service.js';
import { isYttcTrainee, markYttcTrainee } from './yttc-trainee.js';
import { courseBatchFor } from './course-batch.js';

const bad = (m: string): never => { throw new BadRequestException(m); };
type Choice = 'ONLINE' | 'OFFLINE';
/** Marker stored on the pending PaymentTransaction of a trainee's course purchase. */
type PurchaseMeta = { coursePurchase: true; courseId: string; choice: Choice; onlineTestPaid?: boolean };
const metaOf = (v: Prisma.JsonValue | null): PurchaseMeta | null => {
  const m = v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  return m?.coursePurchase === true && typeof m.courseId === 'string' ? (m as unknown as PurchaseMeta) : null;
};
const pendingWhere = (tenantId: string, extra: Prisma.PaymentTransactionWhereInput = {}): Prisma.PaymentTransactionWhereInput => ({
  tenantId, status: 'PENDING', invoiceId: { not: null }, gatewayResponse: { path: ['coursePurchase'], equals: true }, ...extra,
});

/**
 * YTTC trainees (studio students signed in with their PIN) see the studio's open YTTC courses on their dashboard,
 * buy one (pay online or at the studio), and the owner confirms the payment — which enrolls them.
 */
@Injectable()
export class CoursePurchaseService {
  constructor(private readonly crypto: CryptoService, private readonly invoices: InvoicesService, private readonly numbering: NumberingService) {}

  private async trainee(auth?: string) {
    if (!auth?.startsWith('Bearer ')) throw new UnauthorizedException('Student sign-in required');
    const s = await prisma.studentPortalSession.findUnique({ where: { tokenHash: this.crypto.hashToken(auth.slice(7)) }, include: { student: true, organization: true } });
    if (!s || s.revokedAt || s.expiresAt < new Date() || s.student.deletedAt || s.student.status !== 'ACTIVE' || s.organization.deletedAt || s.student.tenantId !== s.tenantId) throw new UnauthorizedException('Student session expired or inactive');
    await assertStudentSessionOrigin(s);
    if (s.academyJourney !== 'training' || !(await isYttcTrainee(prisma, s.tenantId, s.studentId))) throw new ForbiddenException('YTTC courses are for YTTC trainees');
    return s;
  }

  private async seatsLeft(db: Prisma.TransactionClient | typeof prisma, tenantId: string, course: { id: string; capacity: number }) {
    const taken = await db.instituteEnrollment.count({ where: { tenantId, courseId: course.id, status: { not: 'WITHDRAWN' } } });
    return Math.max(0, course.capacity - taken);
  }

  /** Open YTTC courses of the trainee's studio, with their own state for each. */
  async studentCourses(auth?: string) {
    const s = await this.trainee(auth);
    const [courses, enrollments, pending] = await Promise.all([
      prisma.instituteCourse.findMany({ where: { tenantId: s.tenantId, kind: 'YTTC', status: 'OPEN' }, select: { id: true, name: true, hours: true, durationDays: true, feeMinor: true, capacity: true, syllabus: true, imageUrl: true }, orderBy: { name: 'asc' } }),
      prisma.instituteEnrollment.findMany({ where: { tenantId: s.tenantId, studentId: s.studentId, status: { not: 'WITHDRAWN' } }, select: { courseId: true, status: true } }),
      prisma.paymentTransaction.findMany({ where: pendingWhere(s.tenantId, { studentId: s.studentId }), select: { id: true, amount: true, gatewayResponse: true, invoice: { select: { invoiceNumber: true } } } }),
    ]);
    const enrolledIds = new Set(enrollments.map((e) => e.courseId));
    // A course the trainee is already enrolled in stays visible even if admissions closed.
    const extra = enrollments.filter((e) => !courses.some((c) => c.id === e.courseId)).map((e) => e.courseId);
    const enrolledCourses = extra.length ? await prisma.instituteCourse.findMany({ where: { tenantId: s.tenantId, id: { in: extra }, kind: 'YTTC' }, select: { id: true, name: true, hours: true, durationDays: true, feeMinor: true, capacity: true, syllabus: true, imageUrl: true } }) : [];
    return Promise.all([...courses, ...enrolledCourses].map(async (c) => {
      const p = pending.find((x) => metaOf(x.gatewayResponse)?.courseId === c.id);
      const meta = p ? metaOf(p.gatewayResponse)! : null;
      return {
        id: c.id, name: c.name, hours: c.hours, durationDays: c.durationDays, feeMinor: c.feeMinor, syllabus: c.syllabus, imageUrl: c.imageUrl,
        seatsLeft: await this.seatsLeft(prisma, s.tenantId, c),
        state: enrolledIds.has(c.id) ? 'ENROLLED' : p ? 'PENDING' : 'AVAILABLE',
        purchase: p && meta ? { id: p.id, invoiceNumber: p.invoice?.invoiceNumber ?? null, amount: Number(p.amount), choice: meta.choice, onlineTestPaid: !!meta.onlineTestPaid } : null,
      };
    }));
  }

  /** The trainee buys a course: a fee invoice plus a pending payment the owner confirms. Free courses enroll at once. */
  async purchase(auth: string | undefined, courseId: string, body: unknown) {
    const s = await this.trainee(auth);
    const choice = (body as { paymentChoice?: string } | null)?.paymentChoice;
    if (choice !== 'ONLINE' && choice !== 'OFFLINE') bad('Choose to pay online or at the studio');
    const course = await prisma.instituteCourse.findFirst({ where: { id: courseId, tenantId: s.tenantId, kind: 'YTTC', status: 'OPEN' } });
    if (!course) throw new NotFoundException('This course is not open for admissions');
    if (await prisma.instituteEnrollment.count({ where: { tenantId: s.tenantId, courseId, studentId: s.studentId, status: { not: 'WITHDRAWN' } } })) bad('You are already enrolled in this course');
    if (await prisma.paymentTransaction.count({ where: pendingWhere(s.tenantId, { studentId: s.studentId, gatewayResponse: { path: ['courseId'], equals: courseId } }) })) bad('Your purchase of this course is already waiting for confirmation');
    if (!(await this.seatsLeft(prisma, s.tenantId, course))) bad('No seats left in this course');

    if (course.feeMinor <= 0) {
      const enrollment = await serializableTransaction(async (tx) => {
        if (!(await this.seatsLeft(tx, s.tenantId, course))) bad('No seats left in this course');
        const old = await tx.instituteEnrollment.findFirst({ where: { tenantId: s.tenantId, courseId, studentId: s.studentId } });
        const data = { status: 'ACTIVE', batchId: old?.batchId ?? (await courseBatchFor(tx, s.tenantId, courseId, s.studentId)), trainingMinutes: old?.trainingMinutes ?? 0, attendancePercent: old?.attendancePercent ?? 0 };
        return old ? tx.instituteEnrollment.update({ where: { id: old.id }, data }) : tx.instituteEnrollment.create({ data: { ...data, tenantId: s.tenantId, courseId, studentId: s.studentId } });
      });
      await prisma.auditLog.create({ data: { tenantId: s.tenantId, action: 'YTTC_COURSE_ENROLLED_FREE', resourceType: 'InstituteEnrollment', resourceId: enrollment.id } });
      return { state: 'ENROLLED', message: 'You are enrolled. This course is free.' };
    }

    // Reuse an open fee invoice the studio already issued for this course; a paid one needs the studio to enroll.
    const prior = await prisma.taxInvoice.findFirst({ where: { tenantId: s.tenantId, studentId: s.studentId, status: { notIn: ['VOID', 'CREDITED'] }, lineItems: { some: { metadata: { path: ['courseId'], equals: courseId } } } }, select: { id: true, invoiceNumber: true, branchId: true, status: true, balanceDue: true } });
    if (prior?.status === 'PAID') bad('Your fee for this course is already paid. Ask the studio to complete your enrollment.');
    const invoice = prior ?? await this.invoices.createInvoice(s.tenantId, {
      studentId: s.studentId, branchId: s.student.homeBranchId, discountAmount: 0,
      notes: `Training fee · ${course.name} · ${choice === 'ONLINE' ? 'Paying online' : 'Paying at the studio'}`,
      lineItems: [{ description: `Training: ${course.name}`, quantity: 1, unitPrice: course.feeMinor / 100, discountAmount: 0 }],
    }, undefined as unknown as string, undefined, undefined, undefined, course.id);
    const meta: PurchaseMeta = { coursePurchase: true, courseId, choice: choice as Choice };
    const payment = await prisma.paymentTransaction.create({ data: {
      tenantId: s.tenantId, branchId: invoice.branchId ?? s.student.homeBranchId, invoiceId: invoice.id, studentId: s.studentId,
      amount: prior ? Number(prior.balanceDue) : course.feeMinor / 100, currency: 'INR', paymentMode: choice === 'ONLINE' ? 'ONLINE' : 'CASH', status: 'PENDING',
      notes: `YTTC course purchase · ${course.name}`, gatewayResponse: meta as unknown as Prisma.InputJsonValue,
    } });
    await prisma.auditLog.create({ data: { tenantId: s.tenantId, action: 'YTTC_COURSE_PURCHASE_REQUESTED', resourceType: 'PaymentTransaction', resourceId: payment.id } });
    return {
      state: 'PENDING', invoiceNumber: invoice.invoiceNumber,
      message: choice === 'ONLINE' ? 'Pay online to finish. The studio then confirms your payment and enrolls you.' : 'Pay the fee at the studio. Once they confirm your payment, you are enrolled.',
    };
  }

  private async ownPending(auth: string | undefined, paymentId: string) {
    const s = await this.trainee(auth);
    const p = await prisma.paymentTransaction.findFirst({ where: pendingWhere(s.tenantId, { id: paymentId, studentId: s.studentId }) });
    if (!p) throw new NotFoundException('Purchase not found or already handled');
    return { s, p, meta: metaOf(p.gatewayResponse)! };
  }

  /** Test checkout (no real money): records that the trainee paid online; the owner still confirms. */
  async payOnlineTest(auth: string | undefined, paymentId: string) {
    const { s, p, meta } = await this.ownPending(auth, paymentId);
    if (meta.choice !== 'ONLINE') bad('This purchase is set to pay at the studio');
    await prisma.paymentTransaction.update({ where: { id: p.id }, data: { gatewayResponse: { ...meta, onlineTestPaid: true } as unknown as Prisma.InputJsonValue, utrReference: `TEST-${p.id.slice(0, 8).toUpperCase()}` } });
    await prisma.auditLog.create({ data: { tenantId: s.tenantId, action: 'YTTC_COURSE_ONLINE_TEST_PAID', resourceType: 'PaymentTransaction', resourceId: p.id } });
    return { message: 'Payment received (test). The studio will confirm it and enroll you.' };
  }

  async cancelByTrainee(auth: string | undefined, paymentId: string) {
    const { s, p } = await this.ownPending(auth, paymentId);
    const owner = await prisma.organizationMember.findFirst({ where: { tenantId: s.tenantId, role: 'OWNER', status: 'ACTIVE' }, select: { userId: true } });
    await this.closePending(s.tenantId, p.id, p.invoiceId!, 'Course purchase cancelled by trainee', owner?.userId ?? null);
    return { message: 'Purchase cancelled.' };
  }

  private async closePending(tenantId: string, paymentId: string, invoiceId: string, reason: string, userId: string | null) {
    await prisma.paymentTransaction.update({ where: { id: paymentId }, data: { status: 'FAILED', notes: reason } });
    const inv = await prisma.taxInvoice.findFirst({ where: { id: invoiceId, tenantId }, select: { status: true, amountPaid: true } });
    if (inv && inv.status === 'ISSUED' && Number(inv.amountPaid) === 0) await this.invoices.voidInvoice(tenantId, invoiceId, reason, userId as string);
  }

  // ── Studio side ────────────────────────────────────────────────────────────

  private staff(u: AuthenticatedUser) {
    if (!u.activeTenantId || !['OWNER', 'MANAGER'].includes(u.activeRole || '')) throw new ForbiddenException('Owner or manager required');
    if (!u.effectivePermissions?.includes('billing:record_payment')) throw new ForbiddenException('Billing permission required');
    return u.activeTenantId;
  }

  /** Mark a student as a YTTC trainee without enrolling them; they pick and buy a course on their dashboard. */
  async markTrainee(u: AuthenticatedUser, studentId: string) {
    if (!u.activeTenantId || !['OWNER', 'MANAGER'].includes(u.activeRole || '')) throw new ForbiddenException('Owner or manager required');
    const tenantId = u.activeTenantId;
    if (!(await prisma.student.findFirst({ where: { id: studentId, tenantId, deletedAt: null } }))) throw new NotFoundException('Student not found');
    await markYttcTrainee(prisma, tenantId, studentId, u.id);
    // End regular-student logins so the next sign-in opens the YTTC workspace.
    await prisma.studentPortalSession.updateMany({ where: { tenantId, studentId, revokedAt: null, academyJourney: 'student' }, data: { revokedAt: new Date() } });
    return { marked: true };
  }

  async list(u: AuthenticatedUser) {
    const tenantId = this.staff(u);
    const rows = await prisma.paymentTransaction.findMany({
      where: pendingWhere(tenantId), orderBy: { createdAt: 'desc' }, take: 200,
      select: { id: true, amount: true, createdAt: true, utrReference: true, gatewayResponse: true, student: { select: { id: true, fullName: true, mobilePhone: true, email: true } }, invoice: { select: { id: true, invoiceNumber: true } } },
    });
    const courseIds = [...new Set(rows.map((r) => metaOf(r.gatewayResponse)?.courseId).filter(Boolean) as string[])];
    const courses = await prisma.instituteCourse.findMany({ where: { tenantId, id: { in: courseIds } }, select: { id: true, name: true } });
    return rows.map((r) => {
      const meta = metaOf(r.gatewayResponse)!;
      return { id: r.id, amount: Number(r.amount), createdAt: r.createdAt, student: r.student, invoice: r.invoice, course: courses.find((c) => c.id === meta.courseId) ?? { id: meta.courseId, name: 'Course' }, choice: meta.choice, onlineTestPaid: !!meta.onlineTestPaid, utrReference: r.utrReference };
    });
  }

  /** Owner confirms the payment: the invoice is paid and the trainee is enrolled. */
  async confirm(u: AuthenticatedUser, paymentId: string, body: unknown) {
    const tenantId = this.staff(u);
    const b = (body ?? {}) as { paymentMode?: string; utrReference?: string };
    const mode = b.paymentMode;
    if (!mode || !['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'ONLINE'].includes(mode)) bad('Choose how the fee was paid');
    const utr = typeof b.utrReference === 'string' && b.utrReference.trim() ? b.utrReference.trim().slice(0, 64) : null;
    const now = new Date();
    const result = await serializableTransaction(async (tx) => {
      const p = await tx.paymentTransaction.findFirst({ where: pendingWhere(tenantId, { id: paymentId }) });
      if (!p) bad('This purchase was already handled. Refresh the list.');
      const meta = metaOf(p!.gatewayResponse)!;
      const invoice = await tx.taxInvoice.findFirst({ where: { id: p!.invoiceId!, tenantId } });
      if (!invoice || !['ISSUED', 'PARTIALLY_PAID'].includes(invoice.status)) bad('The course invoice is no longer open. Check it in Billing.');
      const course = await tx.instituteCourse.findFirst({ where: { id: meta.courseId, tenantId } });
      if (!course) bad('Course not found');
      const existing = await tx.instituteEnrollment.findFirst({ where: { tenantId, courseId: course!.id, studentId: p!.studentId } });
      if (existing && existing.status !== 'WITHDRAWN') bad('This trainee is already enrolled in the course');
      if (!existing && (await this.seatsLeft(tx, tenantId, course!)) <= 0) bad('The course is full');
      const amount = Number(invoice!.balanceDue);
      const receiptNumber = await this.numbering.getNextReceiptNumber(tx, tenantId, now);
      await tx.paymentTransaction.update({ where: { id: p!.id }, data: {
        status: 'COMPLETED', paymentMode: mode as 'CASH', amount, receiptNumber, paidAt: now, recordedByUserId: u.id,
        utrReference: utr ?? p!.utrReference, reconciliationStatus: 'MANUALLY_RECONCILED',
      } });
      await tx.taxInvoice.update({ where: { id: invoice!.id }, data: { amountPaid: Number(invoice!.amountPaid) + amount, balanceDue: 0, status: 'PAID' } });
      const data = { status: 'ACTIVE', invoiceId: invoice!.id, batchId: existing?.batchId ?? (await courseBatchFor(tx, tenantId, course!.id, p!.studentId)), trainingMinutes: existing?.trainingMinutes ?? 0, attendancePercent: existing?.attendancePercent ?? 0 };
      const enrollment = existing ? await tx.instituteEnrollment.update({ where: { id: existing.id }, data }) : await tx.instituteEnrollment.create({ data: { ...data, tenantId, courseId: course!.id, studentId: p!.studentId } });
      await markYttcTrainee(tx, tenantId, p!.studentId, u.id);
      await tx.auditLog.create({ data: { tenantId, userId: u.id, action: 'YTTC_COURSE_PURCHASE_CONFIRMED', resourceType: 'InstituteEnrollment', resourceId: enrollment.id } });
      return { enrollmentId: enrollment.id, receiptNumber, courseName: course!.name };
    });
    return { ...result, message: `Payment confirmed. Enrolled in ${result.courseName}.` };
  }

  async reject(u: AuthenticatedUser, paymentId: string) {
    const tenantId = this.staff(u);
    const p = await prisma.paymentTransaction.findFirst({ where: pendingWhere(tenantId, { id: paymentId }) });
    if (!p) throw new NotFoundException('Purchase not found or already handled');
    await this.closePending(tenantId, p.id, p.invoiceId!, 'Course purchase rejected by studio', u.id);
    await prisma.auditLog.create({ data: { tenantId, userId: u.id, action: 'YTTC_COURSE_PURCHASE_REJECTED', resourceType: 'PaymentTransaction', resourceId: p.id } });
    return { message: 'Purchase rejected and its invoice voided.' };
  }
}
