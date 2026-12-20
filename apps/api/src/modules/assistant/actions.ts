// Assistant Leo: actions. Leo PREPARES a change (read-only checks, then a confirm card); the staff member COMMITS it
// with Confirm. The pinned parameters live in the AssistantAction ledger; execute goes through the normal services
// (LeadsService, BookingsService), so validation, branch scope, audit log and notifications stay in one place.
import { HttpException } from '@nestjs/common';
import { z } from 'zod';
import { prisma, type Prisma } from '@yogaos/database';
import { CreateLeadSchema, LEO_CARD_TTL_MS, UpdateLeadSchema, type LeoCardAction, type LeoExecuteResult } from '@yogaos/contracts';
import type { LeadsService } from '../leads/leads.service.js';
import type { BookingsService } from '../bookings/bookings.service.js';
import { applyBranchFilter } from '../../common/utils/branch-scope.util.js';
import { FRONT_DESK, dayBounds, fmtTime, todayInTz, type AssistantCtx } from './context.js';
import type { NeutralTool } from './providers/types.js';

export type ActionDeps = { leads: LeadsService; bookings: BookingsService };

type Line = { label: string; value: string };
type Prepared =
  | { status: 'pending_confirmation'; title: string; summary: string; lines: Line[]; params: Record<string, unknown>; route?: string | null; danger?: boolean }
  | { status: 'needs_details'; message: string; options?: string[] };

type ActionDef<S extends z.ZodTypeAny> = {
  name: string;
  type: string;
  label: string;
  description: string;
  parameters: Record<string, unknown>;
  schema: S;
  allowed: (ctx: AssistantCtx) => boolean;
  denied: string;
  prepare: (ctx: AssistantCtx, input: z.output<S>) => Promise<Prepared>;
  execute: (ctx: AssistantCtx, params: any, deps: ActionDeps) => Promise<{ message: string; route?: string | null }>;
};

const frontDesk = (ctx: AssistantCtx) => ctx.isRole(...FRONT_DESK);
const canBook = (ctx: AssistantCtx) => ctx.isRole('OWNER', 'MANAGER', 'RECEPTIONIST', 'INSTRUCTOR');
const scope = (ctx: AssistantCtx, field: string, includeNull = false) => ({ AND: [applyBranchFilter(field, null, ctx.branchScope, includeNull)] });
const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

/** "2026-12-21" or "2026-12-21T17:30" in the studio's time zone -> ISO instant. */
function followUpIso(ctx: AssistantCtx, v: string): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2}))?$/.exec(v.trim());
  if (!m) return null;
  const { start } = dayBounds(m[1], ctx.org.timezone);
  const hours = m[2] ? Number(m[2]) : 10;
  const mins = m[3] ? Number(m[3]) : 0;
  if (hours > 23 || mins > 59) return null;
  return new Date(start.getTime() + (hours * 60 + mins) * 60_000).toISOString();
}

const followUpArg = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2})?$/, 'use YYYY-MM-DD or YYYY-MM-DDTHH:mm')
  .optional();

/** The one branch a branch-limited user works in (new enquiries go there). */
function defaultBranchId(ctx: AssistantCtx): string | null {
  return !ctx.branchScope.allBranches && ctx.branchScope.allowedBranchIds.length === 1 ? ctx.branchScope.allowedBranchIds[0] : null;
}

async function resolveLead(ctx: AssistantCtx, ref: string) {
  const t = ref.trim();
  const digits = t.replace(/\D/g, '');
  return prisma.lead.findMany({
    where: {
      tenantId: ctx.tenantId,
      ...scope(ctx, 'branchId', true),
      ...(isUuid(t) ? { id: t } : { OR: [{ fullName: { contains: t, mode: 'insensitive' } }, ...(digits.length >= 4 ? [{ phone: { contains: digits.slice(-10) } }] : [])] }),
    },
    orderBy: { createdAt: 'desc' },
    take: 5,
    select: { id: true, fullName: true, phone: true, status: true, followUpDate: true, notes: true },
  });
}

