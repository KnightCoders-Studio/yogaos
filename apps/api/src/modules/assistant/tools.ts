// Assistant Leo: read-only lookup tools over the studio's data (YogaOS V2: batches, batch enrollments and session
// attendance). Every tool is tenant-scoped, branch-scoped and checks the caller's role / permission with the same
// rules as the matching console screen. Descriptions are kept short: they are sent to the model on every call.
import { z } from 'zod';
import { prisma } from '@yogaos/database';
import { applyBranchFilter } from '../../common/utils/branch-scope.util.js';
import { FRONT_DESK, SCHEDULE_ROLES, addDays, dayBounds, fmtTime, todayInTz, type AssistantCtx } from './context.js';
import type { NeutralTool } from './providers/types.js';
import { yttcTraineeIds } from '../institute/yttc-trainee.js';
import { yttcProgress } from '../institute/yttc-progress.js';
import type { LeoServices } from './services.js';
import { ABSENCE_REASONS } from '@yogaos/contracts';
import { absenceFollowUps } from '../follow-ups/absent-students.js';
import { WEBSITE_TOOLS } from './website-tools.js';
import { STUDIO_TOOLS, financeExtras, waitingForStudio, yttcClassId, yttcClasses, yttcSheet } from './studio-tools.js';

type ToolResult = { ok: true; content: string } | { ok: false; content: string };
export type ToolDef<S extends z.ZodTypeAny> = {
  name: string;
  label: string;
  description: string;
  parameters: Record<string, unknown>;
  schema: S;
  allowed: (ctx: AssistantCtx) => boolean;
  /** shown to the model when not allowed */
  denied: string;
  run: (ctx: AssistantCtx, input: z.output<S>, s: LeoServices) => Promise<unknown>;
};

