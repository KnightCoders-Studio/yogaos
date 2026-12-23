import { ForbiddenException, Injectable } from '@nestjs/common';
import { InvoiceStatus, PaymentStatus, PayrollStatus, prisma, ReconciliationStatus, RefundStatus } from '@yogaos/database';
import { REPORT_KEYS, studioInstant, studioLocalDate, studioLocalTime, type OperationalNotificationItem, type ReportCard, type ReportKey, type ReportsOverviewResponse, type ReportsQuery } from '@yogaos/contracts';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
import { applyBranchFilter, extractUserBranchScope, type BranchScopeContext } from '../../common/utils/branch-scope.util.js';
import { BatchFeesService } from '../classes/batch-fees.service.js';
import { PAYMENT_SOURCE, paymentSource } from '../dashboard/dashboard-analytics.service.js';
import { buildCsv, computeNetCollected, roundMoney, sumMoney } from '../finance/finance.utils.js';
import { stockFigures } from '../institute/shop-stock.js';
import { loadTeacherClasses } from '../teacher-attendance/teacher-classes.js';

type Cell = string | number | null | undefined;
type Table = { stats: ReportCard['stats']; columns: string[]; rows: Cell[][] };
type Span = { gte?: Date; lt?: Date };
type Context = {
  tenantId: string; query: ReportsQuery; scope: BranchScopeContext; zone: string; at: Span;
  /** Filters on a record's branch and on a student's home branch; empty for the whole studio. */
  branch: Record<string, any>; home: Record<string, any>; wholeStudio: boolean; seesMoney: boolean; seesSalary: boolean;
};

const count = (label: string, value: number) => ({ label, value, kind: 'count' as const });
const money = (label: string, value: number) => ({ label, value: roundMoney(value), kind: 'money' as const });
const percent = (present: number, absent: number) => ({ label: 'Attendance', value: present + absent ? Math.round((present / (present + absent)) * 100) : 0, kind: 'percent' as const });
const words = (s: string | null | undefined) => (s ? s.charAt(0) + s.slice(1).toLowerCase().replaceAll('_', ' ') : '');
const hours = (minutes: number) => Math.round((minutes / 60) * 10) / 10;
const SOURCE = { CLASSES: 'Class fee', YTTC: 'YTTC course', SHOP: 'Shop', OTHER: 'Other fee' };
const COLLECTED: PaymentStatus[] = [PaymentStatus.COMPLETED, PaymentStatus.PARTIALLY_REFUNDED, PaymentStatus.REFUNDED];
/** Orders and stock, salary and expenses carry no branch, so they exist only for the whole studio. */
const WHOLE_STUDIO: ReportKey[] = ['expenses', 'salary', 'shop-orders', 'stock'];
const MONEY: ReportKey[] = ['payments', 'fees-due', 'expenses', 'shop-orders'];
const TODAY: ReportKey[] = ['students', 'yttc', 'fees-due', 'stock'];
const TITLES: Record<ReportKey, string> = {
  students: 'Students', attendance: 'Student attendance', classes: 'Classes', yttc: 'YTTC trainees', enquiries: 'Enquiries', payments: 'Payments received', 'fees-due': 'Fees due',
  expenses: 'Expenses', salary: 'Teacher salary', teachers: 'Teacher attendance', 'shop-orders': 'Shop orders', stock: 'Stock',
};
/** Excel reads names in other scripts correctly only with this mark at the start. */
const BOM = '\uFEFF';
/** Written as "70576 02663", so that a spreadsheet neither rounds the number nor reads its "+" as a formula. */
const phone = (cell: Cell) => String(cell ?? '').replace(/^\+91(\d{5})(\d{5})$/, '$1 $2').replace(/^\+(\d{1,3})(\d+)$/, '$1 $2');
const toCsv = ({ columns, rows }: Table) => { const at = columns.indexOf('Phone'); return buildCsv(columns, at < 0 ? rows : rows.map((r) => r.map((cell, i) => (i === at ? phone(cell) : cell)))); };

@Injectable()
export class ReportsService {
  constructor(private readonly batchFees: BatchFeesService) {}

