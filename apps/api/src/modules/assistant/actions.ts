// Assistant Leo: actions. Leo PREPARES a change (read-only checks, then a confirm card); the staff member COMMITS it
// with Confirm. The pinned parameters live in the AssistantAction ledger; execute goes through the normal services
// (LeadsService, BatchEnrollmentsService, SessionAttendanceService), so validation, branch scope, audit log and notifications stay in one place.
import { HttpException } from '@nestjs/common';
import { z } from 'zod';
import { prisma, type Prisma } from '@yogaos/database';
import { BulkMarkSessionAttendanceSchema, CreateReminderSchema, ConvertLeadSchema, CreateBatchEnrollmentSchema, CreateLeadSchema, LEO_CARD_TTL_MS, TransitionBatchEnrollmentSchema, UpdateLeadSchema, type LeoCardAction, type LeoExecuteResult } from '@yogaos/contracts';
import { isYttcTrainee } from '../institute/yttc-trainee.js';
import { applyBranchFilter } from '../../common/utils/branch-scope.util.js';
import { FRONT_DESK, dayBounds, fmtTime, todayInTz, type AssistantCtx } from './context.js';
import { CLASS_ID, attendanceSheet, findBatches } from './tools.js';
import { myChats, yttcSheet } from './studio-tools.js';
import { WEBSITE_CHANGE_FIELDS, WebsiteChange, applyWebsiteChange, canWebsite } from './website-tools.js';
import type { LeoServices } from './services.js';
import type { NeutralTool } from './providers/types.js';

export type ActionDeps = LeoServices;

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
  prepare: (ctx: AssistantCtx, input: z.output<S>, deps: ActionDeps) => Promise<Prepared>;
  execute: (ctx: AssistantCtx, params: any, deps: ActionDeps) => Promise<{ message: string; route?: string | null }>;
};