const money = (v: unknown) => Math.round(Number(v ?? 0) * 100) / 100;
const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : undefined);
const dateArg = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'use YYYY-MM-DD');
const canInvoices = (ctx: AssistantCtx) => ctx.can('billing:record_payment') || ctx.can('billing:view_financials');
const frontDesk = (ctx: AssistantCtx) => ctx.isRole(...FRONT_DESK);
const scheduleRoles = (ctx: AssistantCtx) => ctx.isRole(...SCHEDULE_ROLES);
const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s.trim());
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const LIVE_BATCH = ['ACTIVE', 'PUBLISHED'] as const;
/** A dated class (uuid) or a YTTC class (yttc:lesson:batch). */
export const CLASS_ID = /^(yttc:[0-9a-f-]{36}:([0-9a-f-]{36}|none)|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;

/** Wrapped in AND so it never clashes with a tool's own OR filter. */
export const branchWhere = (ctx: AssistantCtx, field = 'branchId', includeNull = false) => ({ AND: [applyBranchFilter(field, null, ctx.branchScope, includeNull)] });
/** Instructors and therapists only see their own classes and batches. */
export const instructorWhere = (ctx: AssistantCtx) => (ctx.branchScope.instructorId ? { instructorId: ctx.branchScope.instructorId } : {});

const sessionName = (s: { title?: string | null; batch?: { name: string } | null; classType?: { name: string } | null }) =>
  s.batch?.name ?? s.title ?? s.classType?.name ?? 'Yoga class';

export async function findStudentsByText(ctx: AssistantCtx, text: string, take = 5) {
  const t = text.trim();
  const digits = t.replace(/\D/g, '');
  return prisma.student.findMany({
    where: {
      tenantId: ctx.tenantId,
      deletedAt: null,
      ...branchWhere(ctx, 'homeBranchId'),
      ...(isUuid(t)
        ? { id: t }
        : {
            OR: [
              { fullName: { contains: t, mode: 'insensitive' } },
              ...(digits.length >= 4 ? [{ mobilePhone: { contains: digits.slice(-10) } }] : []),
              ...(t.includes('@') ? [{ email: { equals: t, mode: 'insensitive' as const } }] : []),
            ],
          }),
    },
    take,
    orderBy: { fullName: 'asc' },
    select: { id: true, fullName: true, mobilePhone: true, email: true, status: true, hasHealthAlert: true, homeBranch: { select: { name: true } } },
  });
}

/** Batches visible to the caller matching an id or (part of) a name. */
export async function findBatches(ctx: AssistantCtx, ref: string, take = 5) {
  const t = ref.trim();
  return prisma.classBatch.findMany({
    where: {
      tenantId: ctx.tenantId,
      deletedAt: null,
      status: { notIn: ['ARCHIVED'] },
      ...branchWhere(ctx),
      ...instructorWhere(ctx),
      ...(isUuid(t) ? { id: t } : { name: { contains: t, mode: 'insensitive' } }),
    },
    take,
    orderBy: { name: 'asc' },
    select: { id: true, name: true, status: true, category: true, branchId: true, capacity: true, branch: { select: { name: true } } },
  });
}

/** Active V2 enrollments covering a date (the students expected in a class that day). */
function activeOn(date: Date) {
  return {
    status: 'ACTIVE' as const,
    AND: [{ OR: [{ startDate: null }, { startDate: { lte: date } }] }, { OR: [{ endDate: null }, { endDate: { gte: date } }] }],
  };
}

export const TOOLS: ToolDef<any>[] = [
  {
    name: 'studio_summary',
    label: 'Checking the studio summary',
    description: "A day's snapshot (default today): classes, YTTC classes, students expected, attendance marked, new enquiries, follow-ups due, active students, what waits for the studio's confirmation, and with billing access fees collected and dues.",
    parameters: { type: 'object', properties: { date: { type: 'string', description: 'YYYY-MM-DD' } }, additionalProperties: false },
    schema: z.object({ date: dateArg.optional() }),
    allowed: (ctx) => ctx.isRole(...SCHEDULE_ROLES, 'ACCOUNTANT'),
    denied: "This role can't see the studio summary.",
    run: async (ctx, { date }, s) => {
      const d = date ?? todayInTz(ctx.org.timezone);
      const { start, end } = dayBounds(d, ctx.org.timezone);
      const out: Record<string, unknown> = { date: d };
      if (scheduleRoles(ctx)) {
        const sessions = await prisma.classSessionInstance.findMany({
          where: { tenantId: ctx.tenantId, startTimestamp: { gte: start, lt: end }, status: { not: 'CANCELLED' }, ...branchWhere(ctx), ...instructorWhere(ctx) },
          select: { id: true, batchId: true, sessionDate: true, sessionAttendances: { select: { status: true } } },
        });
        const batchIds = [...new Set(sessions.map((s) => s.batchId).filter(Boolean))] as string[];
        const expected = batchIds.length
          ? await prisma.batchEnrollment.groupBy({ by: ['batchId'], where: { tenantId: ctx.tenantId, batchId: { in: batchIds }, ...activeOn(start) }, _count: true })
          : [];
        const perBatch = new Map(expected.map((e) => [e.batchId, e._count]));
        const marks = sessions.flatMap((s) => s.sessionAttendances);
        out.classes = sessions.length;
        const training = await yttcClasses(ctx, s, d, d);
        if (training.length) out.yttcClasses = training.length;
        out.studentsExpected = sessions.reduce((a, s) => a + (s.batchId ? perBatch.get(s.batchId) ?? 0 : 0), 0);
        out.attendance = {
          present: marks.filter((m) => m.status === 'PRESENT' || m.status === 'LATE').length,
          absent: marks.filter((m) => m.status === 'ABSENT').length,
          excused: marks.filter((m) => m.status === 'EXCUSED').length,
        };
      }
      if (frontDesk(ctx)) {
        const leadScope = { tenantId: ctx.tenantId, ...branchWhere(ctx, 'branchId', true) };
        out.newEnquiries = await prisma.lead.count({ where: { ...leadScope, createdAt: { gte: start, lt: end } } });
        out.followUpsDue = await prisma.lead.count({ where: { ...leadScope, status: { in: ['NEW', 'CONTACTED', 'TRIAL_BOOKED'] }, followUpDate: { lt: end } } });
        out.activeStudents = await prisma.student.count({ where: { tenantId: ctx.tenantId, deletedAt: null, status: 'ACTIVE', ...branchWhere(ctx, 'homeBranchId') } });
        out.enrollmentsEndingIn7Days = await prisma.batchEnrollment.count({
          where: { tenantId: ctx.tenantId, status: 'ACTIVE', endDate: { gte: start, lt: new Date(end.getTime() + 7 * 86_400_000) }, ...branchWhere(ctx) },
        });
        out.activeEnrollments = await prisma.batchEnrollment.count({ where: { tenantId: ctx.tenantId, status: 'ACTIVE', ...branchWhere(ctx) } });
      }
      if (canInvoices(ctx)) {
        const paid = await prisma.paymentTransaction.aggregate({
          where: { tenantId: ctx.tenantId, paidAt: { gte: start, lt: end }, status: { in: ['COMPLETED', 'PARTIALLY_REFUNDED', 'REFUNDED'] }, ...branchWhere(ctx, 'branchId', true) },
          _sum: { amount: true },
          _count: true,
        });
        const due = await prisma.taxInvoice.aggregate({
          where: { tenantId: ctx.tenantId, status: { in: ['ISSUED', 'PARTIALLY_PAID'] }, ...branchWhere(ctx, 'branchId', true) },
          _sum: { balanceDue: true },
          _count: true,
        });
        out.feesCollected = { amount: money(paid._sum.amount), payments: paid._count };
        out.outstandingDues = { amount: money(due._sum?.balanceDue), invoices: due._count };
      }
      if (frontDesk(ctx) || ctx.isRole('ACCOUNTANT')) {
        const fees = await s.fees.feesDue(ctx.tenantId, ctx.branchScope);
        out.classFees = { overdue: fees.counts.OVERDUE, dueSoon: fees.counts.DUE_SOON, neverPaid: fees.counts.NOT_SET };
      }
      out.unreadChatMessages = (await s.chats.unreadCount(await s.chats.staffActor(ctx.tenantId, ctx.user.id))).totalUnread;
      const w = await waitingForStudio(ctx, s);
      const waiting = { classJoinRequests: w.joinRequests?.length, yttcCoursePayments: w.coursePurchases?.length, shopOrders: w.shopOrders?.length, refundRequests: w.refundRequests?.length };
      if (Object.values(waiting).some((n) => n !== undefined)) out.waitingForStudio = waiting;
      return out;
    },
  },
  {
    name: 'list_batches',
    label: 'Checking batches',
    description: 'Batches (regular classes and YTTC) with days, time, teacher, branch, students enrolled / capacity and fee packages. Use for batches, timings, fees, pricing, "kaunsa batch". A YTTC batch has no weekly days or package: its dates come from the course syllabus and its fee is on the course (yttc_overview).',
    parameters: { type: 'object', properties: { search: { type: 'string', description: 'batch name (optional)' }, include_inactive: { type: 'boolean' } }, additionalProperties: false },
    schema: z.object({ search: z.string().max(80).optional(), include_inactive: z.boolean().optional() }),
    allowed: scheduleRoles,
    denied: "This role can't see batches.",
    run: async (ctx, { search, include_inactive }) => {
      const q = search?.trim();
      const batches = await prisma.classBatch.findMany({
        where: {
          tenantId: ctx.tenantId,
          deletedAt: null,
          status: include_inactive ? { not: 'ARCHIVED' } : { in: [...LIVE_BATCH] },
          ...branchWhere(ctx),
          ...instructorWhere(ctx),
          ...(q ? { name: { contains: q, mode: 'insensitive' } } : {}),
        },
        orderBy: { name: 'asc' },
        take: 25,
        select: {
          id: true,
          name: true,
          status: true,
          category: true,
          deliveryMode: true,
          capacity: true,
          startDate: true,
          endDate: true,
          daysOfWeek: true,
          startTime: true,
          endTime: true,
          branch: { select: { name: true } },
          instructor: { select: { fullName: true } },
          weeklySlots: { where: { isActive: true }, orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }], select: { dayOfWeek: true, startTime: true, endTime: true } },
          pricingPackages: { where: { isActive: true }, orderBy: { sortOrder: 'asc' }, select: { name: true, intervalType: true, durationDays: true, effectivePrice: true, price: true } },
          _count: { select: { enrollments: { where: { status: 'ACTIVE' } }, InstituteEnrollment_batchId_back: { where: { status: 'ACTIVE' } } } },
          courseOfferings: { select: { course: { select: { name: true } } } },
        },
      });
      const showFees = frontDesk(ctx);
      return {
        count: batches.length,
        currency: ctx.org.currency,
        batches: batches.map((b) => {
          const slots = b.weeklySlots.length
            ? b.weeklySlots.map((s) => `${DAYS[s.dayOfWeek]} ${s.startTime}-${s.endTime}`)
            : b.daysOfWeek.length
              ? [`${b.daysOfWeek.map((x) => DAYS[x]).join(', ')} ${b.startTime ?? ''}${b.endTime ? '-' + b.endTime : ''}`.trim()]
              : [];
          return {
            id: b.id,
            name: b.name,
            status: b.status,
            category: b.category,
            mode: b.deliveryMode,
            branch: b.branch.name,
            teacher: b.instructor?.fullName,
            ...(b.category === 'YTTC'
              ? { schedule: 'follows the course syllabus', course: b.courseOfferings.map((o) => o.course.name).join(', ') || 'not assigned to a course yet', trainees: b._count.InstituteEnrollment_batchId_back }
              : { schedule: slots, starts: day(b.startDate), ends: day(b.endDate) ?? 'no end (monthly)', enrolled: b._count.enrollments }),
            capacity: b.capacity ?? undefined,
            ...(showFees && b.category !== 'YTTC'
              ? { fees: b.pricingPackages.map((p) => ({ package: p.name, every: p.intervalType === 'CUSTOM' ? `${p.durationDays} days` : p.intervalType.toLowerCase(), price: money(p.effectivePrice), ...(Number(p.price) !== Number(p.effectivePrice) ? { before_discount: money(p.price) } : {}) })) }
              : {}),
          };
        }),
      };
    },
  },
  {
    name: 'batch_students',
    label: 'Opening the batch students',
    description: "Students in one batch: V2 enrollments (status, fee package, from / till) and YTTC course students. Pass the batch id from list_batches, or its name.",
    parameters: { type: 'object', properties: { batch: { type: 'string', description: 'batch id or name' }, status: { type: 'string', enum: ['ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED'] } }, required: ['batch'], additionalProperties: false },
    schema: z.object({ batch: z.string().min(2).max(100), status: z.enum(['ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED']).optional() }),
    allowed: scheduleRoles,
    denied: "This role can't see batch students.",
    run: async (ctx, { batch, status }) => {
      const hits = await findBatches(ctx, batch);
      if (!hits.length) return { status: 'not_found', message: `No batch matches "${batch}".` };
      if (hits.length > 1 && !hits.some((h) => h.name.toLowerCase() === batch.trim().toLowerCase()))
        return { status: 'ambiguous', options: hits.map((h) => h.name) };
      const b = hits.find((h) => h.name.toLowerCase() === batch.trim().toLowerCase()) ?? hits[0];
      const [enrollments, course] = await Promise.all([
        prisma.batchEnrollment.findMany({
          where: { tenantId: ctx.tenantId, batchId: b.id, status: status ?? { in: ['ACTIVE', 'PAUSED'] } },
          orderBy: { student: { fullName: 'asc' } },
          take: 80,
          select: {
            id: true,
            status: true,
            startDate: true,
            endDate: true,
            pricingPackage: { select: { name: true } },
            student: { select: { id: true, fullName: true, mobilePhone: true, hasHealthAlert: true } },
          },
        }),
        prisma.instituteEnrollment.findMany({
          where: { tenantId: ctx.tenantId, batchId: b.id, status: { not: 'WITHDRAWN' } },
          take: 80,
          select: { status: true, rel_courseId: { select: { name: true } }, rel_studentId: { select: { id: true, fullName: true, mobilePhone: true } } },
        }),
      ]);
      return {
        batch: b.name,
        branch: b.branch.name,
        capacity: b.capacity ?? undefined,
        enrolled: enrollments.length,
        students: enrollments.map((e) => ({
          enrollmentId: e.id,
          studentId: e.student.id,
          name: e.student.fullName,
          phone: e.student.mobilePhone,
          status: e.status,
          package: e.pricingPackage?.name,
          from: day(e.startDate),
          till: day(e.endDate),
          healthAlert: e.student.hasHealthAlert || undefined,
        })),
        ...(course.length
          ? { yttcCourseStudents: course.map((c) => ({ studentId: c.rel_studentId.id, name: c.rel_studentId.fullName, phone: c.rel_studentId.mobilePhone, course: c.rel_courseId.name, status: c.status })), note: 'yttcCourseStudents are also students of this batch (admitted through the YTTC course). List them too.' }
          : {}),
      };
    },
  },
  {
    name: 'find_students',
    label: 'Looking up students',
    description: 'Search students by name, phone or email, or list them by status. Shows whether each one is a regular student or a YTTC trainee, and their batches. Use before any action that needs a specific student.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'name, phone or email' },
        status: { type: 'string', enum: ['LEAD', 'TRIAL', 'ACTIVE', 'INACTIVE', 'SUSPENDED'] },
        limit: { type: 'integer', minimum: 1, maximum: 25 },
      },
      additionalProperties: false,
    },
    schema: z.object({ query: z.string().max(100).optional(), status: z.enum(['LEAD', 'TRIAL', 'ACTIVE', 'INACTIVE', 'SUSPENDED']).optional(), limit: z.number().int().min(1).max(25).optional() }),
    allowed: frontDesk,
    denied: "This role can't look up students.",
    run: async (ctx, { query, status, limit }) => {
      const base = query
        ? await findStudentsByText(ctx, query, limit ?? 10)
        : await prisma.student.findMany({
            where: { tenantId: ctx.tenantId, deletedAt: null, ...(status ? { status } : {}), ...branchWhere(ctx, 'homeBranchId') },
            take: limit ?? 10,
            orderBy: { createdAt: 'desc' },
            select: { id: true, fullName: true, mobilePhone: true, email: true, status: true, hasHealthAlert: true, homeBranch: { select: { name: true } } },
          });
      const list = status ? base.filter((s) => s.status === status) : base;
      const trainees = await yttcTraineeIds(prisma, ctx.tenantId, list.map((s) => s.id));
      const enr = await prisma.batchEnrollment.findMany({
        where: { tenantId: ctx.tenantId, studentId: { in: list.map((s) => s.id) }, status: { in: ['ACTIVE', 'PAUSED'] } },
        select: { studentId: true, status: true, endDate: true, batch: { select: { name: true } } },
      });
      // Someone asked for by name may still be an enquiry (not converted yet): say so instead of "not found".
      const leads =
        query && !list.length
          ? await prisma.lead.findMany({
              where: { tenantId: ctx.tenantId, status: { not: 'CONVERTED' }, ...branchWhere(ctx, 'branchId', true), fullName: { contains: query.trim(), mode: 'insensitive' } },
              take: 3,
              select: { id: true, fullName: true, phone: true, status: true },
            })
          : [];
      return {
        count: list.length,
        students: list.map((s) => ({
          id: s.id,
          name: s.fullName,
          phone: s.mobilePhone,
          email: s.email ?? undefined,
          status: s.status,
          type: trainees.has(s.id) ? 'YTTC trainee' : 'student',
          branch: s.homeBranch?.name,
          healthAlert: s.hasHealthAlert || undefined,
          batches: enr.filter((e) => e.studentId === s.id).map((e) => `${e.batch.name}${e.status === 'PAUSED' ? ' (paused)' : ''}${e.endDate ? ` till ${day(e.endDate)}` : ''}`),
        })),
        ...(leads.length ? { matchingEnquiries: leads.map((l) => ({ enquiryId: l.id, name: l.fullName, phone: l.phone, status: l.status, note: 'still an enquiry, not a student yet' })) } : {}),
      };
    },
  },
  {
    name: 'student_details',
    label: 'Opening the student profile',
    description: "One student's or YTTC trainee's profile: batches, class fees (paid until), recent attendance with counts, YTTC course progress, and with billing access unpaid invoices. Pass the student id or a name / phone.",
    parameters: { type: 'object', properties: { student: { type: 'string', description: 'student id, name or phone' } }, required: ['student'], additionalProperties: false },
    schema: z.object({ student: z.string().min(2).max(100) }),
    allowed: frontDesk,
    denied: "This role can't open student profiles.",
    run: async (ctx, { student }, svc) => {
      const matches = await findStudentsByText(ctx, student, 5);
      if (!matches.length) return { status: 'not_found', message: `No student matches "${student}".` };
      if (matches.length > 1 && !isUuid(student)) return { status: 'ambiguous', options: matches.map((m) => `${m.fullName} (${m.mobilePhone})`) };
      const s = await prisma.student.findUniqueOrThrow({
        where: { id: matches[0].id },
        select: { id: true, fullName: true, mobilePhone: true, email: true, status: true, hasHealthAlert: true, createdAt: true, homeBranch: { select: { name: true } } },
      });
      const tz = ctx.org.timezone;
      const [enrollments, recent, counts] = await Promise.all([
        prisma.batchEnrollment.findMany({
          where: { tenantId: ctx.tenantId, studentId: s.id },
          orderBy: { enrolledAt: 'desc' },
          take: 6,
          select: { id: true, status: true, startDate: true, endDate: true, batch: { select: { name: true } }, pricingPackage: { select: { name: true, effectivePrice: true } } },
        }),
        prisma.sessionAttendance.findMany({
          where: { tenantId: ctx.tenantId, studentId: s.id },
          orderBy: { session: { startTimestamp: 'desc' } },
          take: 6,
          select: { status: true, session: { select: { startTimestamp: true, title: true, batch: { select: { name: true } }, classType: { select: { name: true } } } } },
        }),
        prisma.sessionAttendance.groupBy({ by: ['status'], where: { tenantId: ctx.tenantId, studentId: s.id }, _count: true }),
      ]);
      const trainee = (await yttcTraineeIds(prisma, ctx.tenantId, [s.id])).has(s.id);
      const courses = trainee
        ? await prisma.instituteEnrollment.findMany({ where: { tenantId: ctx.tenantId, studentId: s.id, rel_courseId: { kind: 'YTTC' } }, take: 5, select: { id: true, status: true, trainingMinutes: true, attendancePercent: true, rel_courseId: { select: { name: true, hours: true } }, rel_batchId: { select: { name: true } } } })
        : [];
      const progress = (await Promise.all(courses.map((c) => yttcProgress(ctx.tenantId, c.id)))).flat();
      const fees = (await svc.fees.feesDue(ctx.tenantId, ctx.branchScope, 3650)).rows.filter((r) => r.studentId === s.id);
      const unpaid = canInvoices(ctx)
        ? await prisma.taxInvoice.findMany({
            where: { tenantId: ctx.tenantId, studentId: s.id, status: { in: ['ISSUED', 'PARTIALLY_PAID'] } },
            select: { invoiceNumber: true, balanceDue: true, dueDate: true },
          })
        : undefined;
      return {
        id: s.id,
        name: s.fullName,
        phone: s.mobilePhone,
        email: s.email ?? undefined,
        status: s.status,
        branch: s.homeBranch?.name,
        healthAlert: s.hasHealthAlert || undefined,
        type: trainee ? 'YTTC trainee' : 'student',
        memberSince: day(s.createdAt),
        ...(trainee
          ? {
              yttcCourses: courses.length
                ? courses.map((c) => ({
                    course: c.rel_courseId.name,
                    batch: c.rel_batchId?.name,
                    status: c.status,
                    hours: `${Math.round(c.trainingMinutes / 6) / 10} of ${c.rel_courseId.hours}`,
                    attendance: `${c.attendancePercent}%`,
                    leftForCertificate: progress.find((p) => p.enrollmentId === c.id)?.checks.filter((x) => !x.done).map((x) => `${x.label}: ${x.detail}`),
                  }))
                : 'no course yet: they choose and buy one on their own dashboard',
            }
          : {}),
        enrollments: enrollments.map((e) => ({
          enrollmentId: e.id,
          batch: e.batch.name,
          status: e.status,
          package: e.pricingPackage ? `${e.pricingPackage.name} (${money(e.pricingPackage.effectivePrice)})` : undefined,
          from: day(e.startDate),
          till: day(e.endDate),
          paidUntil: e.status === 'ACTIVE' ? fees.find((f) => f.enrollmentId === e.id)?.paidUntil ?? (fees.some((f) => f.enrollmentId === e.id) ? 'no fee recorded yet' : undefined) : undefined,
        })),
        attendanceCounts: Object.fromEntries(counts.map((c) => [c.status.toLowerCase(), c._count])),
        recentAttendance: recent.map((r) => ({ class: sessionName(r.session), when: fmtTime(r.session.startTimestamp, tz), status: r.status })),
        ...(unpaid ? { unpaidInvoices: unpaid.map((i) => ({ invoice: i.invoiceNumber, due: money(i.balanceDue), dueDate: day(i.dueDate) })) } : {}),
      };
    },
  },
  {
    name: 'list_classes',
    label: 'Checking the class schedule',
    description: "Classes on a day or range (default today): regular batch classes and YTTC classes (yttcClasses, from the syllabus) with time, teacher, students expected and attendance marked. Returns each class id for class_attendance and mark_attendance.",
    parameters: {
      type: 'object',
      properties: { from: { type: 'string', description: 'YYYY-MM-DD' }, to: { type: 'string', description: 'YYYY-MM-DD' }, search: { type: 'string', description: 'batch, class or teacher' } },
      additionalProperties: false,
    },
    schema: z.object({ from: dateArg.optional(), to: dateArg.optional(), search: z.string().max(80).optional() }),
    allowed: scheduleRoles,
    denied: "This role can't see the class schedule.",
    run: async (ctx, { from, to, search }, svc) => {
      const tz = ctx.org.timezone;
      const f = from ?? todayInTz(tz);
      const t = to ?? f;
      if (t < f || addDays(f, 14) < t) return { status: 'error', message: 'Use a range of at most 14 days with to >= from.' };
      const { start } = dayBounds(f, tz);
      const { end } = dayBounds(t, tz);
      const q = search?.trim();
      const sessions = await prisma.classSessionInstance.findMany({
        where: {
          tenantId: ctx.tenantId,
          startTimestamp: { gte: start, lt: end },
          ...branchWhere(ctx),
          ...instructorWhere(ctx),
          ...(q
            ? {
                OR: [
                  { batch: { name: { contains: q, mode: 'insensitive' } } },
                  { title: { contains: q, mode: 'insensitive' } },
                  { classType: { name: { contains: q, mode: 'insensitive' } } },
                  { instructor: { fullName: { contains: q, mode: 'insensitive' } } },
                ],
              }
            : {}),
        },
        orderBy: { startTimestamp: 'asc' },
        take: 40,
        select: {
          id: true,
          startTimestamp: true,
          sessionDate: true,
          status: true,
          deliveryMode: true,
          batchId: true,
          title: true,
          batch: { select: { name: true } },
          classType: { select: { name: true } },
          instructor: { select: { fullName: true } },
          branch: { select: { name: true } },
          sessionAttendances: { select: { status: true } },
        },
      });
      const batchIds = [...new Set(sessions.map((s) => s.batchId).filter(Boolean))] as string[];
      const enrolled = batchIds.length
        ? await prisma.batchEnrollment.findMany({ where: { tenantId: ctx.tenantId, batchId: { in: batchIds }, status: 'ACTIVE' }, select: { batchId: true, startDate: true, endDate: true } })
        : [];
      const training = await yttcClasses(ctx, svc, f, t, search);
      return {
        from: f,
        to: t,
        count: sessions.length,
        ...(training.length
          ? {
              yttcClasses: training.slice(0, 60).map(({ g, c }) => ({
                id: yttcClassId(c.id, g.batchId), class: c.title, type: c.kind, course: g.courseName, batch: g.batchName ?? undefined, courseDay: c.dayNumber, date: c.date, time: c.startTime ?? 'no time set',
                minutes: c.minutes, teacher: g.teacherName ?? undefined, trainees: g.trainees, attendance: c.state === 'HELD' ? 'taken' : 'not taken',
              })),
            }
          : {}),
        classes: sessions.map((s) => {
          const dayKey = day(s.sessionDate)!;
          const expected = enrolled.filter((e) => e.batchId === s.batchId && (!e.startDate || day(e.startDate)! <= dayKey) && (!e.endDate || day(e.endDate)! >= dayKey)).length;
          const marked = s.sessionAttendances;
          return {
            id: s.id,
            class: sessionName(s),
            when: fmtTime(s.startTimestamp, tz),
            teacher: s.instructor.fullName,
            branch: s.branch.name,
            mode: s.deliveryMode,
            status: s.status,
            studentsExpected: expected,
            present: marked.filter((m) => m.status === 'PRESENT' || m.status === 'LATE').length,
            absent: marked.filter((m) => m.status === 'ABSENT').length,
            notMarked: Math.max(0, expected - marked.length),
          };
        }),
      };
    },
  },
  {
    name: 'class_attendance',
    label: 'Opening the class attendance',
    description: 'Attendance sheet of one class session: every student expected (from the batch) with present / absent / late / excused or not marked. Pass the class id from list_classes.',
    parameters: { type: 'object', properties: { class_id: { type: 'string' } }, required: ['class_id'], additionalProperties: false },
    schema: z.object({ class_id: z.string().regex(CLASS_ID, 'pass the class id from list_classes') }),
    allowed: scheduleRoles,
    denied: "This role can't see class attendance.",
    run: async (ctx, { class_id }, s) => {
      if (class_id.startsWith('yttc:')) {
        const t = await yttcSheet(ctx, s, class_id);
        if (!t) return { status: 'not_found', message: 'YTTC class not found (or not visible to this user).' };
        return { class: t.name, date: t.date, time: t.startTime, teacher: t.teacher, summary: t.summary, trainees: t.students.map((x) => ({ name: x.name, attendance: x.status ?? 'not marked' })) };
      }
      const sheet = await attendanceSheet(ctx, class_id);
      if (!sheet) return { status: 'not_found', message: 'Class not found (or not visible to this user).' };
      return {
        class: sheet.name,
        when: fmtTime(sheet.session.startTimestamp, ctx.org.timezone),
        teacher: sheet.session.instructor.fullName,
        status: sheet.session.status,
        summary: sheet.summary,
        students: sheet.students.map((s) => ({ studentId: s.studentId, name: s.name, phone: s.phone, attendance: s.status ?? 'not marked', healthAlert: s.healthAlert || undefined })),
      };
    },
  },
  {
    name: 'absent_students',
    label: 'Checking who stopped coming',
    description: "Students and trainees who missed 3 or more class days in a row, with phone, the reason they gave on earlier calls, and whether somebody should call now. Use for 'kaun nahi aa raha', absent follow-up, who to call.",
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    schema: z.object({}),
    allowed: (ctx) => ctx.isRole(...SCHEDULE_ROLES),
    denied: "This role can't see student attendance.",
    run: async (ctx) => {
      const { students, cameBack } = await absenceFollowUps(ctx.tenantId, ctx.branchScope);
      return {
        toCall: students.filter((s) => s.state === 'CALL').length,
        students: students.slice(0, 30).map((s) => ({ studentId: s.studentId, name: s.name, phone: s.phone, batches: s.batches, classDaysMissed: s.missed, lastCame: s.lastCame ?? undefined, callNow: s.state === 'CALL', lastCall: s.calls[0] && { reason: ABSENCE_REASONS[s.calls[0].reason], note: s.calls[0].note ?? undefined, by: s.calls[0].by ?? undefined, on: s.calls[0].at.slice(0, 10), callAgainOn: s.calls[0].callAgainOn ?? undefined } })),
        cameBackAfterCall: cameBack.slice(0, 10).map((s) => ({ name: s.name, cameOn: s.cameOn })),
      };
    },
  },
  {
    name: 'list_enquiries',
    label: 'Checking enquiries',
    description: "Enquiries / leads (website, walk-ins, calls, trials) by status with follow-up dates. due_only=true: follow-ups due today or overdue.",
    parameters: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['NEW', 'CONTACTED', 'TRIAL_BOOKED', 'CONVERTED', 'LOST'] },
        due_only: { type: 'boolean' },
        search: { type: 'string', description: 'name or phone' },
        limit: { type: 'integer', minimum: 1, maximum: 30 },
      },
      additionalProperties: false,
    },
    schema: z.object({
      status: z.enum(['NEW', 'CONTACTED', 'TRIAL_BOOKED', 'CONVERTED', 'LOST']).optional(),
      due_only: z.boolean().optional(),
      search: z.string().max(100).optional(),
      limit: z.number().int().min(1).max(30).optional(),
    }),
    allowed: frontDesk,
    denied: "This role can't see enquiries.",
    run: async (ctx, { status, due_only, search, limit }) => {
      const tz = ctx.org.timezone;
      const { end } = dayBounds(todayInTz(tz), tz);
      const q = search?.trim();
      const digits = q?.replace(/\D/g, '') ?? '';
      const leads = await prisma.lead.findMany({
        where: {
          tenantId: ctx.tenantId,
          ...branchWhere(ctx, 'branchId', true),
          ...(status ? { status } : due_only ? { status: { in: ['NEW', 'CONTACTED', 'TRIAL_BOOKED'] } } : {}),
          ...(due_only ? { followUpDate: { lt: end } } : {}),
          ...(q ? { OR: [{ fullName: { contains: q, mode: 'insensitive' } }, ...(digits.length >= 4 ? [{ phone: { contains: digits.slice(-10) } }] : [])] } : {}),
        },
        orderBy: due_only ? { followUpDate: 'asc' } : { createdAt: 'desc' },
        take: limit ?? 15,
        select: { id: true, fullName: true, phone: true, status: true, source: true, interestedProgram: true, followUpDate: true, notes: true, createdAt: true },
      });
      return {
        count: leads.length,
        enquiries: leads.map((l) => ({
          id: l.id,
          name: l.fullName,
          phone: l.phone,
          status: l.status,
          source: l.source,
          interest: l.interestedProgram ?? undefined,
          followUp: l.followUpDate ? fmtTime(l.followUpDate, tz) : undefined,
          created: day(l.createdAt),
          notes: l.notes ? l.notes.slice(0, 160) : undefined,
        })),
      };
    },
  },
  {
    name: 'outstanding_fees',
    label: 'Checking pending fees',
    description: "Who has to pay: class fees that are overdue, due soon or never recorded (by paid-until date), and with billing access unpaid invoices. Use for 'fees baaki', dues, renewals.",
    parameters: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 30 } }, additionalProperties: false },
    schema: z.object({ limit: z.number().int().min(1).max(30).optional() }),
    allowed: (ctx) => canInvoices(ctx) || frontDesk(ctx),
    denied: "This role doesn't have billing access, so fees can't be shown.",
    run: async (ctx, { limit }, s) => {
      const fees = ctx.isRole(...FRONT_DESK, 'ACCOUNTANT') ? await s.fees.feesDue(ctx.tenantId, ctx.branchScope) : null;
      const order = { OVERDUE: 0, NOT_SET: 1, DUE_SOON: 2 } as Record<string, number>;
      const classFees = fees && {
        overdue: fees.counts.OVERDUE,
        overdueAmount: fees.overdueAmount,
        dueSoon: fees.counts.DUE_SOON,
        noFeeRecorded: fees.counts.NOT_SET,
        list: [...fees.rows]
          .sort((a, b) => (order[a.feeStatus] ?? 9) - (order[b.feeStatus] ?? 9) || (a.daysLeft ?? 0) - (b.daysLeft ?? 0))
          .slice(0, limit ?? 15)
          .map((r) => ({ name: r.studentName, phone: r.studentPhone, batch: r.batchName, package: r.packageName ?? undefined, fee: r.packagePrice ?? undefined, status: r.feeStatus === 'NOT_SET' ? 'no fee recorded yet' : r.feeStatus === 'OVERDUE' ? 'overdue' : 'due soon', paidUntil: r.paidUntil ?? undefined })),
      };
      if (!canInvoices(ctx)) return { currency: ctx.org.currency, classFees };
      const where = { tenantId: ctx.tenantId, status: { in: ['ISSUED', 'PARTIALLY_PAID'] as ('ISSUED' | 'PARTIALLY_PAID')[] }, ...branchWhere(ctx, 'branchId', true) };
      const [rows, total] = await Promise.all([
        prisma.taxInvoice.findMany({ where, orderBy: { balanceDue: 'desc' }, take: limit ?? 15, select: { invoiceNumber: true, customerName: true, customerPhone: true, balanceDue: true, totalAmount: true, issueDate: true, dueDate: true, status: true } }),
        prisma.taxInvoice.aggregate({ where, _sum: { balanceDue: true }, _count: true }),
      ]);
      return {
        currency: ctx.org.currency,
        ...(classFees ? { classFees } : {}),
        invoicesTotalDue: money(total._sum?.balanceDue),
        unpaidInvoices: total._count,
        invoices: rows.map((r) => ({ invoice: r.invoiceNumber, name: r.customerName, phone: r.customerPhone, due: money(r.balanceDue), total: money(r.totalAmount), issued: day(r.issueDate), dueDate: day(r.dueDate), status: r.status })),
      };
    },
  },
  {
    name: 'collections_summary',
    label: 'Adding up collections',
    description: "Money in a date range (default this month): fees collected, by payment mode and batch, refunds, net, and for owner / accountant shop sales, expenses, teacher pay and what is left.",
    parameters: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' } }, additionalProperties: false },
    schema: z.object({ from: dateArg.optional(), to: dateArg.optional() }),
    allowed: (ctx) => ctx.can('billing:view_financials'),
    denied: "This role can't see financial reports.",
    run: async (ctx, { from, to }, s) => {
      const tz = ctx.org.timezone;
      const today = todayInTz(tz);
      const f = from ?? `${today.slice(0, 8)}01`;
      const t = to ?? today;
      if (t < f) return { status: 'error', message: 'to must be on or after from' };
      const { start } = dayBounds(f, tz);
      const { end } = dayBounds(t, tz);
      const scope = { tenantId: ctx.tenantId, ...branchWhere(ctx, 'branchId', true) };
      const [byMode, refunds] = await Promise.all([
        prisma.paymentTransaction.groupBy({ by: ['paymentMode'], where: { ...scope, paidAt: { gte: start, lt: end }, status: { in: ['COMPLETED', 'PARTIALLY_REFUNDED', 'REFUNDED'] } }, _sum: { amount: true }, _count: true }),
        prisma.refundRecord.aggregate({ where: { tenantId: ctx.tenantId, payment: branchWhere(ctx, 'branchId', true), createdAt: { gte: start, lt: end }, status: 'COMPLETED' }, _sum: { amount: true }, _count: true }),
      ]);
      const gross = byMode.reduce((a, m) => a + Number(m._sum.amount ?? 0), 0);
      return {
        from: f,
        to: t,
        currency: ctx.org.currency,
        gross: money(gross),
        refunds: money(refunds._sum.amount),
        net: money(gross - Number(refunds._sum.amount ?? 0)),
        byMode: byMode.map((m) => ({ mode: m.paymentMode, amount: money(m._sum.amount), payments: m._count })),
        ...(await financeExtras(ctx, s, f, t)),
      };
    },
  },
  {
    name: 'ending_enrollments',
    label: 'Checking enrollments that end soon',
    description: "Students whose batch enrollment itself ends within N days (fixed duration batches; default 7). Monthly students have no end date: for whose fee is over or due, use outstanding_fees.",
    parameters: { type: 'object', properties: { days: { type: 'integer', minimum: 1, maximum: 60 } }, additionalProperties: false },
    schema: z.object({ days: z.number().int().min(1).max(60).optional() }),
    allowed: frontDesk,
    denied: "This role can't see enrollments.",
    run: async (ctx, { days }) => {
      const now = new Date();
      const until = new Date(now.getTime() + (days ?? 7) * 86_400_000);
      const rows = await prisma.batchEnrollment.findMany({
        where: { tenantId: ctx.tenantId, status: 'ACTIVE', endDate: { gte: now, lt: until }, ...branchWhere(ctx) },
        orderBy: { endDate: 'asc' },
        take: 40,
        select: { endDate: true, batch: { select: { name: true } }, pricingPackage: { select: { name: true } }, student: { select: { fullName: true, mobilePhone: true } } },
      });
      return {
        days: days ?? 7,
        count: rows.length,
        enrollments: rows.map((r) => ({ name: r.student.fullName, phone: r.student.mobilePhone, batch: r.batch.name, package: r.pricingPackage?.name, ends: day(r.endDate) })),
      };
    },
  },
  {
    name: 'list_reminders',
    label: 'Checking reminders',
    description: 'List upcoming, due, or overdue in-app reminders for the current staff member or team.',
    parameters: {
      type: 'object',
      properties: {
        filter: { type: 'string', enum: ['all', 'upcoming', 'due', 'completed', 'team'], description: 'Reminder status filter' },
      },
      additionalProperties: false,
    },
    schema: z.object({ filter: z.enum(['all', 'upcoming', 'due', 'completed', 'team']).default('upcoming') }),
    allowed: () => true,
    denied: 'Reminders require studio access.',
    run: async (ctx, input) => {
      const now = new Date();
      const where: any = {
        tenantId: ctx.tenantId,
        ...(ctx.role === 'OWNER'
          ? {}
          : {
              OR: [
                { recipientActorType: 'STAFF', recipientActorId: ctx.user.id },
                { createdByActorType: 'STAFF', createdByActorId: ctx.user.id },
                { visibility: 'TEAM' },
              ],
            }),
      };
      if (input.filter === 'upcoming') {
        where.status = { in: ['SCHEDULED', 'DUE', 'SNOOZED', 'ACKNOWLEDGED'] };
      } else if (input.filter === 'due') {
        where.status = { in: ['SCHEDULED', 'DUE', 'SNOOZED'] };
        where.dueAt = { lte: new Date(now.getTime() + 60 * 60 * 1000) };
      } else if (input.filter === 'completed') {
        where.status = { in: ['COMPLETED', 'CANCELLED'] };
      } else if (input.filter === 'team') {
        where.visibility = 'TEAM';
      }
      const rows = await prisma.reminder.findMany({
        where,
        orderBy: { dueAt: 'asc' },
        take: 25,
        select: { id: true, title: true, category: true, priority: true, status: true, dueAt: true, visibility: true, recipientName: true },
      });
      return {
        count: rows.length,
        reminders: rows.map((r) => ({
          id: r.id,
          title: r.title,
          category: r.category,
          priority: r.priority,
          status: r.status,
          visibility: r.visibility,
          recipient: r.recipientName,
          dueAt: r.dueAt.toISOString(),
          overdue: ['SCHEDULED', 'DUE', 'SNOOZED'].includes(r.status) && r.dueAt.getTime() < now.getTime(),
        })),
      };
    },
  },
  ...STUDIO_TOOLS,
  ...WEBSITE_TOOLS,
];