  async overview(user: AuthenticatedUser, query: ReportsQuery = {}): Promise<ReportsOverviewResponse> {
    const c = await this.context(user, query), keys = REPORT_KEYS.filter((key) => this.allowed(c, key));
    const [org, notifications, ...tables] = await Promise.all([
      prisma.organization.findUniqueOrThrow({ where: { id: c.tenantId }, select: { currency: true } }),
      this.notifications(c),
      ...keys.map((key) => this.build[key](c)),
    ]);
    return { currency: org.currency, notifications, cards: tables.map((t, i) => ({ key: keys[i]!, period: !TODAY.includes(keys[i]!), stats: t.stats, rows: t.rows.length })) };
  }

  async export(user: AuthenticatedUser, key: ReportKey, query: ReportsQuery = {}): Promise<string> {
    const c = await this.context(user, query);
    if (!this.allowed(c, key)) throw new ForbiddenException(WHOLE_STUDIO.includes(key) && !c.wholeStudio ? 'This report is for the whole studio only' : 'You cannot see this report');
    return BOM + toCsv(await this.build[key](c));
  }

  /** Every report in one file, one below the other, each with its name on top. */
  async exportAll(user: AuthenticatedUser, query: ReportsQuery = {}): Promise<string> {
    const c = await this.context(user, query), keys = REPORT_KEYS.filter((key) => this.allowed(c, key));
    const tables = await Promise.all(keys.map((key) => this.build[key](c)));
    const span = query.dateFrom || query.dateTo ? `${query.dateFrom ?? 'start'} to ${query.dateTo ?? 'today'}` : 'All time';
    return BOM + tables.map((t, i) => [
      buildCsv([TITLES[keys[i]!].toUpperCase(), TODAY.includes(keys[i]!) ? 'As of today' : span], []),
      t.rows.length ? toCsv(t) : 'No records',
    ].join('\r\n')).join('\r\n\r\n');
  }