async function resolveStudent(ctx: AssistantCtx, ref: string) {
  const t = ref.trim();
  const digits = t.replace(/\D/g, '');
  return prisma.student.findMany({
    where: {
      tenantId: ctx.tenantId,
      deletedAt: null,
      ...scope(ctx, 'homeBranchId'),
      ...(isUuid(t) ? { id: t } : { OR: [{ fullName: { contains: t, mode: 'insensitive' } }, ...(digits.length >= 4 ? [{ mobilePhone: { contains: digits.slice(-10) } }] : [])] }),
    },
    take: 5,
    select: { id: true, fullName: true, mobilePhone: true, status: true },
  });
}

export const ACTIONS: ActionDef<any>[] = [
  {
    name: 'add_enquiry',
    type: 'lead.create',
    label: 'Preparing a new enquiry',
    description:
      'Prepare adding a new enquiry (lead): a walk-in, call or message from someone interested in classes. Needs name and phone. The user confirms on a card; nothing is saved until then.',
    parameters: {
      type: 'object',
      properties: {
        full_name: { type: 'string' },
        phone: { type: 'string', description: '10-digit mobile, with or without +91' },
        email: { type: 'string' },
        interest: { type: 'string', description: 'what they want, e.g. "morning hatha", "prenatal", "YTTC 200"' },
        source: { type: 'string', enum: ['WALK_IN', 'WEBSITE', 'INSTAGRAM', 'REFERRAL', 'OTHER'] },
        follow_up: { type: 'string', description: 'YYYY-MM-DD or YYYY-MM-DDTHH:mm (studio time)' },
        notes: { type: 'string' },
      },
      required: ['full_name', 'phone'],
      additionalProperties: false,
    },
    schema: z.object({
      full_name: z.string().min(2).max(150),
      phone: z.string().min(6).max(20),
      email: z.string().email().optional(),
      interest: z.string().max(100).optional(),
      source: z.enum(['WALK_IN', 'WEBSITE', 'INSTAGRAM', 'REFERRAL', 'OTHER']).optional(),
      follow_up: followUpArg,
      notes: z.string().max(2000).optional(),
    }),
    allowed: frontDesk,
    denied: "This role can't add enquiries.",
    prepare: async (ctx, i) => {
      const followUpDate = i.follow_up ? followUpIso(ctx, i.follow_up) : null;
      if (i.follow_up && !followUpDate) return { status: 'needs_details', message: 'The follow-up date is not valid. Ask for a date like 2026-12-24.' };
      const data = { branchId: defaultBranchId(ctx), fullName: i.full_name.trim(), phone: i.phone.trim(), email: i.email ?? null, source: i.source ?? 'WALK_IN', interestedProgram: i.interest ?? null, status: 'NEW' as const, followUpDate, notes: i.notes ?? null };
      const parsed = CreateLeadSchema.safeParse(data);
      if (!parsed.success) return { status: 'needs_details', message: parsed.error.issues.map((x) => `${x.path.join('.')}: ${x.message}`).join('; ') };
      const digits = i.phone.replace(/\D/g, '').slice(-10);
      const dupe = await prisma.lead.findFirst({ where: { tenantId: ctx.tenantId, phone: { contains: digits }, status: { not: 'CONVERTED' } }, select: { fullName: true, status: true } });
      const lines: Line[] = [
        { label: 'Name', value: data.fullName },
        { label: 'Phone', value: data.phone },
        ...(data.email ? [{ label: 'Email', value: data.email }] : []),
        ...(data.interestedProgram ? [{ label: 'Interested in', value: data.interestedProgram }] : []),
        { label: 'Source', value: data.source.replace('_', ' ').toLowerCase() },
        ...(followUpDate ? [{ label: 'Follow up', value: fmtTime(new Date(followUpDate), ctx.org.timezone) }] : []),
        ...(data.notes ? [{ label: 'Notes', value: data.notes }] : []),
        ...(dupe ? [{ label: 'Note', value: `An open enquiry with this phone already exists (${dupe.fullName}, ${dupe.status.toLowerCase()})` }] : []),
      ];
      return { status: 'pending_confirmation', title: 'Add enquiry', summary: lines.map((l) => `${l.label}: ${l.value}`).join(' | '), lines, params: data, route: '/leads' };
    },
    execute: async (ctx, params, deps) => {
      const lead = await deps.leads.createLead(ctx.tenantId, CreateLeadSchema.parse(params), ctx.user.id, ctx.branchScope);
      return { message: `Enquiry added for ${lead.fullName}.`, route: '/leads' };
    },
  },
  {
    name: 'update_enquiry',
    type: 'lead.update',
    label: 'Preparing an enquiry update',
    description:
      'Prepare an update to an existing enquiry: change status (CONTACTED, TRIAL_BOOKED, LOST ...), set the next follow-up, or add a note. Pass the enquiry id from list_enquiries, or a name / phone. Converting to a student is done on the Enquiries page, not here.',
    parameters: {
      type: 'object',
      properties: {
        enquiry: { type: 'string', description: 'enquiry id, name or phone' },
        status: { type: 'string', enum: ['NEW', 'CONTACTED', 'TRIAL_BOOKED', 'LOST'] },
        follow_up: { type: 'string', description: 'YYYY-MM-DD or YYYY-MM-DDTHH:mm' },
        add_note: { type: 'string' },
      },
      required: ['enquiry'],
      additionalProperties: false,
    },
    schema: z.object({
      enquiry: z.string().min(2).max(100),
      status: z.enum(['NEW', 'CONTACTED', 'TRIAL_BOOKED', 'LOST']).optional(),
      follow_up: followUpArg,
      add_note: z.string().max(1000).optional(),
    }),
    allowed: frontDesk,
    denied: "This role can't change enquiries.",
    prepare: async (ctx, i) => {
      if (!i.status && !i.follow_up && !i.add_note) return { status: 'needs_details', message: 'What should change: status, follow-up date, or a note?' };
      const hits = await resolveLead(ctx, i.enquiry);
      if (!hits.length) return { status: 'needs_details', message: `No enquiry matches "${i.enquiry}".` };
      if (hits.length > 1) return { status: 'needs_details', message: 'Several enquiries match. Which one?', options: hits.map((h) => `${h.fullName} (${h.phone})`) };
      const lead = hits[0];
      if (lead.status === 'CONVERTED') return { status: 'needs_details', message: `${lead.fullName} is already a student; the enquiry is closed.` };
      const followUpDate = i.follow_up ? followUpIso(ctx, i.follow_up) : undefined;
      if (i.follow_up && !followUpDate) return { status: 'needs_details', message: 'The follow-up date is not valid.' };
      const stamp = todayInTz(ctx.org.timezone);
      const notes = i.add_note ? [lead.notes, `[${stamp}] ${i.add_note.trim()}`].filter(Boolean).join('\n').slice(-2000) : undefined;
      const data = { ...(i.status ? { status: i.status } : {}), ...(followUpDate ? { followUpDate } : {}), ...(notes ? { notes } : {}) };
      const parsed = UpdateLeadSchema.safeParse(data);
      if (!parsed.success) return { status: 'needs_details', message: parsed.error.issues.map((x) => x.message).join('; ') };
      const lines: Line[] = [
        { label: 'Enquiry', value: `${lead.fullName} (${lead.phone})` },
        ...(i.status ? [{ label: 'Status', value: `${lead.status.toLowerCase()} → ${i.status.toLowerCase()}` }] : []),
        ...(followUpDate ? [{ label: 'Next follow-up', value: fmtTime(new Date(followUpDate), ctx.org.timezone) }] : []),
        ...(i.add_note ? [{ label: 'Add note', value: i.add_note.trim() }] : []),
      ];
      return { status: 'pending_confirmation', title: 'Update enquiry', summary: lines.map((l) => `${l.label}: ${l.value}`).join(' | '), lines, params: { leadId: lead.id, name: lead.fullName, data }, route: '/leads' };
    },
    execute: async (ctx, p, deps) => {
      await deps.leads.updateLead(ctx.tenantId, p.leadId, UpdateLeadSchema.parse(p.data), ctx.user.id, ctx.branchScope);
      return { message: `Enquiry for ${p.name} updated.`, route: '/leads' };
    },
  },
  {
    name: 'book_class',
    type: 'booking.create',
    label: 'Preparing a booking',
    description:
      'Prepare booking a student into a class. Get the class id from list_classes and the student from find_students (id, name or phone). The booking uses the student\'s plan; the server checks plan, seats and timing on Confirm.',
    parameters: {
      type: 'object',
      properties: { student: { type: 'string', description: 'student id, name or phone' }, class_id: { type: 'string', description: 'class id from list_classes' } },
      required: ['student', 'class_id'],
      additionalProperties: false,
    },
    schema: z.object({ student: z.string().min(2).max(100), class_id: z.string().uuid('pass the class id from list_classes') }),
    allowed: canBook,
    denied: "This role can't book classes.",
    prepare: async (ctx, i) => {
      const students = await resolveStudent(ctx, i.student);
      if (!students.length) return { status: 'needs_details', message: `No student matches "${i.student}".` };
      if (students.length > 1) return { status: 'needs_details', message: 'Several students match. Which one?', options: students.map((s) => `${s.fullName} (${s.mobilePhone})`) };
      const st = students[0];
      if (st.status !== 'ACTIVE' && st.status !== 'TRIAL') return { status: 'needs_details', message: `${st.fullName} is ${st.status.toLowerCase()}, so they can't be booked.` };
      const session = await prisma.classSessionInstance.findFirst({
        where: { id: i.class_id, tenantId: ctx.tenantId, ...scope(ctx, 'branchId'), ...(ctx.branchScope.instructorId ? { instructorId: ctx.branchScope.instructorId } : {}) },
        select: { id: true, startTimestamp: true, status: true, capacity: true, classType: { select: { name: true } }, branch: { select: { name: true } }, instructor: { select: { fullName: true } }, _count: { select: { bookings: { where: { status: { in: ['BOOKED', 'ATTENDED'] } } } } } },
      });
      if (!session) return { status: 'needs_details', message: 'That class was not found. Look it up again with list_classes.' };
      if (session.status === 'CANCELLED') return { status: 'needs_details', message: 'That class is cancelled.' };
      if (session.startTimestamp < new Date()) return { status: 'needs_details', message: 'That class has already started.' };
      const existing = await prisma.booking.findFirst({ where: { tenantId: ctx.tenantId, sessionInstanceId: session.id, studentId: st.id, status: { in: ['BOOKED', 'ATTENDED'] } }, select: { id: true } });
      if (existing) return { status: 'needs_details', message: `${st.fullName} is already booked in this class.` };
      const seatsLeft = session.capacity - session._count.bookings;
      const lines: Line[] = [
        { label: 'Student', value: `${st.fullName} (${st.mobilePhone})` },
        { label: 'Class', value: (session.classType?.name ?? 'Yoga Class') },
        { label: 'When', value: fmtTime(session.startTimestamp, ctx.org.timezone) },
        { label: 'Teacher', value: session.instructor.fullName },
        { label: 'Branch', value: session.branch.name },
        { label: 'Seats left', value: seatsLeft > 0 ? String(seatsLeft) : 'Full: the server will refuse unless a seat opens' },
      ];
      return {
        status: 'pending_confirmation',
        title: 'Book class',
        summary: lines.map((l) => `${l.label}: ${l.value}`).join(' | '),
        lines,
        params: { sessionInstanceId: session.id, studentId: st.id, studentName: st.fullName, className: (session.classType?.name ?? 'Yoga Class') },
        route: `/bookings`,
      };
    },
    execute: async (ctx, p, deps) => {
      await deps.bookings.createBooking(ctx.tenantId, { sessionInstanceId: p.sessionInstanceId, studentId: p.studentId, source: 'FRONT_DESK', notes: 'Booked via Leo' }, ctx.user.id, undefined, ctx.branchScope);
      return { message: `${p.studentName} is booked into ${p.className}.`, route: '/classes/schedule' };
    },
  },
  {
    name: 'cancel_booking',
    type: 'booking.cancel',
    label: 'Preparing a cancellation',
    description: 'Prepare cancelling one booking. Get the booking id from student_details (upcomingBookings) or class_roster. Credits are restored by the normal cancellation rules.',
    parameters: {
      type: 'object',
      properties: { booking_id: { type: 'string' }, reason: { type: 'string' } },
      required: ['booking_id'],
      additionalProperties: false,
    },
    schema: z.object({ booking_id: z.string().uuid('pass the booking id from student_details or class_roster'), reason: z.string().max(255).optional() }),
    allowed: canBook,
    denied: "This role can't cancel bookings.",
    prepare: async (ctx, i) => {
      const b = await prisma.booking.findFirst({
        where: { id: i.booking_id, tenantId: ctx.tenantId, session: { ...scope(ctx, 'branchId'), ...(ctx.branchScope.instructorId ? { instructorId: ctx.branchScope.instructorId } : {}) } },
        select: { id: true, status: true, student: { select: { fullName: true } }, session: { select: { startTimestamp: true, classType: { select: { name: true } } } } },
      });
      if (!b) return { status: 'needs_details', message: 'Booking not found.' };
      if (b.status !== 'BOOKED') return { status: 'needs_details', message: `This booking is already ${b.status.toLowerCase()}.` };
      const lines: Line[] = [
        { label: 'Student', value: b.student.fullName },
        { label: 'Class', value: (b.session.classType?.name ?? 'Yoga Class') },
        { label: 'When', value: fmtTime(b.session.startTimestamp, ctx.org.timezone) },
        ...(i.reason ? [{ label: 'Reason', value: i.reason }] : []),
      ];
      return {
        status: 'pending_confirmation',
        title: 'Cancel booking',
        summary: lines.map((l) => `${l.label}: ${l.value}`).join(' | '),
        lines,
        params: { bookingId: b.id, reason: i.reason ?? null, studentName: b.student.fullName, className: (b.session.classType?.name ?? 'Yoga Class') },
        route: '/classes/schedule',
        danger: true,
      };
    },
    execute: async (ctx, p, deps) => {
      await deps.bookings.cancelBooking(ctx.tenantId, p.bookingId, { cancellationReason: p.reason ?? 'Cancelled via Leo' }, ctx.user.id, ctx.branchScope);
      return { message: `Booking for ${p.studentName} in ${p.className} is cancelled.`, route: '/classes/schedule' };
    },
  },
];