/** Everyone expected in a class session (active V2 enrollments covering the day) plus anyone already marked. */
export async function attendanceSheet(ctx: AssistantCtx, sessionId: string) {
  const session = await prisma.classSessionInstance.findFirst({
    where: { id: sessionId, tenantId: ctx.tenantId, ...branchWhere(ctx), ...instructorWhere(ctx) },
    select: {
      id: true,
      startTimestamp: true,
      sessionDate: true,
      status: true,
      batchId: true,
      title: true,
      batch: { select: { name: true } },
      classType: { select: { name: true } },
      instructor: { select: { fullName: true } },
      sessionAttendances: { select: { studentId: true, status: true, student: { select: { fullName: true, mobilePhone: true, hasHealthAlert: true } } } },
    },
  });
  if (!session) return null;
  const enrollments = session.batchId
    ? await prisma.batchEnrollment.findMany({
        where: { tenantId: ctx.tenantId, batchId: session.batchId, ...activeOn(session.sessionDate), student: { deletedAt: null } },
        orderBy: { student: { fullName: 'asc' } },
        select: { studentId: true, student: { select: { fullName: true, mobilePhone: true, hasHealthAlert: true } } },
      })
    : [];
  const marked = new Map(session.sessionAttendances.map((a) => [a.studentId, a]));
  const students = new Map<string, { studentId: string; name: string; phone: string; status: string | null; healthAlert: boolean }>();
  for (const e of enrollments)
    students.set(e.studentId, { studentId: e.studentId, name: e.student.fullName, phone: e.student.mobilePhone, status: marked.get(e.studentId)?.status ?? null, healthAlert: e.student.hasHealthAlert });
  for (const a of session.sessionAttendances)
    if (!students.has(a.studentId)) students.set(a.studentId, { studentId: a.studentId, name: a.student.fullName, phone: a.student.mobilePhone, status: a.status, healthAlert: a.student.hasHealthAlert });
  const list = [...students.values()];
  const count = (st: string) => list.filter((s) => s.status === st).length;
  return {
    session,
    name: sessionName(session),
    students: list,
    summary: { expected: list.length, present: count('PRESENT'), late: count('LATE'), absent: count('ABSENT'), excused: count('EXCUSED'), notMarked: list.filter((s) => !s.status).length },
  };
}

const BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));

export const toolLabel = (name: string) => BY_NAME.get(name)?.label ?? 'Looking that up';
export const isReadTool = (name: string) => BY_NAME.has(name);

/** Tools offered to this caller (only the ones their role may use). */
export function readToolsFor(ctx: AssistantCtx): NeutralTool[] {
  return TOOLS.filter((t) => t.allowed(ctx)).map((t) => ({ name: t.name, description: t.description, parameters: t.parameters }));
}

export async function runTool(ctx: AssistantCtx, name: string, args: unknown, services: LeoServices): Promise<ToolResult> {
  const t = BY_NAME.get(name);
  if (!t) return { ok: false, content: `Unknown tool ${name}` };
  if (!t.allowed(ctx)) return { ok: false, content: t.denied };
  const parsed = t.schema.safeParse(args ?? {});
  if (!parsed.success) return { ok: false, content: `Invalid arguments: ${parsed.error.issues.map((i: z.core.$ZodIssue) => `${i.path.join('.') || 'input'} ${i.message}`).join('; ')}` };
  try {
    return { ok: true, content: JSON.stringify(await t.run(ctx, parsed.data, services)) };
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'lookup failed';
    return { ok: false, content: /access denied|forbidden/i.test(msg) ? "This user doesn't have access to that data." : `Lookup failed: ${msg.slice(0, 200)}` };
  }
}
