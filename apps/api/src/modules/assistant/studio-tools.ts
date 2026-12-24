// Assistant Leo: lookups for everything around the class batches: payments waiting for the studio, YTTC, shop and
// stock, teacher pay and the how-to guide. They go through the same services as the pages.
import { z } from 'zod';
import { prisma } from '@yogaos/database';
import { YTTC_TRAINEE_ACTIVITY } from '../institute/yttc-trainee.js';
import { yttcProgress } from '../institute/yttc-progress.js';
import { addDays, fmtTime, todayInTz, type AssistantCtx } from './context.js';
import { GUIDES, GUIDE_TOPICS, guideFor, screenFor } from './guide.js';
import type { LeoServices } from './services.js';
import type { ToolDef } from './tools.js';

const rupees = (minor: number | null | undefined) => Math.round(minor ?? 0) / 100;
const money = (v: unknown) => Math.round(Number(v ?? 0) * 100) / 100;
const hours = (minutes: number) => Math.round(minutes / 6) / 10;

export const canJoinRequests = (ctx: AssistantCtx) => ctx.isRole('OWNER');
export const canCoursePayments = (ctx: AssistantCtx) => ctx.isRole('OWNER', 'MANAGER') && ctx.can('billing:record_payment');
export const canShopOrders = (ctx: AssistantCtx) => ctx.branchScope.allBranches && ctx.can('billing:record_payment');
const canStock = (ctx: AssistantCtx) => ctx.branchScope.allBranches && ctx.can('institute:store_manage');
export const canYttc = (ctx: AssistantCtx) => ctx.branchScope.allBranches && ctx.can('institute:academics_manage');

const customerOf = (c: { name: string; phone: string | null }) => (c.phone ? `${c.name} (${c.phone})` : c.name);

/** Everything a student or trainee started that waits for the studio's answer. */
export async function waitingForStudio(ctx: AssistantCtx, s: LeoServices) {
  const [joins, courses, shop] = await Promise.all([
    canJoinRequests(ctx) ? s.registrations.listOwnerRegistrations(ctx.tenantId) : null,
    canCoursePayments(ctx) ? s.purchases.list(ctx.user) : null,
    canShopOrders(ctx) ? s.shop.orders(ctx.user) : null,
  ]);
  return {
    joinRequests: joins?.filter((r) => r.registrationStatus === 'PENDING_APPROVAL'),
    coursePurchases: courses ?? undefined,
    shopOrders: shop?.orders.filter((o) => o.status === 'PENDING' || o.status === 'CONFIRMED'),
    refundRequests: shop?.orders.flatMap((o) => o.refunds.filter((r) => r.status === 'PENDING').map((r) => ({ order: o, refund: r }))),
  };
}

/** YTTC classes with a date in a range, straight from the course syllabus. Teachers get their own batches. */
export async function yttcClasses(ctx: AssistantCtx, s: LeoServices, from: string, to: string, search?: string) {
  const { groups } = await s.syllabus.schedule(ctx.user);
  const q = search?.trim().toLowerCase();
  return groups
    .filter((g) => ctx.branchScope.allBranches || (!!g.branchId && ctx.branchScope.allowedBranchIds.includes(g.branchId)))
    .flatMap((g) => g.classes.filter((c) => c.date && c.date >= from && c.date <= to).map((c) => ({ g, c })))
    .filter(({ g, c }) => !q || [g.courseName, g.batchName, g.teacherName, c.title].some((x) => x?.toLowerCase().includes(q)))
    .sort((a, b) => `${a.c.date} ${a.c.startTime ?? ''}`.localeCompare(`${b.c.date} ${b.c.startTime ?? ''}`));
}

/** Id of a YTTC class for class_attendance and mark_attendance: lesson and batch together. */
export const yttcClassId = (lessonId: string, batchId: string | null) => `yttc:${lessonId}:${batchId ?? 'none'}`;
const YTTC_ID = /^yttc:([0-9a-f-]{36}):([0-9a-f-]{36}|none)$/i;

