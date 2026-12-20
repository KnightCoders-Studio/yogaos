// Assistant Leo: read-only lookup tools over the studio's data. Every tool is tenant-scoped, branch-scoped and
// checks the caller's role / permission with the same rules as the matching console screen.
import { z } from 'zod';
import { prisma } from '@yogaos/database';
import { applyBranchFilter } from '../../common/utils/branch-scope.util.js';
import { FRONT_DESK, SCHEDULE_ROLES, addDays, dayBounds, fmtTime, todayInTz, type AssistantCtx } from './context.js';
import type { NeutralTool } from './providers/types.js';

type ToolResult = { ok: true; content: string } | { ok: false; content: string };
type ToolDef<S extends z.ZodTypeAny> = {
  name: string;
  label: string;
  description: string;
  parameters: Record<string, unknown>;
  schema: S;
  allowed: (ctx: AssistantCtx) => boolean;
  /** shown to the model when not allowed */
  denied: string;
  run: (ctx: AssistantCtx, input: z.output<S>) => Promise<unknown>;
};

const money = (v: unknown) => Math.round(Number(v ?? 0) * 100) / 100;
const dateArg = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'use YYYY-MM-DD');
const canInvoices = (ctx: AssistantCtx) => ctx.can('billing:record_payment') || ctx.can('billing:view_financials');
const frontDesk = (ctx: AssistantCtx) => ctx.isRole(...FRONT_DESK);

/** Wrapped in AND so it never clashes with a tool's own OR filter. */
const branchWhere = (ctx: AssistantCtx, field = 'branchId', includeNull = false) => ({ AND: [applyBranchFilter(field, null, ctx.branchScope, includeNull)] });
/** Instructors and therapists only see their own classes. */
const instructorWhere = (ctx: AssistantCtx) => (ctx.branchScope.instructorId ? { instructorId: ctx.branchScope.instructorId } : {});

async function findStudentsByText(ctx: AssistantCtx, text: string, take = 5) {
  const t = text.trim();
  const digits = t.replace(/\D/g, '');
  return prisma.student.findMany({
    where: {
      tenantId: ctx.tenantId,
      deletedAt: null,
      ...branchWhere(ctx, 'homeBranchId'),
      OR: [
        { fullName: { contains: t, mode: 'insensitive' } },
        ...(digits.length >= 4 ? [{ mobilePhone: { contains: digits.slice(-10) } }] : []),
        ...(t.includes('@') ? [{ email: { equals: t, mode: 'insensitive' as const } }] : []),
      ],
    },
    take,
    orderBy: { fullName: 'asc' },
    select: { id: true, fullName: true, mobilePhone: true, email: true, status: true, hasHealthAlert: true, homeBranch: { select: { name: true } } },
  });
}