const BY_NAME = new Map(ACTIONS.map((a) => [a.name, a]));
const BY_TYPE = new Map(ACTIONS.map((a) => [a.type, a]));

export const isActionTool = (name: string) => BY_NAME.has(name);
export const actionLabel = (name: string) => BY_NAME.get(name)?.label ?? 'Preparing a change';

export function actionToolsFor(ctx: AssistantCtx): NeutralTool[] {
  return ACTIONS.filter((a) => a.allowed(ctx)).map((a) => ({ name: a.name, description: a.description, parameters: a.parameters }));
}

/** Run an action tool: checks, then a stored card. Returns the tool result for the model and the card for the client. */
export async function prepareAction(ctx: AssistantCtx, name: string, args: unknown): Promise<{ content: string; card?: LeoCardAction }> {
  const a = BY_NAME.get(name);
  if (!a) return { content: `Error: unknown action ${name}` };
  if (!a.allowed(ctx)) return { content: `Error: ${a.denied}` };
  const parsed = a.schema.safeParse(args ?? {});
  if (!parsed.success) return { content: `Error: invalid arguments: ${parsed.error.issues.map((i: z.core.$ZodIssue) => `${i.path.join('.') || 'input'} ${i.message}`).join('; ')}` };
  let r: Prepared;
  try {
    r = await a.prepare(ctx, parsed.data);
  } catch (e) {
    return { content: `Error: ${e instanceof Error ? e.message.slice(0, 200) : 'could not prepare'}` };
  }
  if (r.status === 'needs_details') return { content: JSON.stringify({ status: 'needs_details', message: r.message, ...(r.options ? { options: r.options } : {}) }) };
  const now = new Date();
  // one open card per action type: an older pending one is superseded
  await prisma.assistantAction.updateMany({ where: { tenantId: ctx.tenantId, userId: ctx.user.id, type: a.type, status: 'pending' }, data: { status: 'superseded' } });
  const row = await prisma.assistantAction.create({
    data: {
      tenantId: ctx.tenantId,
      userId: ctx.user.id,
      type: a.type,
      title: r.title,
      summary: r.summary.slice(0, 2000),
      params: { params: r.params, lines: r.lines } as Prisma.InputJsonValue,
      route: r.route ?? null,
      danger: !!r.danger,
      expiresAt: new Date(now.getTime() + LEO_CARD_TTL_MS),
    },
  });
  const card: LeoCardAction = {
    kind: 'card',
    id: row.id,
    type: a.type,
    title: r.title,
    summary: r.summary,
    lines: r.lines,
    route: r.route ?? null,
    danger: !!r.danger,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
  };
  return {
    content: JSON.stringify({
      status: 'pending_confirmation',
      message: 'A confirmation card is now on the user\'s screen. Tell them in one short line to check it and press Confirm. Do not claim it is done.',
      summary: r.summary,
    }),
    card,
  };
}