/** Attendance sheet of one YTTC class, limited to the trainees this person may mark. */
export async function yttcSheet(ctx: AssistantCtx, s: LeoServices, classId: string) {
  const m = YTTC_ID.exec(classId.trim());
  if (!m) return null;
  const lesson = await prisma.courseLesson.findFirst({ where: { id: m[1], tenantId: ctx.tenantId }, select: { id: true, courseId: true, course: { select: { name: true } } } });
  if (!lesson) return null;
  const batchId = m[2].toLowerCase() === 'none' ? null : m[2];
  const [sheet, { groups }] = await Promise.all([s.syllabus.attendanceSheet(ctx.user, lesson.courseId), s.syllabus.schedule(ctx.user)]);
  const group = groups.find((g) => g.courseId === lesson.courseId && g.batchId === batchId);
  const cls = group?.classes.find((c) => c.id === lesson.id);
  if (!group || !cls) return null;
  const students = sheet.trainees
    .filter((t) => t.batchId === batchId)
    .map((t) => ({ studentId: t.enrollmentId, name: t.name, status: (t.marks[lesson.id]?.status ?? null) as string | null }));
  const count = (st: string) => students.filter((x) => x.status === st).length;
  return {
    courseId: lesson.courseId,
    lessonId: lesson.id,
    name: `${cls.title} (${lesson.course.name}, day ${cls.dayNumber})`,
    date: cls.date,
    state: cls.state,
    startsAt: cls.startsAt,
    startTime: cls.startTime,
    teacher: group.teacherName ?? undefined,
    students,
    summary: { expected: students.length, present: count('PRESENT'), absent: count('ABSENT'), notMarked: students.filter((x) => !x.status).length },
  };
}

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text);

/** The current user's own chats, exactly those of their Chats page. */
export async function myChats(ctx: AssistantCtx, s: LeoServices) {
  const actor = await s.chats.staffActor(ctx.tenantId, ctx.user.id);
  return { actor, rooms: await s.chats.listRooms(actor) };
}