  private async context(user: AuthenticatedUser, query: ReportsQuery): Promise<Context> {
    const tenantId = user.activeTenantId!, scope = extractUserBranchScope(user);
    const { timezone: zone } = await prisma.organization.findUniqueOrThrow({ where: { id: tenantId }, select: { timezone: true } });
    const nextDay = query.dateTo && new Date(Date.parse(`${query.dateTo}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    const may = (permission: 'billing:view_financials' | 'payroll:view') => user.activeRole === 'OWNER' || !!user.effectivePermissions?.includes(permission);
    return {
      tenantId, query, scope, zone,
      at: { ...(query.dateFrom ? { gte: studioInstant(query.dateFrom, '00:00', zone) } : {}), ...(nextDay ? { lt: studioInstant(nextDay, '00:00', zone) } : {}) },
      branch: applyBranchFilter('branchId', query.branchId, scope), home: applyBranchFilter('homeBranchId', query.branchId, scope),
      wholeStudio: scope.allBranches && !query.branchId,
      seesMoney: user.activeRole === 'ACCOUNTANT' || may('billing:view_financials'), seesSalary: may('payroll:view'),
    };
  }

  private allowed(c: Context, key: ReportKey) {
    return (c.wholeStudio || !WHOLE_STUDIO.includes(key)) && (c.seesMoney || !MONEY.includes(key)) && (c.seesSalary || key !== 'salary');
  }

  private readonly build: Record<ReportKey, (c: Context) => Promise<Table>> = {
    students: async ({ tenantId, home, zone, at }) => {
      const list = await prisma.student.findMany({
        where: { tenantId, deletedAt: null, status: { not: 'LEAD' }, ...home }, orderBy: { fullName: 'asc' },
        select: {
          fullName: true, mobilePhone: true, email: true, status: true, createdAt: true, homeBranch: { select: { name: true } },
          batchEnrollments: { where: { status: 'ACTIVE' }, select: { batch: { select: { name: true } } } },
          InstituteEnrollment_studentId_back: { where: { status: { in: ['ACTIVE', 'COMPLETED'] }, rel_courseId: { kind: 'YTTC' } }, select: { rel_courseId: { select: { name: true } } } },
        },
      });
      const joined = list.filter((s) => (!at.gte || s.createdAt >= at.gte) && (!at.lt || s.createdAt < at.lt)).length;
      const yttc = list.filter((s) => s.InstituteEnrollment_studentId_back.length).length;
      return {
        stats: [count('Active', list.filter((s) => s.status === 'ACTIVE').length), count('New in these dates', joined), count('In YTTC', yttc)],
        columns: ['Name', 'Phone', 'Email', 'Type', 'Batch or course', 'Branch', 'Status', 'Joined on'],
        rows: list.map((s) => {
          const courses = s.InstituteEnrollment_studentId_back.map((e) => e.rel_courseId.name);
          return [s.fullName, s.mobilePhone, s.email, courses.length ? 'YTTC' : 'Regular', [...s.batchEnrollments.map((e) => e.batch.name), ...courses].join(', '), s.homeBranch.name, words(s.status), studioLocalDate(s.createdAt, zone)];
        }),
      };
    },

    attendance: async ({ tenantId, branch, home, zone, at, query }) => {
      const [sessions, lessons] = await Promise.all([
        prisma.sessionAttendance.findMany({
          where: { tenantId, session: { startTimestamp: at, status: { not: 'CANCELLED' }, ...branch } },
          select: { status: true, source: true, student: { select: { fullName: true, mobilePhone: true } }, session: { select: { startTimestamp: true, title: true, batch: { select: { name: true } }, branch: { select: { name: true } } } } },
        }),
        prisma.courseLessonProgress.findMany({
          where: {
            tenantId, attendance: { not: null }, attendedOn: { not: null, ...(query.dateFrom ? { gte: query.dateFrom } : {}), ...(query.dateTo ? { lte: query.dateTo } : {}) },
            ...(Object.keys(branch).length ? { enrollment: { OR: [{ rel_batchId: branch }, { batchId: null, rel_studentId: home }] } } : {}),
          },
          select: { attendance: true, attendedOn: true, lesson: { select: { title: true, startTime: true, course: { select: { name: true } } } }, enrollment: { select: { rel_batchId: { select: { branch: { select: { name: true } } } }, rel_studentId: { select: { fullName: true, mobilePhone: true, homeBranch: { select: { name: true } } } } } } },
        }),
      ]);
      const rows = [
        ...sessions.map(({ status, source, student, session: s }) => [studioLocalDate(s.startTimestamp, zone), studioLocalTime(s.startTimestamp, zone), student.fullName, student.mobilePhone, s.title || s.batch?.name || 'Class', 'Regular', s.branch.name, words(status), source === 'FACE' ? 'Camera' : 'Staff']),
        ...lessons.map(({ attendance, attendedOn, lesson, enrollment: { rel_studentId: s, rel_batchId: b } }) => [attendedOn!, lesson.startTime ?? '', s.fullName, s.mobilePhone, `${lesson.course.name}: ${lesson.title}`, 'YTTC', b?.branch.name ?? s.homeBranch.name, words(attendance), '']),
      ].sort((a, b) => `${b[0]} ${b[1]}`.localeCompare(`${a[0]} ${a[1]}`));
      const present = rows.filter((r) => r[7] === 'Present' || r[7] === 'Late').length, absent = rows.filter((r) => r[7] === 'Absent').length;
      return { stats: [percent(present, absent), count('Present', present), count('Absent', absent)], columns: ['Date', 'Time', 'Student', 'Phone', 'Class', 'Type', 'Branch', 'Attendance', 'Marked by'], rows };
    },

    classes: async ({ tenantId, branch, zone, at }) => {
      const list = await prisma.classSessionInstance.findMany({
        where: { tenantId, startTimestamp: at, ...branch }, orderBy: { startTimestamp: 'desc' },
        select: { title: true, status: true, deliveryMode: true, startTimestamp: true, endTimestamp: true, batch: { select: { name: true } }, branch: { select: { name: true } }, instructor: { select: { fullName: true } }, sessionAttendances: { select: { status: true } } },
      });
      const of = (...status: string[]) => list.filter((s) => status.includes(s.status)).length;
      return {
        stats: [count('Done', of('COMPLETED')), count('Scheduled', of('SCHEDULED', 'IN_PROGRESS')), count('Cancelled', of('CANCELLED'))],
        columns: ['Date', 'Start', 'End', 'Class', 'Teacher', 'Branch', 'Mode', 'Status', 'Present', 'Absent'],
        rows: list.map((s) => [studioLocalDate(s.startTimestamp, zone), studioLocalTime(s.startTimestamp, zone), studioLocalTime(s.endTimestamp, zone), s.title || s.batch?.name || 'Class', s.instructor.fullName, s.branch.name, words(s.deliveryMode), words(s.status),
          s.sessionAttendances.filter((a) => a.status === 'PRESENT' || a.status === 'LATE').length, s.sessionAttendances.filter((a) => a.status === 'ABSENT').length]),
      };
    },

    yttc: async ({ tenantId, branch, home, zone }) => {
      const list = await prisma.instituteEnrollment.findMany({
        where: { tenantId, status: { in: ['ACTIVE', 'COMPLETED'] }, rel_courseId: { kind: 'YTTC' }, rel_studentId: { deletedAt: null }, ...(Object.keys(branch).length ? { OR: [{ rel_batchId: branch }, { batchId: null, rel_studentId: home }] } : {}) },
        orderBy: { createdAt: 'desc' },
        select: { status: true, createdAt: true, trainingMinutes: true, attendancePercent: true, rel_courseId: { select: { name: true, hours: true } }, rel_studentId: { select: { fullName: true, mobilePhone: true, email: true } }, InstituteCertificate_enrollmentId_back: { select: { number: true } } },
      });
      return {
        stats: [count('In training', list.filter((e) => e.status === 'ACTIVE').length), { label: 'Hours completed', value: hours(list.reduce((n, e) => n + e.trainingMinutes, 0)), kind: 'hours' }, count('Certificates', list.filter((e) => e.InstituteCertificate_enrollmentId_back).length)],
        columns: ['Trainee', 'Phone', 'Email', 'Course', 'Hours completed', 'Hours needed', 'Attendance %', 'Status', 'Certificate', 'Joined on'],
        rows: list.map((e) => [e.rel_studentId.fullName, e.rel_studentId.mobilePhone, e.rel_studentId.email, e.rel_courseId.name, hours(e.trainingMinutes), e.rel_courseId.hours, e.attendancePercent, words(e.status), e.InstituteCertificate_enrollmentId_back?.number, studioLocalDate(e.createdAt, zone)]),
      };
    },

    enquiries: async ({ tenantId, branch, zone, at }) => {
      const list = await prisma.lead.findMany({ where: { tenantId, createdAt: at, ...branch }, orderBy: { createdAt: 'desc' }, select: { fullName: true, phone: true, email: true, source: true, interestedProgram: true, status: true, createdAt: true, branch: { select: { name: true } } } });
      const of = (status: string) => list.filter((l) => l.status === status).length;
      return {
        stats: [count('Received', list.length), count('Joined', of('CONVERTED')), count('Lost', of('LOST'))],
        columns: ['Date', 'Name', 'Phone', 'Email', 'Interested in', 'Came from', 'Branch', 'Status'],
        rows: list.map((l) => [studioLocalDate(l.createdAt, zone), l.fullName, l.phone, l.email, l.interestedProgram, words(l.source), l.branch?.name, l.status === 'CONVERTED' ? 'Joined' : words(l.status)]),
      };
    },

    payments: async ({ tenantId, branch, zone, at }) => {
      const [payments, refunds, registrations] = await Promise.all([
        prisma.paymentTransaction.findMany({ where: { tenantId, status: { in: COLLECTED }, paidAt: at, ...branch }, select: { id: true, amount: true, paidAt: true, paymentMode: true, receiptNumber: true, utrReference: true, student: { select: { fullName: true, mobilePhone: true } }, branch: { select: { name: true } }, ...PAYMENT_SOURCE } }),
        prisma.refundRecord.findMany({ where: { tenantId, status: RefundStatus.COMPLETED, createdAt: at, ...(Object.keys(branch).length ? { payment: branch } : {}) }, select: { amount: true, createdAt: true, refundMode: true, refundNumber: true, utrReference: true, student: { select: { fullName: true, mobilePhone: true } }, payment: { select: { id: true, branch: { select: { name: true } }, ...PAYMENT_SOURCE } } } }),
        prisma.publicBatchRegistration.findMany({ where: { tenantId, paymentTransactionId: { not: null } }, select: { paymentTransactionId: true } }),
      ]);
      const registered = new Set(registrations.map((r) => r.paymentTransactionId));
      const received = sumMoney(payments.map((p) => Number(p.amount))), returned = sumMoney(refunds.map((r) => Number(r.amount)));
      const rows = [
        ...payments.map((p) => ({ on: p.paidAt, cells: ['Payment', p.receiptNumber, p.student.fullName, p.student.mobilePhone, SOURCE[paymentSource(p, registered)], Number(p.amount), words(p.paymentMode), p.utrReference, p.branch?.name] })),
        ...refunds.map((r) => ({ on: r.createdAt, cells: ['Refund', r.refundNumber, r.student.fullName, r.student.mobilePhone, SOURCE[paymentSource(r.payment, registered)], -Number(r.amount), words(r.refundMode), r.utrReference, r.payment.branch?.name] })),
      ].sort((a, b) => b.on.getTime() - a.on.getTime());
      return {
        stats: [money('Received', received), money('Refunded', returned), money('After refunds', computeNetCollected(received, returned))],
        columns: ['Date', 'Entry', 'Receipt no.', 'Student', 'Phone', 'For', 'Amount', 'Paid by', 'Reference', 'Branch'],
        rows: rows.map((r) => [studioLocalDate(r.on, zone), ...r.cells]),
      };
    },

    'fees-due': async ({ tenantId, branch, scope, query, zone }) => {
      const [invoices, fees] = await Promise.all([
        prisma.taxInvoice.findMany({ where: { tenantId, status: { in: [InvoiceStatus.ISSUED, InvoiceStatus.PARTIALLY_PAID] }, ...branch }, orderBy: { createdAt: 'desc' }, select: { invoiceNumber: true, totalAmount: true, amountPaid: true, dueDate: true, student: { select: { fullName: true, mobilePhone: true } }, branch: { select: { name: true } } } }),
        this.batchFees.feesDue(tenantId, query.branchId ? { allBranches: false, allowedBranchIds: [query.branchId] } : scope),
      ]);
      const rows: Cell[][] = [
        ...fees.rows.filter((f) => f.feeStatus === 'OVERDUE' && f.packagePrice).map((f) => [f.studentName, f.studentPhone, f.batchName, f.packagePrice, 0, f.packagePrice, f.paidUntil, f.branchName]),
        ...invoices.map((i) => ({ i, left: roundMoney(Number(i.totalAmount) - Number(i.amountPaid)) })).filter(({ left }) => left > 0)
          .map(({ i, left }) => [i.student.fullName, i.student.mobilePhone, `Invoice ${i.invoiceNumber}`, Number(i.totalAmount), Number(i.amountPaid), left, i.dueDate ? studioLocalDate(i.dueDate, zone) : '', i.branch?.name]),
      ];
      return {
        stats: [money('To collect', sumMoney(rows.map((r) => Number(r[5])))), count('Fees pending', rows.length), count('Due in 7 days', fees.rows.filter((f) => f.feeStatus === 'DUE_SOON').length)],
        columns: ['Student', 'Phone', 'For', 'Fee', 'Paid', 'Still to pay', 'Due date or paid until', 'Branch'], rows,
      };
    },

    expenses: async ({ tenantId, query }) => {
      const list = await prisma.instituteExpense.findMany({ where: { tenantId, expenseDate: { ...(query.dateFrom ? { gte: query.dateFrom } : {}), ...(query.dateTo ? { lte: query.dateTo } : {}) } }, orderBy: { expenseDate: 'desc' } });
      return { stats: [money('Spent', sumMoney(list.map((e) => e.amountMinor / 100))), count('Entries', list.length)], columns: ['Date', 'Expense', 'Category', 'Amount', 'Reference'], rows: list.map((e) => [e.expenseDate, e.title, words(e.category), e.amountMinor / 100, e.reference]) };
    },

    salary: async ({ tenantId, zone, at }) => {
      const list = await prisma.teacherPayout.findMany({ where: { tenantId, OR: [{ status: PayrollStatus.PAID, paidAt: at }, { status: { in: [PayrollStatus.DRAFT, PayrollStatus.APPROVED] } }] }, orderBy: { periodStart: 'desc' }, include: { instructor: { select: { fullName: true } } } });
      const sum = (paid: boolean) => sumMoney(list.filter((p) => (p.status === PayrollStatus.PAID) === paid).map((p) => Number(p.netAmount)));
      return {
        stats: [money('Paid', sum(true)), money('Still to pay', sum(false)), count('Payslips', list.length)],
        columns: ['Teacher', 'From', 'To', 'Classes', 'Hours', 'Salary', 'Bonus', 'Deduction', 'Total', 'Status', 'Paid on'],
        rows: list.map((p) => [p.instructor.fullName, studioLocalDate(p.periodStart, zone), studioLocalDate(p.periodEnd, zone), p.sessionsCount, Number(p.totalHours), Number(p.baseAmount), Number(p.bonusAmount), Number(p.deductionAmount), Number(p.netAmount), p.status === PayrollStatus.PAID ? 'Paid' : 'Not paid', p.paidAt ? studioLocalDate(p.paidAt, zone) : '']),
      };
    },

    teachers: async ({ tenantId, branch, zone, at }) => {
      const end = at.lt ? new Date(at.lt.getTime() - 1) : new Date();
      const classes = (await loadTeacherClasses(tenantId, at.gte ?? new Date(0), end, branch)).filter((c) => c.ended || c.status).reverse();
      const names = new Map((await prisma.user.findMany({ where: { id: { in: [...new Set(classes.map((c) => c.teacherId))] } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
      const present = classes.filter((c) => c.status === 'PRESENT' || c.status === 'LATE').length, absent = classes.filter((c) => c.status === 'ABSENT').length;
      return {
        stats: [count('Present', present), count('Absent', absent), count('Not marked', classes.filter((c) => !c.status && !c.online).length)],
        columns: ['Date', 'Time', 'Teacher', 'Class', 'Type', 'Minutes', 'Branch', 'Attendance', 'Marked by'],
        rows: classes.map((c) => [studioLocalDate(c.startsAt, zone), studioLocalTime(c.startsAt, zone), names.get(c.teacherId), c.title, c.kind === 'YTTC' ? 'YTTC' : 'Regular', c.minutes, c.branchName, c.status ? words(c.status) : c.online ? 'Online class' : 'Not marked', c.status ? (c.byCamera ? 'Camera' : 'Staff') : '']),
      };
    },

    'shop-orders': async ({ tenantId, zone, at }) => {
      const list = await prisma.instituteStoreOrder.findMany({ where: { tenantId, createdAt: at }, orderBy: { createdAt: 'desc' }, include: { rel_productId: { select: { name: true, sku: true } }, rel_studentId: { select: { fullName: true, mobilePhone: true } } } });
      const status: Record<string, string> = { PENDING: 'Waiting for payment', CONFIRMED: 'Paid, not handed over', HANDED_OVER: 'Handed over' };
      return {
        stats: [money('Sold', sumMoney(list.filter((o) => o.status === 'CONFIRMED' || o.status === 'HANDED_OVER').map((o) => o.totalMinor / 100))), count('Orders', new Set(list.map((o) => o.checkoutId)).size), count('Items to hand over', list.filter((o) => o.status === 'CONFIRMED').length)],
        columns: ['Ordered on', 'Customer', 'Phone', 'Product', 'SKU', 'Quantity', 'Price', 'Total', 'Paid by', 'Status', 'Paid on', 'Handed over on'],
        rows: list.map((o) => [studioLocalDate(o.createdAt, zone), o.rel_studentId?.fullName ?? o.customerName, o.rel_studentId?.mobilePhone, o.rel_productId.name, o.rel_productId.sku, o.quantity, o.unitPriceMinor / 100, o.totalMinor / 100, words(o.paymentMode), status[o.status] ?? words(o.status), o.paidAt ? studioLocalDate(o.paidAt, zone) : '', o.handedOverAt ? studioLocalDate(o.handedOverAt, zone) : '']),
      };
    },

    stock: async ({ tenantId, seesMoney }) => {
      const [products, stock] = await Promise.all([prisma.instituteProduct.findMany({ where: { tenantId, status: 'ACTIVE' }, orderBy: { name: 'asc' }, include: { rel_category: { select: { name: true } } } }), stockFigures(prisma, tenantId)]);
      const left = (p: (typeof products)[number]) => stock.get(p.id)?.onHand ?? 0, low = products.filter((p) => left(p) <= p.reorderLevel);
      return {
        stats: [count('Products', products.length), count('Units in stock', products.reduce((n, p) => n + left(p), 0)), count('Low stock', low.length)],
        columns: ['SKU', 'Product', 'Category', 'In stock', 'Held for orders', 'Reorder at', 'Low stock', 'Selling price', ...(seesMoney ? ['Buying price'] : [])],
        rows: products.map((p) => [p.sku, p.name, p.rel_category.name, left(p), stock.get(p.id)?.reserved ?? 0, p.reorderLevel, low.includes(p) ? 'Yes' : 'No', p.priceMinor / 100, ...(seesMoney ? [p.costMinor === null ? '' : p.costMinor / 100] : [])]),
      };
    },
  };

  private async notifications({ tenantId, branch, seesMoney }: Context): Promise<OperationalNotificationItem[]> {
    const [org, website, registrations, mismatched] = await Promise.all([
      prisma.organization.findUniqueOrThrow({ where: { id: tenantId }, select: { legalEntityName: true, isGstRegistered: true, gstin: true } }),
      prisma.studioWebsite.findUnique({ where: { tenantId }, select: { publishedAt: true } }),
      prisma.publicBatchRegistration.groupBy({ by: ['registrationStatus'], where: { tenantId, registrationStatus: { in: ['PENDING_APPROVAL', 'PAYMENT_FAILED'] }, ...branch }, _count: { _all: true } }),
      seesMoney ? prisma.paymentTransaction.count({ where: { tenantId, reconciliationStatus: ReconciliationStatus.DISCREPANCY, ...branch } }) : 0,
    ]);
    const of = (status: string) => registrations.find((r) => r.registrationStatus === status)?._count._all ?? 0, s = (n: number) => (n === 1 ? '' : 's');
    const waiting = of('PENDING_APPROVAL'), failed = of('PAYMENT_FAILED'), out: OperationalNotificationItem[] = [];
    if (mismatched) out.push({ id: 'payment-mismatch', severity: 'CRITICAL', title: `${mismatched} payment${s(mismatched)} to check`, detail: 'The amount received does not match the fee.', href: '/finance' });
    if (waiting) out.push({ id: 'pending-approvals', severity: 'WARNING', title: `${waiting} join request${s(waiting)} waiting`, detail: 'Approve or reject them.', href: '/website/registrations' });
    if (failed) out.push({ id: 'failed-payments', severity: 'WARNING', title: `${failed} online payment${s(failed)} failed`, detail: 'Call the student or ask them to pay again.', href: '/website/registrations' });
    if (!website?.publishedAt) out.push({ id: 'website-unpublished', severity: 'INFO', title: 'Your website is not published', detail: 'Publish it from the website builder.', href: '/website' });
    if (!org.legalEntityName || (org.isGstRegistered && !org.gstin)) out.push({ id: 'tax-incomplete', severity: 'INFO', title: 'Business details are incomplete', detail: 'Add your legal name, and GSTIN if you have one, in settings.', href: '/settings' });
    return out;
  }
}