const frontDesk = (ctx: AssistantCtx) => ctx.isRole(...FRONT_DESK);
const money = (v: unknown) => Math.round(Number(v ?? 0) * 100) / 100;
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
    select: { id: true, fullName: true, phone: true, status: true, followUpDate: true, notes: true, branchId: true, interestedProgram: true },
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
      'Prepare an update to an existing enquiry: change status (CONTACTED, TRIAL_BOOKED, LOST ...), set the next follow-up, or add a note. Pass the enquiry id from list_enquiries, or a name / phone. To make them a student use convert_enquiry.',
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
    name: 'convert_enquiry',
    type: 'lead.convert',
    label: 'Preparing the student conversion',
    description:
      'Prepare turning an enquiry into a student (needed before enrolling them in a batch). Needs an emergency contact name, phone and relation; ask for all three together if missing.',
    parameters: {
      type: 'object',
      properties: {
        enquiry: { type: 'string', description: 'enquiry id, name or phone' },
        emergency_contact_name: { type: 'string' },
        emergency_contact_phone: { type: 'string' },
        emergency_contact_relation: { type: 'string', description: 'e.g. mother, spouse, friend' },
        branch: { type: 'string', description: 'home branch name, only if the studio has several' },
        as: { type: 'string', enum: ['STUDENT', 'YTTC_TRAINEE'], description: 'default: from what they enquired about' },
      },
      required: ['enquiry'],
      additionalProperties: false,
    },
    schema: z.object({
      enquiry: z.string().min(2).max(100),
      emergency_contact_name: z.string().max(150).optional(),
      emergency_contact_phone: z.string().max(32).optional(),
      emergency_contact_relation: z.string().max(64).optional(),
      branch: z.string().max(100).optional(),
      as: z.enum(['STUDENT', 'YTTC_TRAINEE']).optional(),
    }),
    allowed: frontDesk,
    denied: "This role can't convert enquiries.",
    prepare: async (ctx, i) => {
      const hits = await resolveLead(ctx, i.enquiry);
      if (!hits.length) return { status: 'needs_details', message: `No enquiry matches "${i.enquiry}".` };
      if (hits.length > 1) return { status: 'needs_details', message: 'Several enquiries match. Which one?', options: hits.map((h) => `${h.fullName} (${h.phone})`) };
      const lead = hits[0];
      if (lead.status === 'CONVERTED') return { status: 'needs_details', message: `${lead.fullName} is already a student.` };
      // Same rule as the Leads page: an enquiry about teacher training becomes a YTTC trainee.
      const wantsYttc = i.as ? i.as === 'YTTC_TRAINEE' : /yttc|teacher training/i.test(lead.interestedProgram ?? '');
      if (wantsYttc && !ctx.isRole('OWNER', 'MANAGER')) return { status: 'needs_details', message: `${lead.fullName} is a YTTC enquiry. Only the owner or a manager can make them a YTTC trainee.` };
      const missing = [!i.emergency_contact_name && 'emergency contact name', !i.emergency_contact_phone && 'emergency contact phone', !i.emergency_contact_relation && 'relation'].filter(Boolean);
      if (missing.length) return { status: 'needs_details', message: `To make ${lead.fullName} a student I need their ${missing.join(', ')}.` };
      const branches = await prisma.branch.findMany({ where: { tenantId: ctx.tenantId, deletedAt: null, isActive: true, ...scope(ctx, 'id') }, select: { id: true, name: true } });
      const wanted = i.branch?.trim().toLowerCase();
      const branch = wanted
        ? branches.find((b) => b.name.toLowerCase().includes(wanted))
        : branches.find((b) => b.id === lead.branchId) ?? (branches.length === 1 ? branches[0] : undefined);
      if (!branch) return { status: 'needs_details', message: 'Which branch should be their home branch?', options: branches.map((b) => b.name) };
      const data = { homeBranchId: branch.id, emergencyContactName: i.emergency_contact_name!.trim(), emergencyContactPhone: i.emergency_contact_phone!.trim(), emergencyContactRelation: i.emergency_contact_relation!.trim() };
      const parsed = ConvertLeadSchema.safeParse(data);
      if (!parsed.success) return { status: 'needs_details', message: parsed.error.issues.map((x) => x.message).join('; ') };
      const lines: Line[] = [
        { label: 'Enquiry', value: `${lead.fullName} (${lead.phone})` },
        { label: 'Becomes', value: wantsYttc ? 'YTTC trainee (buys the course on their own dashboard)' : 'Student' },
        { label: 'Home branch', value: branch.name },
        { label: 'Emergency contact', value: `${data.emergencyContactName} (${data.emergencyContactRelation}), ${data.emergencyContactPhone}` },
      ];
      return { status: 'pending_confirmation', title: wantsYttc ? 'Make YTTC trainee' : 'Make student', summary: lines.map((l) => `${l.label}: ${l.value}`).join(' | '), lines, params: { leadId: lead.id, name: lead.fullName, data, yttc: wantsYttc }, route: '/students' };
    },
    execute: async (ctx, p, deps) => {
      const { studentId } = await deps.leads.convertLead(ctx.tenantId, p.leadId, ConvertLeadSchema.parse(p.data), ctx.user.id, ctx.branchScope);
      if (p.yttc) {
        try {
          await deps.purchases.markTrainee(ctx.user, studentId);
        } catch {
          return { message: `${p.name} is now a student, but could not be marked as a YTTC trainee. Open the student and use Make YTTC trainee.`, route: '/students' };
        }
        return { message: `${p.name} is now a YTTC trainee. Set their login on the student page; they choose and buy the course on their dashboard, then you confirm the payment.`, route: '/students' };
      }
      return { message: `${p.name} is now a student. You can enroll them in a batch.`, route: '/students' };
    },
  },
  {
    name: 'enroll_in_batch',
    type: 'batch.enroll',
    label: 'Preparing the batch enrollment',
    description:
      "Prepare enrolling a regular student in a class batch. Student by id / name / phone, batch by id or name. Optional fee package name and start date. If the person is only an enquiry, convert_enquiry first. Not for YTTC: trainees buy their course themselves.",
    parameters: {
      type: 'object',
      properties: {
        student: { type: 'string', description: 'student id, name or phone' },
        batch: { type: 'string', description: 'batch id or name' },
        package: { type: 'string', description: 'fee package name, e.g. Monthly' },
        start_date: { type: 'string', description: 'YYYY-MM-DD, default today' },
      },
      required: ['student', 'batch'],
      additionalProperties: false,
    },
    schema: z.object({ student: z.string().min(2).max(100), batch: z.string().min(2).max(100), package: z.string().max(80).optional(), start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'use YYYY-MM-DD').optional() }),
    allowed: (ctx) => ctx.isRole('OWNER', 'MANAGER'),
    denied: 'Only owners and managers can enroll students in batches.',
    prepare: async (ctx, i) => {
      const students = await resolveStudent(ctx, i.student);
      if (!students.length) {
        const lead = (await resolveLead(ctx, i.student)).find((l) => l.status !== 'CONVERTED');
        return { status: 'needs_details', message: lead ? `${lead.fullName} is still an enquiry. Make them a student first (convert_enquiry), then enroll.` : `No student matches "${i.student}".` };
      }
      if (students.length > 1) return { status: 'needs_details', message: 'Several students match. Which one?', options: students.map((s) => `${s.fullName} (${s.mobilePhone})`) };
      const st = students[0];
      if (await isYttcTrainee(prisma, ctx.tenantId, st.id)) return { status: 'needs_details', message: `${st.fullName} is a YTTC trainee. Trainees don't join class batches: they choose and buy a YTTC course on their own dashboard, then the owner confirms the payment.` };
      if (st.status === 'INACTIVE' || st.status === 'SUSPENDED') return { status: 'needs_details', message: `${st.fullName} is ${st.status.toLowerCase()}, so they can't be enrolled.` };
      const batches = await findBatches(ctx, i.batch);
      const exact = batches.find((b) => b.name.toLowerCase() === i.batch.trim().toLowerCase());
      if (!batches.length) return { status: 'needs_details', message: `No batch matches "${i.batch}".` };
      if (batches.length > 1 && !exact) return { status: 'needs_details', message: 'Which batch?', options: batches.map((b) => b.name) };
      const b = exact ?? batches[0];
      if (b.category === 'YTTC') return { status: 'needs_details', message: `${b.name} is a YTTC batch. It is only for trainees who bought the YTTC course; regular students join a class batch.` };
      if (b.status === 'COMPLETED' || b.status === 'PAUSED') return { status: 'needs_details', message: `${b.name} is ${b.status.toLowerCase()}, so new students can't join it now.` };
      const already = await prisma.batchEnrollment.findFirst({ where: { tenantId: ctx.tenantId, batchId: b.id, studentId: st.id, status: 'ACTIVE' }, select: { id: true } });
      if (already) return { status: 'needs_details', message: `${st.fullName} is already enrolled in ${b.name}.` };
      const packages = await prisma.batchPricingPackage.findMany({ where: { tenantId: ctx.tenantId, batchId: b.id, isActive: true }, orderBy: { sortOrder: 'asc' }, select: { id: true, name: true, effectivePrice: true, durationDays: true } });
      let pkg = packages.length === 1 ? packages[0] : undefined;
      if (i.package) {
        pkg = packages.find((p) => p.name.toLowerCase().includes(i.package!.trim().toLowerCase()));
        if (!pkg) return { status: 'needs_details', message: `${b.name} has no "${i.package}" package.`, options: packages.map((p) => p.name) };
      } else if (packages.length > 1) {
        return { status: 'needs_details', message: `Which fee package for ${b.name}?`, options: packages.map((p) => `${p.name} (${money(p.effectivePrice)})`) };
      }
      const startDay = i.start_date ?? todayInTz(ctx.org.timezone);
      // Same format as the console's enroll form: calendar dates at UTC midnight (V2 compares UTC date keys).
      const startDate = new Date(`${startDay}T00:00:00.000Z`);
      const [enrolled] = await Promise.all([prisma.batchEnrollment.count({ where: { tenantId: ctx.tenantId, batchId: b.id, status: 'ACTIVE' } })]);
      const lines: Line[] = [
        { label: 'Student', value: `${st.fullName} (${st.mobilePhone})` },
        { label: 'Batch', value: `${b.name}, ${b.branch.name}` },
        ...(pkg ? [{ label: 'Fee package', value: `${pkg.name}, ${money(pkg.effectivePrice)} ${ctx.org.currency}` }] : [{ label: 'Fee package', value: 'none (no package on this batch)' }]),
        { label: 'From', value: startDay },
        { label: 'First fee', value: 'not recorded here; use the Fees tab of the batch' },
        ...(b.capacity ? [{ label: 'Seats', value: `${enrolled} of ${b.capacity} taken${enrolled >= b.capacity ? ' (batch is full)' : ''}` }] : []),
      ];
      return {
        status: 'pending_confirmation',
        title: 'Enroll in batch',
        summary: lines.map((l) => `${l.label}: ${l.value}`).join(' | '),
        lines,
        params: { batchId: b.id, batchName: b.name, studentName: st.fullName, data: { studentId: st.id, pricingPackageId: pkg?.id ?? null, startDate: startDate.toISOString(), endDate: null, notes: 'Enrolled via Leo' } },
        route: `/classes/batches/${b.id}`,
      };
    },
    execute: async (ctx, p, deps) => {
      await deps.enrollments.enrollStudent(ctx.tenantId, p.batchId, CreateBatchEnrollmentSchema.parse(p.data), ctx.user.id, ctx.branchScope);
      return { message: `${p.studentName} is enrolled in ${p.batchName}. Record the first fee in the Fees tab of the batch.`, route: `/classes/batches/${p.batchId}` };
    },
  },
  {
    name: 'change_enrollment',
    type: 'batch.enrollment_status',
    label: 'Preparing the enrollment change',
    description: "Prepare pausing, resuming, completing or cancelling a student's batch enrollment. Student and batch by name (or the enrollmentId from batch_students / student_details).",
    parameters: {
      type: 'object',
      properties: {
        student: { type: 'string', description: 'student name / phone, or enrollment id' },
        batch: { type: 'string', description: 'batch name (not needed with an enrollment id)' },
        action: { type: 'string', enum: ['pause', 'resume', 'complete', 'cancel'] },
        reason: { type: 'string' },
      },
      required: ['student', 'action'],
      additionalProperties: false,
    },
    schema: z.object({ student: z.string().min(2).max(100), batch: z.string().max(100).optional(), action: z.enum(['pause', 'resume', 'complete', 'cancel']), reason: z.string().max(500).optional() }),
    allowed: (ctx) => ctx.isRole('OWNER', 'MANAGER'),
    denied: 'Only owners and managers can change batch enrollments.',
    prepare: async (ctx, i) => {
      const to = ({ pause: 'PAUSED', resume: 'ACTIVE', complete: 'COMPLETED', cancel: 'CANCELLED' } as const)[i.action as 'pause' | 'resume' | 'complete' | 'cancel'];
      const from = i.action === 'resume' ? ['PAUSED'] : i.action === 'pause' ? ['ACTIVE'] : ['ACTIVE', 'PAUSED'];
      const sel = { id: true, status: true, batchId: true, batch: { select: { name: true } }, student: { select: { fullName: true } } } as const;
      let rows;
      if (isUuid(i.student)) {
        rows = await prisma.batchEnrollment.findMany({ where: { id: i.student.trim(), tenantId: ctx.tenantId, ...scope(ctx, 'branchId') }, select: sel });
      } else {
        const students = await resolveStudent(ctx, i.student);
        if (!students.length) return { status: 'needs_details', message: `No student matches "${i.student}".` };
        if (students.length > 1) return { status: 'needs_details', message: 'Several students match. Which one?', options: students.map((s) => `${s.fullName} (${s.mobilePhone})`) };
        rows = await prisma.batchEnrollment.findMany({
          where: { tenantId: ctx.tenantId, studentId: students[0].id, status: { in: from as ('ACTIVE' | 'PAUSED')[] }, ...scope(ctx, 'branchId'), ...(i.batch ? { batch: { name: { contains: i.batch.trim(), mode: 'insensitive' } } } : {}) },
          select: sel,
        });
      }
      if (!rows.length) return { status: 'needs_details', message: `No ${from.join(' or ').toLowerCase()} enrollment found for that.` };
      if (rows.length > 1) return { status: 'needs_details', message: 'Which batch?', options: rows.map((r) => r.batch.name) };
      const e = rows[0];
      if (!from.includes(e.status)) return { status: 'needs_details', message: `This enrollment is ${e.status.toLowerCase()}, so it can't be ${i.action}d.` };
      const lines: Line[] = [
        { label: 'Student', value: e.student.fullName },
        { label: 'Batch', value: e.batch.name },
        { label: 'Change', value: `${e.status.toLowerCase()} → ${to.toLowerCase()}` },
        ...(i.reason ? [{ label: 'Reason', value: i.reason }] : []),
      ];
      return {
        status: 'pending_confirmation',
        title: `${i.action[0].toUpperCase()}${i.action.slice(1)} enrollment`,
        summary: lines.map((l) => `${l.label}: ${l.value}`).join(' | '),
        lines,
        params: { enrollmentId: e.id, batchId: e.batchId, name: e.student.fullName, batch: e.batch.name, to, reason: i.reason ?? null },
        route: `/classes/batches/${e.batchId}`,
        danger: to === 'CANCELLED',
      };
    },
    execute: async (ctx, p, deps) => {
      await deps.enrollments.transitionEnrollment(ctx.tenantId, p.enrollmentId, TransitionBatchEnrollmentSchema.parse({ status: p.to, reason: p.reason }), ctx.user.id, ctx.branchScope);
      return { message: `${p.name}'s enrollment in ${p.batch} is now ${String(p.to).toLowerCase()}.`, route: p.batchId ? `/classes/batches/${p.batchId}` : '/classes' };
    },
  },
  {
    name: 'mark_attendance',
    type: 'session.attendance',
    label: 'Preparing attendance',
    description:
      "Prepare marking attendance in one class (regular or YTTC; class id from list_classes). Either list students by name with a status, or everyone_else=true to give all not-yet-marked students that status (e.g. 'sab present', 'baaki sab absent').",
    parameters: {
      type: 'object',
      properties: {
        class_id: { type: 'string' },
        status: { type: 'string', enum: ['PRESENT', 'ABSENT', 'LATE', 'EXCUSED'] },
        students: { type: 'array', items: { type: 'string' }, description: 'student names or ids' },
        everyone_else: { type: 'boolean', description: 'all students not marked yet' },
      },
      required: ['class_id', 'status'],
      additionalProperties: false,
    },
    schema: z.object({ class_id: z.string().regex(CLASS_ID, 'pass the class id from list_classes'), status: z.enum(['PRESENT', 'ABSENT', 'LATE', 'EXCUSED']), students: z.array(z.string().min(2).max(100)).max(60).optional(), everyone_else: z.boolean().optional() }),
    allowed: (ctx) => ctx.isRole('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST'),
    denied: 'Only owners, managers and teachers can mark attendance.',
    prepare: async (ctx, i, deps) => {
      if (!i.students?.length && !i.everyone_else) return { status: 'needs_details', message: 'Whose attendance: which students, or everyone not marked yet?' };
      const pickStudents = (list: { studentId: string; name: string; status: string | null; phone?: string }[]): Map<string, string> | Prepared => {
        const picked = new Map<string, string>();
        for (const ref of i.students ?? []) {
          const t = ref.trim().toLowerCase();
          const hits = list.filter((s) => s.studentId === ref.trim() || s.name.toLowerCase().includes(t));
          if (!hits.length) return { status: 'needs_details', message: `"${ref}" is not on this class's list.`, options: list.slice(0, 8).map((s) => s.name) };
          if (hits.length > 1) return { status: 'needs_details', message: `Which "${ref}"?`, options: hits.map((h) => (h.phone ? `${h.name} (${h.phone})` : h.name)) };
          picked.set(hits[0].studentId, hits[0].name);
        }
        if (i.everyone_else) for (const s of list) if (!s.status && !picked.has(s.studentId)) picked.set(s.studentId, s.name);
        if (!picked.size) return { status: 'needs_details', message: list.length ? 'Everyone in this class is already marked.' : 'No students are enrolled in this class.' };
        return picked;
      };
      const namesText = (names: string[]) => (names.length > 12 ? `${names.slice(0, 12).join(', ')} and ${names.length - 12} more` : names.join(', '));

      if (i.class_id.startsWith('yttc:')) {
        if (i.status !== 'PRESENT' && i.status !== 'ABSENT') return { status: 'needs_details', message: 'YTTC classes have only present or absent. Which one?', options: ['Present', 'Absent'] };
        const t = await yttcSheet(ctx, deps, i.class_id);
        if (!t || !t.date) return { status: 'needs_details', message: 'That YTTC class was not found. Look it up again with list_classes.' };
        const early = t.startsAt ? new Date(t.startsAt).getTime() - Date.now() > 30 * 60_000 : t.date > todayInTz(ctx.org.timezone);
        if (early) return { status: 'needs_details', message: "That class hasn't started yet, so attendance can't be marked." };
        const picked = pickStudents(t.students);
        if (!(picked instanceof Map)) return picked;
        const names = [...picked.values()];
        const lines: Line[] = [
          { label: 'YTTC class', value: `${t.name}, ${t.date}` },
          { label: 'Mark as', value: i.status === 'PRESENT' ? 'present (adds the class hours)' : 'absent (adds no hours)' },
          { label: `Trainees (${names.length})`, value: namesText(names) },
        ];
        return {
          status: 'pending_confirmation',
          title: 'Mark YTTC attendance',
          summary: lines.map((l) => `${l.label}: ${l.value}`).join(' | '),
          lines,
          params: { yttc: { courseId: t.courseId, lessonId: t.lessonId, date: t.date }, className: t.name, count: names.length, status: i.status, records: [...picked.keys()].map((enrollmentId) => ({ enrollmentId, status: i.status })) },
          route: '/instructor/attendance',
        };
      }

      const sheet = await attendanceSheet(ctx, i.class_id);
      if (!sheet) return { status: 'needs_details', message: 'That class was not found. Look it up again with list_classes.' };
      if (sheet.session.status === 'CANCELLED') return { status: 'needs_details', message: 'That class is cancelled.' };
      if (sheet.session.startTimestamp.getTime() - Date.now() > 30 * 60_000) return { status: 'needs_details', message: "That class hasn't started yet, so attendance can't be marked." };
      const picked = pickStudents(sheet.students);
      if (!(picked instanceof Map)) return picked;
      const names = [...picked.values()];
      const lines: Line[] = [
        { label: 'Class', value: `${sheet.name}, ${fmtTime(sheet.session.startTimestamp, ctx.org.timezone)}` },
        { label: 'Mark as', value: i.status.toLowerCase() },
        { label: `Students (${names.length})`, value: namesText(names) },
      ];
      return {
        status: 'pending_confirmation',
        title: 'Mark attendance',
        summary: lines.map((l) => `${l.label}: ${l.value}`).join(' | '),
        lines,
        params: { sessionId: sheet.session.id, className: sheet.name, count: names.length, status: i.status, records: [...picked.keys()].map((studentId) => ({ studentId, status: i.status })) },
        route: `/classes/sessions/${sheet.session.id}`,
      };
    },
    execute: async (ctx, p, deps) => {
      if (p.yttc) {
        await deps.syllabus.takeAttendance(ctx.user, p.yttc.courseId, { lessonId: p.yttc.lessonId, date: p.yttc.date, marks: p.records });
        return { message: `Marked ${p.count} ${p.count === 1 ? 'trainee' : 'trainees'} ${String(p.status).toLowerCase()} in ${p.className}.`, route: '/instructor/attendance' };
      }
      await deps.attendance.bulkMarkAttendance(ctx.tenantId, p.sessionId, BulkMarkSessionAttendanceSchema.parse({ records: p.records }), ctx.user.id, ctx.branchScope);
      return { message: `Marked ${p.count} ${p.count === 1 ? 'student' : 'students'} ${String(p.status).toLowerCase()} in ${p.className}.`, route: `/classes/sessions/${p.sessionId}` };
    },
  },
  {
    name: 'add_reminder',
    type: 'reminder.create',
    label: 'Preparing a reminder',
    description:
      "Prepare a reminder for the current user (or for the whole team) at a date and time, e.g. 'kal 5 baje Neha ko call karna yaad dilana'. Class reminders are automatic and don't need this.",
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'what to be reminded of' },
        at: { type: 'string', description: 'YYYY-MM-DDTHH:mm in studio time' },
        repeat: { type: 'string', enum: ['NONE', 'DAILY', 'WEEKLY', 'MONTHLY'] },
        for_team: { type: 'boolean', description: 'true: the whole team sees it' },
      },
      required: ['title', 'at'],
      additionalProperties: false,
    },
    schema: z.object({ title: z.string().min(2).max(160), at: z.string().regex(/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}$/, 'use YYYY-MM-DDTHH:mm; ask the user for the time if it is missing'), repeat: z.enum(['NONE', 'DAILY', 'WEEKLY', 'MONTHLY']).optional(), for_team: z.boolean().optional() }),
    allowed: () => true,
    denied: '',
    prepare: async (ctx, i) => {
      const dueAt = followUpIso(ctx, i.at);
      if (!dueAt) return { status: 'needs_details', message: 'That date or time is not valid. When should I remind you?' };
      if (new Date(dueAt).getTime() <= Date.now()) return { status: 'needs_details', message: 'That time has already passed. When should I remind you?' };
      const data = { title: i.title.trim(), dueAt, visibility: i.for_team ? 'TEAM' : 'PRIVATE', recurrenceRule: i.repeat ?? 'NONE', sourceModule: 'LEO_AI' };
      const lines: Line[] = [
        { label: 'Reminder', value: data.title },
        { label: 'When', value: fmtTime(new Date(dueAt), ctx.org.timezone) },
        ...(data.recurrenceRule !== 'NONE' ? [{ label: 'Repeats', value: data.recurrenceRule.toLowerCase() }] : []),
        { label: 'For', value: i.for_team ? 'the whole team' : 'you' },
      ];
      return { status: 'pending_confirmation', title: 'New reminder', summary: lines.map((l) => `${l.label}: ${l.value}`).join(' | '), lines, params: { data }, route: '/reminders' };
    },
    execute: async (ctx, p, deps) => {
      await deps.reminders.create(ctx.user, CreateReminderSchema.parse(p.data));
      return { message: `Reminder saved: ${p.data.title}, ${fmtTime(new Date(p.data.dueAt), ctx.org.timezone)}.`, route: '/reminders' };
    },
  },
  {
    name: 'send_message',
    type: 'chat.send',
    label: 'Preparing a message',
    description:
      "Prepare a chat message from the current user to one person (student, trainee, teacher or staff) or to one of their group chats, e.g. 'Asha ko message karo ki kal class 7 baje hai'. Only when the user asks for it.",
    parameters: {
      type: 'object',
      properties: {
        to: { type: 'string', description: 'name of the person or group' },
        message: { type: 'string', description: "the full message, in the user's words" },
      },
      required: ['to', 'message'],
      additionalProperties: false,
    },
    schema: z.object({ to: z.string().trim().min(1).max(100), message: z.string().trim().min(1).max(2000) }),
    allowed: () => true,
    denied: '',
    prepare: async (ctx, i, deps) => {
      const { actor, rooms } = await myChats(ctx, deps);
      const q = i.to.toLowerCase();
      const people = await deps.chats.listContacts(actor);
      const all = [
        ...rooms.filter((r) => r.kind === 'GROUP').map((r) => ({ name: r.name, who: `group of ${r.participants.length}`, target: { roomId: r.id } as Record<string, string> })),
        ...people.map((p) => ({ name: p.displayName, who: [p.roleLabel, p.subtitle].filter(Boolean).join(', '), target: { actorType: p.actorType, actorId: p.actorId } as Record<string, string> })),
      ];
      const full = (c: { name: string; who: string }) => `${c.name} (${c.who})`;
      const exact = all.filter((c) => c.name.toLowerCase() === q || full(c).toLowerCase() === q);
      const found = exact.length ? exact : all.filter((c) => c.name.toLowerCase().includes(q));
      if (!found.length) return { status: 'needs_details', message: `I couldn't find "${i.to}" in your chat contacts. What is the full name?` };
      if (found.length > 1) return { status: 'needs_details', message: `Who should get the message?`, options: found.slice(0, 6).map(full) };
      const lines: Line[] = [
        { label: 'To', value: full(found[0]) },
        { label: 'Message', value: i.message },
      ];
      return { status: 'pending_confirmation', title: 'Send message', summary: lines.map((l) => `${l.label}: ${l.value}`).join(' | '), lines, params: { ...found[0].target, name: found[0].name, message: i.message }, route: '/chats' };
    },
    execute: async (ctx, p, deps) => {
      const actor = await deps.chats.staffActor(ctx.tenantId, ctx.user.id);
      const roomId = p.roomId ?? (await deps.chats.createOrGetDirectRoom(actor, { targetActorType: p.actorType, targetActorId: p.actorId })).id;
      await deps.chats.sendMessage(actor, roomId, { body: p.message });
      return { message: `Message sent to ${p.name}.`, route: '/chats' };
    },
  },
  {
    name: 'change_website',
    type: 'website.change',
    label: 'Preparing a website change',
    description:
      'Prepare a change to the public website: heading or text of a home page section, show or hide a section, tagline, contact details, social links or the Google text. Pass only what changes. It is saved as a draft; publish_website puts it live. Not for photos, cards or the logo.',
    parameters: { type: 'object', properties: WEBSITE_CHANGE_FIELDS, additionalProperties: false },
    schema: WebsiteChange,
    allowed: canWebsite,
    denied: 'Only the owner can change the website.',
    prepare: async (ctx, i, deps) => {
      const r = applyWebsiteChange((await deps.website.getOwnerState(ctx.tenantId)).draftConfig, i);
      if (typeof r === 'string') return { status: 'needs_details', message: r };
      const lines: Line[] = [...r.lines, { label: 'Goes live', value: 'after Publish' }];
      return { status: 'pending_confirmation', title: 'Change website draft', summary: lines.map((l) => `${l.label}: ${l.value}`).join(' | '), lines, params: { change: i }, route: '/website' };
    },
    execute: async (ctx, p, deps) => {
      // Applied to the draft as it is now, so edits made meanwhile on the page are kept.
      const r = applyWebsiteChange((await deps.website.getOwnerState(ctx.tenantId)).draftConfig, WebsiteChange.parse(p.change));
      if (typeof r !== 'string') await deps.website.saveDraft(ctx.tenantId, ctx.user.id, r.config);
      return { message: 'Saved in the website draft. Visitors see it after you publish.', route: '/website' };
    },
  },
  {
    name: 'publish_website',
    type: 'website.publish',
    label: 'Preparing to publish the website',
    description: 'Prepare publishing the website draft, so visitors see all saved changes. Only when the user asks to publish or make it live.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    schema: z.object({}),
    allowed: canWebsite,
    denied: 'Only the owner can publish the website.',
    prepare: async (ctx, _i, deps) => {
      const w = await deps.website.getOwnerState(ctx.tenantId);
      if (w.publishedConfig && JSON.stringify(w.publishedConfig) === JSON.stringify(w.draftConfig)) return { status: 'needs_details', message: 'Everything is already live. What would you like to change?' };
      const lines: Line[] = [
        { label: 'Website', value: w.draftConfig.branding.studioName },
        { label: 'Publishes', value: 'every change saved in the draft, for all visitors' },
        { label: 'Last published', value: w.publishedAt ? fmtTime(new Date(w.publishedAt), ctx.org.timezone) : 'never' },
      ];
      return { status: 'pending_confirmation', title: 'Publish website', summary: lines.map((l) => `${l.label}: ${l.value}`).join(' | '), lines, params: {}, route: '/website' };
    },
    execute: async (ctx, _p, deps) => {
      await deps.website.publish(ctx.tenantId, ctx.user.id);
      return { message: 'The website is published.', route: '/website' };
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
export async function prepareAction(ctx: AssistantCtx, name: string, args: unknown, deps: ActionDeps): Promise<{ content: string; card?: LeoCardAction }> {
  const a = BY_NAME.get(name);
  if (!a) return { content: `Error: unknown action ${name}` };
  if (!a.allowed(ctx)) return { content: `Error: ${a.denied}` };
  const parsed = a.schema.safeParse(args ?? {});
  if (!parsed.success) return { content: `Error: invalid arguments: ${parsed.error.issues.map((i: z.core.$ZodIssue) => `${i.path.join('.') || 'input'} ${i.message}`).join('; ')}` };
  let r: Prepared;
  try {
    r = await a.prepare(ctx, parsed.data, deps);
  } catch (e) {
    return { content: `Error: ${e instanceof HttpException ? errorMessage(e) : 'could not prepare this change'}` };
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