export const STUDIO_TOOLS: ToolDef<any>[] = [
  {
    name: 'my_chats',
    label: 'Checking your chats',
    description:
      "The current user's own chats (direct and groups) with unread counts and the last message. Pass chat (person or group name) to read its messages, and search for a word in them. Use for \"koi naya message\", \"Asha ne kya bola\", unread messages. Reading here doesn't mark anything as read.",
    parameters: {
      type: 'object',
      properties: {
        chat: { type: 'string', description: 'name of the person or group whose messages to read' },
        search: { type: 'string', description: 'only messages with this text (needs chat)' },
        unread_only: { type: 'boolean', description: 'only chats with unread messages' },
      },
      additionalProperties: false,
    },
    schema: z.object({ chat: z.string().trim().min(1).max(100).optional(), search: z.string().trim().max(80).optional(), unread_only: z.boolean().optional() }),
    allowed: () => true,
    denied: '',
    run: async (ctx, { chat, search, unread_only }, s) => {
      const { actor, rooms } = await myChats(ctx, s);
      const when = (iso: string | null) => (iso ? fmtTime(new Date(iso), ctx.org.timezone) : undefined);
      const row = (r: (typeof rooms)[number]) => ({ name: r.name, type: r.kind === 'GROUP' ? `group of ${r.participants.length}` : r.peer?.roleLabel, unread: r.unreadCount || undefined });
      if (!chat) {
        const list = rooms.filter((r) => !unread_only || r.unreadCount > 0);
        return {
          unreadMessages: rooms.reduce((n, r) => n + r.unreadCount, 0),
          chats: list.length,
          list: list.slice(0, 25).map((r) => ({ ...row(r), last: r.lastMessage ? { from: r.lastMessage.senderName, text: cut(r.lastMessage.body, 160), at: when(r.lastMessage.createdAt) } : 'no messages yet' })),
        };
      }
      const q = chat.toLowerCase();
      const exact = rooms.filter((r) => r.name.toLowerCase() === q);
      const found = exact.length ? exact : rooms.filter((r) => r.name.toLowerCase().includes(q));
      if (!found.length) return { message: `You have no chat with "${chat}" yet.` };
      if (found.length > 1) return { message: 'More than one chat matches. Ask which one.', chats: found.slice(0, 10).map(row) };
      const page = await s.chats.listMessages(actor, found[0].id, { limit: 30, q: search || undefined });
      return {
        ...row(found[0]),
        olderMessagesNotShown: page.hasMore || undefined,
        messages: page.messages.map((m) => ({
          from: m.isMine ? 'me' : m.senderName,
          at: when(m.createdAt),
          text: m.deletedAt ? '(deleted)' : m.poll ? `Poll: ${m.poll.question} (${m.poll.options.map((o) => `${o.text}: ${o.voteCount}`).join(', ')})` : cut(m.body, 600) || undefined,
          files: !m.deletedAt && m.attachments.length ? m.attachments.map((a) => a.fileName) : undefined,
        })),
      };
    },
  },
  {
    name: 'waiting_for_studio',
    label: 'Checking what waits for you',
    description:
      'Everything students started that waits for the studio: class join requests, YTTC course payments to confirm, open shop orders and refund requests. Use for "pending payments to confirm", "kya confirm karna hai", "new orders".',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    schema: z.object({}),
    allowed: (ctx) => canJoinRequests(ctx) || canCoursePayments(ctx) || canShopOrders(ctx),
    denied: "This role can't confirm payments or orders.",
    run: async (ctx, _i, s) => {
      const w = await waitingForStudio(ctx, s);
      const at = (d: Date | string) => fmtTime(new Date(d), ctx.org.timezone);
      return {
        currency: ctx.org.currency,
        ...(w.joinRequests && {
          classJoinRequests: { count: w.joinRequests.length, confirmOn: 'Join requests & payments', list: w.joinRequests.slice(0, 15).map((r) => ({ name: r.student.fullName, batch: r.batch.name, package: r.package?.name, amount: money(r.expectedAmount), paying: r.paymentChoice === 'OFFLINE' ? 'at studio' : r.paymentChoice.toLowerCase(), payment: r.paymentChoice === 'FREE' ? 'free' : r.payment?.status === 'COMPLETED' ? 'received' : 'NOT received yet', asked: at(r.createdAt) })) },
        }),
        ...(w.coursePurchases && {
          yttcCoursePayments: { count: w.coursePurchases.length, confirmOn: 'YTTC management', list: w.coursePurchases.slice(0, 15).map((p) => ({ name: p.student?.fullName, phone: p.student?.mobilePhone, course: p.course.name, amount: money(p.amount), paying: p.choice === 'OFFLINE' ? 'at studio' : 'online', payment: p.onlineTestPaid ? 'test payment only, no real money' : 'NOT confirmed yet', asked: at(p.createdAt) })) },
        }),
        ...(w.shopOrders && {
          shopOrders: { count: w.shopOrders.length, handleOn: 'Inventory & Shop, Orders & sales', list: w.shopOrders.slice(0, 15).map((o) => ({ order: o.number, customer: customerOf(o.customer), items: o.lines.map((l) => `${l.quantity} x ${l.name}`).join(', '), total: rupees(o.totalMinor), step: o.status === 'PENDING' ? 'payment to confirm' : 'payment confirmed, ready to hand over', ordered: at(o.createdAt) })) },
          refundRequests: { count: w.refundRequests!.length, list: w.refundRequests!.slice(0, 10).map(({ order, refund }) => ({ order: order.number, customer: customerOf(order.customer), amount: rupees(refund.amountMinor), issue: refund.issue.slice(0, 160) })) },
        }),
      };
    },
  },
  {
    name: 'yttc_overview',
    label: 'Checking teacher training',
    description:
      "YTTC (teacher training) courses with fee, hours, syllabus and batches; trainees with attended hours, attendance and what is left for the certificate; and trainees who haven't taken a course yet. Optional course or trainee name.",
    parameters: { type: 'object', properties: { search: { type: 'string', description: 'course or trainee name' } }, additionalProperties: false },
    schema: z.object({ search: z.string().max(100).optional() }),
    allowed: canYttc,
    denied: "This role can't see YTTC courses and trainees.",
    run: async (ctx, { search }) => {
      const tenantId = ctx.tenantId;
      const [courses, progress, waiting] = await Promise.all([
        prisma.instituteCourse.findMany({
          where: { tenantId, kind: 'YTTC' },
          orderBy: { createdAt: 'desc' },
          take: 20,
          select: {
            name: true, status: true, hours: true, durationDays: true, feeMinor: true, capacity: true,
            rel_instructorId: { select: { displayName: true } },
            offerings: { where: { batch: { deletedAt: null } }, select: { batch: { select: { name: true } } } },
            _count: { select: { lessons: true, InstituteEnrollment_courseId_back: { where: { status: 'ACTIVE' } } } },
          },
        }),
        yttcProgress(tenantId),
        prisma.student.findMany({
          where: { tenantId, deletedAt: null, activities: { some: { activityType: YTTC_TRAINEE_ACTIVITY } }, InstituteEnrollment_studentId_back: { none: { status: { in: ['ACTIVE', 'COMPLETED'] }, rel_courseId: { kind: 'YTTC' } } } },
          take: 20,
          orderBy: { createdAt: 'desc' },
          select: { fullName: true, mobilePhone: true },
        }),
      ]);
      const q = search?.trim().toLowerCase();
      const has = (...v: (string | null | undefined)[]) => !q || v.some((x) => x?.toLowerCase().includes(q));
      const people = progress.filter((p) => has(p.studentName, p.courseName));
      return {
        currency: ctx.org.currency,
        courses: courses.filter((c) => has(c.name) || people.some((p) => p.courseName === c.name)).map((c) => ({
          name: c.name, admissions: c.status, fee: rupees(c.feeMinor), hours: c.hours, days: c.durationDays, seats: c.capacity, activeTrainees: c._count.InstituteEnrollment_courseId_back,
          syllabusClasses: c._count.lessons || 'no syllabus yet', batches: c.offerings.map((o) => o.batch.name), teacher: c.rel_instructorId?.displayName ?? undefined,
        })),
        trainees: people.slice(0, 40).map((p) => ({
          name: p.studentName, course: p.courseName, status: p.status, hours: `${hours(p.recordedMinutes)} of ${hours(p.requiredMinutes)}`, attendance: `${p.recordedAttendance}%`,
          certificate: p.canClaim ? 'ready' : { left: p.checks.filter((c) => !c.done).map((c) => `${c.label}: ${c.detail}`) },
        })),
        traineesWithoutCourse: waiting.filter((w) => has(w.fullName)).map((w) => `${w.fullName} (${w.mobilePhone})`),
        note: 'Trainees choose and buy the course on their own dashboard; the studio only confirms the payment.',
      };
    },
  },
  {
    name: 'shop_orders',
    label: 'Checking shop orders',
    description: 'Shop orders and counter sales, newest first, by status or customer / product name. PENDING = payment to confirm, CONFIRMED = paid and ready to hand over, HANDED_OVER = received by the customer.',
    parameters: { type: 'object', properties: { status: { type: 'string', enum: ['PENDING', 'CONFIRMED', 'HANDED_OVER', 'CANCELLED'] }, search: { type: 'string', description: 'customer, product or order number' } }, additionalProperties: false },
    schema: z.object({ status: z.enum(['PENDING', 'CONFIRMED', 'HANDED_OVER', 'CANCELLED']).optional(), search: z.string().max(80).optional() }),
    allowed: canShopOrders,
    denied: "This role can't see shop orders.",
    run: async (ctx, { status, search }, s) => {
      const q = search?.trim().toLowerCase();
      const all = (await s.shop.orders(ctx.user)).orders
        .filter((o) => (!status || o.status === status) && (!q || [o.number, o.customer.name, ...o.lines.map((l) => l.name)].some((x) => x.toLowerCase().includes(q))))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      return {
        currency: ctx.org.currency,
        count: all.length,
        orders: all.slice(0, 20).map((o) => ({
          order: o.number, status: o.status, customer: customerOf(o.customer), items: o.lines.map((l) => `${l.quantity} x ${l.name}`).join(', '), total: rupees(o.totalMinor),
          soldBy: o.source === 'COUNTER' ? 'counter' : 'student dashboard', on: fmtTime(o.createdAt, ctx.org.timezone), refund: o.refunds[0]?.status,
        })),
      };
    },
  },
  {
    name: 'shop_stock',
    label: 'Checking the stock',
    description: 'Products with price, units in the studio, units that can be sold and units sold in 30 days. low_only=true for items to reorder. Use for "stock", "kya khatam ho raha hai", a product price.',
    parameters: { type: 'object', properties: { search: { type: 'string', description: 'product or SKU' }, low_only: { type: 'boolean' } }, additionalProperties: false },
    schema: z.object({ search: z.string().max(80).optional(), low_only: z.boolean().optional() }),
    allowed: canStock,
    denied: "This role can't see the inventory.",
    run: async (ctx, { search, low_only }, s) => {
      const q = search?.trim().toLowerCase();
      const active = (await s.institute.inventorySummary(ctx.user)).filter((p) => p.status === 'ACTIVE');
      const rows = active.filter((p) => (!low_only || p.lowStock) && (!q || [p.name, p.sku].some((x) => x.toLowerCase().includes(q))));
      return {
        currency: ctx.org.currency,
        activeProducts: active.length,
        lowStock: active.filter((p) => p.lowStock).length,
        outOfStock: active.filter((p) => p.onHand <= 0).length,
        products: rows.sort((a, b) => a.onHand - b.onHand).slice(0, 30).map((p) => ({ name: p.name, sku: p.sku, price: rupees(p.priceMinor), inStudio: p.onHand, canSell: p.sellable, unit: p.unit, reorderAt: p.reorderLevel, low: p.lowStock || undefined, sold30Days: p.sold30Days, use: p.usage === 'INTERNAL' ? 'studio / YTTC only' : undefined })),
      };
    },
  },
  {
    name: 'teacher_pay',
    label: 'Checking teacher attendance and pay',
    description:
      "Teachers' month (default this month): pay rate, classes, present / late / absent / leave, amount and payslip. Teachers get only their own. Use for salary, payroll, payslip, 'teacher kitni baar absent'.",
    parameters: { type: 'object', properties: { month: { type: 'string', description: 'YYYY-MM' }, teacher: { type: 'string', description: 'teacher name' } }, additionalProperties: false },
    schema: z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'use YYYY-MM').optional(), teacher: z.string().max(100).optional() }),
    allowed: (ctx) => ctx.can('payroll:view') || ctx.isRole('INSTRUCTOR', 'THERAPIST'),
    denied: "This role can't see payroll.",
    run: async (ctx, { month, teacher }, s) => {
      const m = month ?? todayInTz(ctx.org.timezone).slice(0, 7);
      const [y, mm] = m.split('-').map(Number);
      const last = addDays(new Date(Date.UTC(y, mm, 1)).toISOString().slice(0, 10), -1);
      const data = await s.payroll.getOverview(ctx.tenantId, `${m}-01`, last, ctx.branchScope);
      const q = teacher?.trim().toLowerCase();
      const all = ctx.can('payroll:view');
      const rows = data.teachers.filter((t) => (all ? !q || t.fullName.toLowerCase().includes(q) : t.instructorId === ctx.user.id));
      return {
        month: m,
        currency: ctx.org.currency,
        ...(all && !q ? { totalToPay: data.summary.totalPendingTeacherPayouts, totalPaid: data.summary.totalPaidToTeachers } : {}),
        teachers: rows.map((t) => {
          const rate = { HOURLY: t.hourlyRate, PER_SESSION: t.perSessionRate, FIXED_MONTHLY: t.monthlySalary }[t.payModel as string];
          return {
            name: t.fullName, role: t.role, paidBy: t.payModel, payRate: rate || 'not set', classes: t.periodSessionsCount, held: t.periodCompletedSessions, hours: t.periodTotalHours,
            late: t.lateClasses, absent: t.absentClasses, paidLeave: t.leaveClasses, attendanceNotMarked: t.unmarkedClasses, cutForAbsence: t.attendanceCut, amount: t.estimatedPayAmount,
            payslip: t.payslip ? { status: t.payslip.status, net: t.payslip.netAmount } : 'not made yet',
          };
        }),
      };
    },
  },
  {
    name: 'list_teachers',
    label: 'Checking the team',
    description: 'Staff of the studio: teachers and other roles, with the batches each one teaches.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    schema: z.object({}),
    allowed: (ctx) => ctx.isRole('OWNER', 'MANAGER'),
    denied: "This role can't see the staff list.",
    run: async (ctx) => {
      const scope = ctx.branchScope;
      const members = await prisma.organizationMember.findMany({
        where: { tenantId: ctx.tenantId, status: 'ACTIVE', ...(scope.allBranches ? {} : { OR: [{ allBranches: true }, { branchAccesses: { some: { branchId: { in: scope.allowedBranchIds } } } }] }) },
        orderBy: { user: { fullName: 'asc' } },
        take: 60,
        select: { role: true, userId: true, user: { select: { fullName: true } } },
      });
      const batches = await prisma.classBatch.findMany({
        where: { tenantId: ctx.tenantId, deletedAt: null, status: { in: ['ACTIVE', 'PUBLISHED'] }, instructorId: { in: members.map((m) => m.userId) }, ...(scope.allBranches ? {} : { branchId: { in: scope.allowedBranchIds } }) },
        select: { name: true, instructorId: true },
      });
      return { count: members.length, staff: members.map((m) => ({ name: m.user.fullName, role: m.role, batches: batches.filter((b) => b.instructorId === m.userId).map((b) => b.name) })) };
    },
  },
  {
    name: 'app_help',
    label: 'Looking up the steps',
    description: `How the app works. topic: exact steps of a job. screen: what is on a page (tabs, buttons, lists). Neither: every page this user has. ALWAYS use it for "how do I / kaise kare / kaha se / ye page kya karta hai" and for jobs you can't do yourself. Topics: ${GUIDE_TOPICS.map((t) => `${t} (${GUIDES[t].about})`).join('; ')}.`,
    parameters: { type: 'object', properties: { topic: { type: 'string', enum: GUIDE_TOPICS }, screen: { type: 'string', description: 'page name' } }, additionalProperties: false },
    schema: z.object({ topic: z.enum(GUIDE_TOPICS).optional(), screen: z.string().trim().max(80).optional() }),
    allowed: () => true,
    denied: '',
    run: async (ctx, { topic, screen }) => (topic ? guideFor(ctx, topic) : screenFor(ctx, screen || undefined)),
  },
];

/** Shop, expenses and payouts of a period, the same figures as the Finance summary page. */
export async function financeExtras(ctx: AssistantCtx, s: LeoServices, dateFrom: string, dateTo: string) {
  if (!ctx.isRole('OWNER', 'ACCOUNTANT')) return {};
  const { totals: t, byBatch } = await s.finance.getDashboard(ctx.tenantId, { dateFrom, dateTo });
  return {
    shopSales: money(t.storeSalesTotal), studioExpenses: money(t.studioExpensesTotal), teacherPayPaid: money(t.teacherPayoutsPaid), teacherPayPending: money(t.teacherPayoutsPending), leftAfterCosts: money(t.netOperatingCashPosition),
    byBatch: byBatch.slice(0, 10).map((b) => ({ batch: b.label, amount: money(b.amount) })),
  };
}