export const TOOLS: ToolDef<any>[] = [
  {
    name: 'studio_summary',
    label: 'Checking the studio summary',
    description:
      "Today's (or a given day's) snapshot: classes, bookings, check-ins, new enquiries, follow-ups due, plans expiring soon, and (with billing access) fees collected and outstanding dues. Use for 'aaj kaisa chal raha hai', 'today summary', 'kitni bookings hain'.",
    parameters: { type: 'object', properties: { date: { type: 'string', description: 'YYYY-MM-DD, default today' } }, additionalProperties: false },
    schema: z.object({ date: dateArg.optional() }),
    allowed: (ctx) => ctx.isRole(...SCHEDULE_ROLES, 'ACCOUNTANT'),
    denied: "This role can't see the studio summary.",
    run: async (ctx, { date }) => {
      const day = date ?? todayInTz(ctx.org.timezone);
      const { start, end } = dayBounds(day, ctx.org.timezone);
      const out: Record<string, unknown> = { date: day };
      if (ctx.isRole(...SCHEDULE_ROLES)) {
        const sessions = await prisma.classSessionInstance.findMany({
          where: { tenantId: ctx.tenantId, startTimestamp: { gte: start, lt: end }, status: { not: 'CANCELLED' }, ...branchWhere(ctx), ...instructorWhere(ctx) },
          select: { id: true, capacity: true, bookings: { select: { status: true } } },
        });
        const bookings = sessions.flatMap((s) => s.bookings);
        out.classes = sessions.length;
        out.seats = sessions.reduce((a, s) => a + s.capacity, 0);
        out.booked = bookings.filter((b) => ['BOOKED', 'ATTENDED', 'NO_SHOW'].includes(b.status)).length;
        out.checkedIn = bookings.filter((b) => b.status === 'ATTENDED').length;
      }
      if (frontDesk(ctx)) {
        const leadScope = { tenantId: ctx.tenantId, ...branchWhere(ctx, 'branchId', true) };
        out.newEnquiries = await prisma.lead.count({ where: { ...leadScope, createdAt: { gte: start, lt: end } } });
        out.followUpsDue = await prisma.lead.count({ where: { ...leadScope, status: { in: ['NEW', 'CONTACTED', 'TRIAL_BOOKED'] }, followUpDate: { lt: end } } });
        out.trialsToday = await prisma.lead.count({ where: { ...leadScope, status: 'TRIAL_BOOKED', followUpDate: { gte: start, lt: end } } });
        out.plansExpiringIn7Days = await prisma.studentMembership.count({
          where: { tenantId: ctx.tenantId, deletedAt: null, status: 'ACTIVE', expiryDate: { gte: start, lt: new Date(end.getTime() + 7 * 86_400_000) }, ...branchWhere(ctx, 'homeBranchId', true) },
        });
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
        out.feesCollected = { amount: money(paid._sum.amount), payments: paid._count, currency: ctx.org.currency };
        out.outstandingDues = { amount: money(due._sum?.balanceDue), invoices: due._count, currency: ctx.org.currency };
      }
      return out;
    },
  },
  {
    name: 'find_students',
    label: 'Looking up students',
    description: "Search students by name, phone or email, or list them by status. Shows each student's current plan and its expiry. Use before any action that needs a specific student.",
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'name, phone or email (optional)' },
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
      const now = new Date();
      const plans = await prisma.studentMembership.findMany({
        where: { tenantId: ctx.tenantId, studentId: { in: list.map((s) => s.id) }, deletedAt: null, status: { in: ['ACTIVE', 'FROZEN'] }, expiryDate: { gte: now } },
        select: { studentId: true, planNameSnapshot: true, expiryDate: true, status: true },
        orderBy: { expiryDate: 'desc' },
      });
      return {
        count: list.length,
        students: list.map((s) => {
          const p = plans.find((x) => x.studentId === s.id);
          return {
            id: s.id,
            name: s.fullName,
            phone: s.mobilePhone,
            email: s.email,
            status: s.status,
            branch: s.homeBranch?.name,
            healthAlert: s.hasHealthAlert || undefined,
            plan: p ? `${p.planNameSnapshot} (${p.status.toLowerCase()}, till ${p.expiryDate.toISOString().slice(0, 10)})` : 'no active plan',
          };
        }),
      };
    },
  },
  {
    name: 'student_details',
    label: 'Opening the student profile',
    description: "One student's profile: plans (current and past), recent and upcoming bookings, attendance count, and (with billing access) unpaid invoices. Pass the student id from find_students, or a name / phone.",
    parameters: { type: 'object', properties: { student: { type: 'string', description: 'student id, name or phone' } }, required: ['student'], additionalProperties: false },
    schema: z.object({ student: z.string().min(2).max(100) }),
    allowed: frontDesk,
    denied: "This role can't open student profiles.",
    run: async (ctx, { student }) => {
      const byId = /^[0-9a-f-]{36}$/i.test(student)
        ? await prisma.student.findFirst({ where: { id: student, tenantId: ctx.tenantId, deletedAt: null, ...branchWhere(ctx, 'homeBranchId') }, select: { id: true } })
        : null;
      const matches = byId ? [byId] : await findStudentsByText(ctx, student, 5);
      if (!matches.length) return { status: 'not_found', message: `No student matches "${student}".` };
      if (matches.length > 1 && !byId) return { status: 'ambiguous', options: (matches as unknown as { fullName: string; mobilePhone: string }[]).map((m) => `${m.fullName} (${m.mobilePhone})`) };
      const s = await prisma.student.findUniqueOrThrow({
        where: { id: matches[0].id },
        select: { id: true, fullName: true, mobilePhone: true, email: true, status: true, hasHealthAlert: true, createdAt: true, homeBranch: { select: { name: true } } },
      });
      const now = new Date();
      const [plans, upcoming, recent, attended] = await Promise.all([
        prisma.studentMembership.findMany({ where: { studentId: s.id, deletedAt: null }, orderBy: { expiryDate: 'desc' }, take: 5, select: { planNameSnapshot: true, status: true, startDate: true, expiryDate: true, remainingCredits: true } }),
        prisma.booking.findMany({
          where: { tenantId: ctx.tenantId, studentId: s.id, status: 'BOOKED', session: { startTimestamp: { gte: now } } },
          orderBy: { session: { startTimestamp: 'asc' } },
          take: 5,
          select: { id: true, session: { select: { startTimestamp: true, classType: { select: { name: true } } } } },
        }),
        prisma.booking.findMany({
          where: { tenantId: ctx.tenantId, studentId: s.id, session: { startTimestamp: { lt: now } } },
          orderBy: { session: { startTimestamp: 'desc' } },
          take: 5,
          select: { status: true, session: { select: { startTimestamp: true, classType: { select: { name: true } } } } },
        }),
        prisma.booking.count({ where: { tenantId: ctx.tenantId, studentId: s.id, status: 'ATTENDED' } }),
      ]);
      const unpaid = canInvoices(ctx)
        ? await prisma.taxInvoice.findMany({
            where: { tenantId: ctx.tenantId, studentId: s.id, status: { in: ['ISSUED', 'PARTIALLY_PAID'] } },
            select: { invoiceNumber: true, balanceDue: true, dueDate: true },
          })
        : undefined;
      const tz = ctx.org.timezone;
      return {
        id: s.id,
        name: s.fullName,
        phone: s.mobilePhone,
        email: s.email,
        status: s.status,
        branch: s.homeBranch?.name,
        healthAlert: s.hasHealthAlert,
        memberSince: s.createdAt.toISOString().slice(0, 10),
        plans: plans.map((p) => ({ plan: p.planNameSnapshot, status: p.status, from: p.startDate.toISOString().slice(0, 10), till: p.expiryDate.toISOString().slice(0, 10), creditsLeft: p.remainingCredits ?? undefined })),
        classesAttended: attended,
        upcomingBookings: upcoming.map((b) => ({ bookingId: b.id, class: (b.session.classType?.name ?? 'Yoga Class'), when: fmtTime(b.session.startTimestamp, tz) })),
        recentClasses: recent.map((b) => ({ class: (b.session.classType?.name ?? 'Yoga Class'), when: fmtTime(b.session.startTimestamp, tz), status: b.status })),
        ...(unpaid ? { unpaidInvoices: unpaid.map((i) => ({ invoice: i.invoiceNumber, due: money(i.balanceDue), dueDate: i.dueDate?.toISOString().slice(0, 10) })) } : {}),
      };
    },
  },
  {
    name: 'list_classes',
    label: 'Checking the class schedule',
    description: "Classes on a day or date range with time, teacher, branch, booked / capacity and seats left. Returns each class's id for class_roster or book_class. Default: today.",
    parameters: {
      type: 'object',
      properties: { from: { type: 'string', description: 'YYYY-MM-DD, default today' }, to: { type: 'string', description: 'YYYY-MM-DD, default = from' }, search: { type: 'string', description: 'class name or teacher (optional)' } },
      additionalProperties: false,
    },
    schema: z.object({ from: dateArg.optional(), to: dateArg.optional(), search: z.string().max(80).optional() }),
    allowed: (ctx) => ctx.isRole(...SCHEDULE_ROLES),
    denied: "This role can't see the class schedule.",
    run: async (ctx, { from, to, search }) => {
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
          ...(q ? { OR: [{ classType: { name: { contains: q, mode: 'insensitive' } } }, { instructor: { fullName: { contains: q, mode: 'insensitive' } } }] } : {}),
        },
        orderBy: { startTimestamp: 'asc' },
        take: 60,
        select: {
          id: true,
          startTimestamp: true,
          endTimestamp: true,
          capacity: true,
          status: true,
          deliveryMode: true,
          classType: { select: { name: true } },
          instructor: { select: { fullName: true } },
          branch: { select: { name: true } },
          _count: { select: { bookings: { where: { status: { in: ['BOOKED', 'ATTENDED', 'NO_SHOW'] } } } } },
        },
      });
      return {
        from: f,
        to: t,
        count: sessions.length,
        classes: sessions.map((s) => ({
          id: s.id,
          class: (s.classType?.name ?? 'Yoga Class'),
          when: fmtTime(s.startTimestamp, tz),
          teacher: s.instructor.fullName,
          branch: s.branch.name,
          mode: s.deliveryMode,
          status: s.status,
          booked: s._count.bookings,
          capacity: s.capacity,
          seatsLeft: Math.max(0, s.capacity - s._count.bookings),
        })),
      };
    },
  },
  {
    name: 'class_roster',
    label: 'Opening the class roster',
    description: 'Who is booked in one class and their check-in status (booked, attended, no-show, cancelled). Pass the class id from list_classes.',
    parameters: { type: 'object', properties: { class_id: { type: 'string' } }, required: ['class_id'], additionalProperties: false },
    schema: z.object({ class_id: z.string().uuid('pass the class id from list_classes') }),
    allowed: (ctx) => ctx.isRole(...SCHEDULE_ROLES),
    denied: "This role can't see class rosters.",
    run: async (ctx, { class_id }) => {
      const s = await prisma.classSessionInstance.findFirst({
        where: { id: class_id, tenantId: ctx.tenantId, ...branchWhere(ctx), ...instructorWhere(ctx) },
        select: {
          startTimestamp: true,
          capacity: true,
          classType: { select: { name: true } },
          instructor: { select: { fullName: true } },
          bookings: { orderBy: { bookedAt: 'asc' }, select: { id: true, status: true, notes: true, student: { select: { fullName: true, mobilePhone: true, hasHealthAlert: true } } } },
        },
      });
      if (!s) return { status: 'not_found', message: 'Class not found (or not visible to this user).' };
      return {
        class: (s.classType?.name ?? 'Yoga Class'),
        when: fmtTime(s.startTimestamp, ctx.org.timezone),
        teacher: s.instructor.fullName,
        capacity: s.capacity,
        people: s.bookings.map((b) => ({
          bookingId: b.id,
          name: b.student.fullName,
          phone: b.student.mobilePhone,
          status: b.status,
          freeTrial: b.notes?.startsWith('Free trial class') || undefined,
          healthAlert: b.student.hasHealthAlert || undefined,
        })),
      };
    },
  },
  {
    name: 'list_enquiries',
    label: 'Checking enquiries',
    description: "Enquiries / leads (website trials, walk-ins, calls) by status, with follow-up dates. due_only=true lists follow-ups due today or overdue. Use for 'aaj kisko call karna hai', 'trial bookings', 'new leads'.",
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
          created: l.createdAt.toISOString().slice(0, 10),
          notes: l.notes ? l.notes.slice(0, 200) : undefined,
        })),
      };
    },
  },
  {
    name: 'outstanding_fees',
    label: 'Checking pending fees',
    description: "Unpaid and partly paid invoices (who owes how much, since when), largest first, with the total. Use for 'kiski fees baaki hai', 'pending dues'.",
    parameters: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 30 } }, additionalProperties: false },
    schema: z.object({ limit: z.number().int().min(1).max(30).optional() }),
    allowed: canInvoices,
    denied: "This role doesn't have billing access, so fees can't be shown.",
    run: async (ctx, { limit }) => {
      const where = { tenantId: ctx.tenantId, status: { in: ['ISSUED', 'PARTIALLY_PAID'] as ('ISSUED' | 'PARTIALLY_PAID')[] }, ...branchWhere(ctx, 'branchId', true) };
      const [rows, total] = await Promise.all([
        prisma.taxInvoice.findMany({ where, orderBy: { balanceDue: 'desc' }, take: limit ?? 15, select: { invoiceNumber: true, customerName: true, customerPhone: true, balanceDue: true, totalAmount: true, issueDate: true, dueDate: true, status: true } }),
        prisma.taxInvoice.aggregate({ where, _sum: { balanceDue: true }, _count: true }),
      ]);
      return {
        currency: ctx.org.currency,
        totalDue: money(total._sum?.balanceDue),
        invoices: total._count,
        list: rows.map((r) => ({ invoice: r.invoiceNumber, name: r.customerName, phone: r.customerPhone, due: money(r.balanceDue), total: money(r.totalAmount), issued: r.issueDate.toISOString().slice(0, 10), dueDate: r.dueDate?.toISOString().slice(0, 10), status: r.status })),
      };
    },
  },
  {
    name: 'collections_summary',
    label: 'Adding up collections',
    description: "Money collected in a date range: total, by payment mode, refunds and net. Use for 'is mahine kitna collection hua', 'aaj ka cash'. Default: this month.",
    parameters: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' } }, additionalProperties: false },
    schema: z.object({ from: dateArg.optional(), to: dateArg.optional() }),
    allowed: (ctx) => ctx.can('billing:view_financials'),
    denied: "This role can't see financial reports.",
    run: async (ctx, { from, to }) => {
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
        prisma.refundRecord.aggregate({ where: { tenantId: ctx.tenantId, createdAt: { gte: start, lt: end }, status: 'COMPLETED' }, _sum: { amount: true }, _count: true }),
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
      };
    },
  },
  {
    name: 'expiring_plans',
    label: 'Checking plans that expire soon',
    description: "Students whose plan ends within the next N days (default 7) and whether they already renewed. Use for 'kiska plan khatam ho raha hai', 'renewals due'.",
    parameters: { type: 'object', properties: { days: { type: 'integer', minimum: 1, maximum: 60 } }, additionalProperties: false },
    schema: z.object({ days: z.number().int().min(1).max(60).optional() }),
    allowed: frontDesk,
    denied: "This role can't see student plans.",
    run: async (ctx, { days }) => {
      const now = new Date();
      const until = new Date(now.getTime() + (days ?? 7) * 86_400_000);
      const rows = await prisma.studentMembership.findMany({
        where: { tenantId: ctx.tenantId, deletedAt: null, status: 'ACTIVE', expiryDate: { gte: now, lt: until }, ...branchWhere(ctx, 'homeBranchId', true) },
        orderBy: { expiryDate: 'asc' },
        take: 40,
        select: { planNameSnapshot: true, expiryDate: true, renewalStatus: true, student: { select: { fullName: true, mobilePhone: true } } },
      });
      return {
        days: days ?? 7,
        count: rows.length,
        plans: rows.map((r) => ({ name: r.student.fullName, phone: r.student.mobilePhone, plan: r.planNameSnapshot, ends: r.expiryDate.toISOString().slice(0, 10), renewal: r.renewalStatus })),
      };
    },
  },
  {
    name: 'list_plans',
    label: 'Checking membership plans',
    description: 'The membership plans and course packages on sale, with price and validity.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    schema: z.object({}),
    allowed: frontDesk,
    denied: "This role can't see plans.",
    run: async (ctx) => {
      const plans = await prisma.membershipPlan.findMany({
        where: { tenantId: ctx.tenantId, deletedAt: null, isActive: true },
        orderBy: { price: 'asc' },
        take: 40,
        select: { name: true, planType: true, price: true, validityDays: true, batch: { select: { name: true } } },
      });
      return { currency: ctx.org.currency, plans: plans.map((p) => ({ name: p.name, type: p.planType, price: money(p.price), validityDays: p.validityDays, batch: p.batch?.name })) };
    },
  },
];

const BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));

export const toolLabel = (name: string) => BY_NAME.get(name)?.label ?? 'Looking that up';
export const isReadTool = (name: string) => BY_NAME.has(name);

/** Tools offered to this caller (only the ones their role may use). */
export function readToolsFor(ctx: AssistantCtx): NeutralTool[] {
  return TOOLS.filter((t) => t.allowed(ctx)).map((t) => ({ name: t.name, description: t.description, parameters: t.parameters }));
}

export async function runTool(ctx: AssistantCtx, name: string, args: unknown): Promise<ToolResult> {
  const t = BY_NAME.get(name);
  if (!t) return { ok: false, content: `Unknown tool ${name}` };
  if (!t.allowed(ctx)) return { ok: false, content: t.denied };
  const parsed = t.schema.safeParse(args ?? {});
  if (!parsed.success) return { ok: false, content: `Invalid arguments: ${parsed.error.issues.map((i: z.core.$ZodIssue) => `${i.path.join('.') || 'input'} ${i.message}`).join('; ')}` };
  try {
    return { ok: true, content: JSON.stringify(await t.run(ctx, parsed.data)) };
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'lookup failed';
    return { ok: false, content: /access denied|forbidden/i.test(msg) ? "This user doesn't have access to that data." : `Lookup failed: ${msg.slice(0, 200)}` };
  }
}