function errorMessage(e: unknown): string {
  if (e instanceof HttpException) {
    const r = e.getResponse() as string | { message?: string | string[] };
    const m = typeof r === 'string' ? r : Array.isArray(r.message) ? r.message.join('; ') : r.message;
    return m || e.message;
  }
  if (e instanceof z.ZodError) return e.issues.map((i) => i.message).join('; ');
  return 'Something went wrong while saving. Please try again or do it from the page.';
}

/** Confirm pressed: claim the card once, re-check permission, run it through the normal service. */
export async function executeAction(ctx: AssistantCtx, id: string, deps: ActionDeps): Promise<LeoExecuteResult> {
  const where = { id, tenantId: ctx.tenantId, userId: ctx.user.id };
  const claimed = await prisma.assistantAction.updateMany({ where: { ...where, status: 'pending', expiresAt: { gt: new Date() } }, data: { status: 'executing' } });
  if (!claimed.count) {
    const row = await prisma.assistantAction.findFirst({ where, select: { status: true, resultMessage: true, route: true, expiresAt: true } });
    if (!row) return { status: 'error', message: 'This card was not found.' };
    if (row.status === 'completed') return { status: 'completed', message: row.resultMessage ?? 'Already done.', route: row.route, duplicate: true };
    if (row.status === 'executing') return { status: 'error', message: 'This is already being saved.', retryable: true };
    if (row.status === 'cancelled') return { status: 'error', message: 'This card was cancelled.' };
    if (row.status === 'superseded') return { status: 'error', message: 'A newer card replaced this one.' };
    if (row.status === 'failed') return { status: 'error', message: row.resultMessage ?? 'This card already failed. Ask Leo again.' };
    await prisma.assistantAction.updateMany({ where: { ...where, status: 'pending' }, data: { status: 'expired' } });
    return { status: 'error', message: 'This card expired. Ask Leo again.' };
  }
  const row = await prisma.assistantAction.findUniqueOrThrow({ where: { id } });
  const a = BY_TYPE.get(row.type);
  const finish = (status: string, resultMessage: string) =>
    prisma.assistantAction.update({ where: { id }, data: { status, resultMessage: resultMessage.slice(0, 1000), executedAt: new Date() } });
  if (!a || !a.allowed(ctx)) {
    await finish('failed', 'You no longer have permission for this.');
    return { status: 'error', message: 'You no longer have permission for this.' };
  }
  try {
    const stored = row.params as { params: Record<string, unknown> };
    const r = await a.execute(ctx, stored.params, deps);
    await finish('completed', r.message);
    return { status: 'completed', message: r.message, route: r.route ?? row.route };
  } catch (e) {
    const message = errorMessage(e);
    await finish('failed', message);
    return { status: 'error', message };
  }
}

export async function cancelAction(ctx: AssistantCtx, id: string): Promise<void> {
  await prisma.assistantAction.updateMany({ where: { id, tenantId: ctx.tenantId, userId: ctx.user.id, status: 'pending' }, data: { status: 'cancelled' } });
}
