import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, UserRole, MemberStatus } from '@yogaos/database';
import { AuditService } from '../src/common/services/audit.service.js';
import { LeadsService } from '../src/modules/leads/leads.service.js';
import { BatchEnrollmentsService } from '../src/modules/classes/batch-enrollments.service.js';
import { SessionAttendanceService } from '../src/modules/classes/session-attendance.service.js';
import { SessionsService } from '../src/modules/classes/sessions.service.js';
import { ConflictValidationService } from '../src/modules/classes/conflict-validation.service.js';
import type { AuthenticatedUser } from '../src/common/decorators/current-user.decorator.js';
import { addDays, buildAssistantCtx, todayInTz } from '../src/modules/assistant/context.js';
import { readToolsFor, runTool } from '../src/modules/assistant/tools.js';
import { actionToolsFor, cancelAction, executeAction, prepareAction } from '../src/modules/assistant/actions.js';
import { openPageCommand, pageAllowed } from '../src/modules/assistant/pages.js';
import { claimsCard, stripAppNotesServer, toolsForQuestion } from '../src/modules/assistant/chat.js';
import { envProvider } from '../src/modules/assistant/providers/config.js';

describe('Assistant Leo: tools, actions and access', () => {
  const stamp = Date.now();
  const orgIds: string[] = [];
  const userIds: string[] = [];
  let tenantA: string;
  let tenantB: string;
  let owner: AuthenticatedUser;
  let instructor: AuthenticatedUser;
  let receptionist: AuthenticatedUser;
  let ownerB: AuthenticatedUser;
  const audit = new AuditService();
  const deps = {
    leads: new LeadsService(audit),
    enrollments: new BatchEnrollmentsService(audit),
    attendance: new SessionAttendanceService(new SessionsService(new ConflictValidationService(), audit), audit),
  };
  let branchId: string;
  let batchId: string;
  let otherBatchId: string;
  let sessionId: string;
  let studentId: string;

  const mkUser = async (tenantId: string, role: UserRole, name: string): Promise<AuthenticatedUser> => {
    const u = await prisma.user.create({ data: { fullName: name, email: `leo.${role.toLowerCase()}.${stamp}.${userIds.length}@example.test` } });
    userIds.push(u.id);
    await prisma.organizationMember.create({ data: { tenantId, userId: u.id, role, status: MemberStatus.ACTIVE } });
    return {
      id: u.id,
      email: u.email!,
      fullName: name,
      portal: 'MANAGEMENT',
      activeTenantId: tenantId,
      activeRole: role,
      effectivePermissions: role === 'RECEPTIONIST' ? (['student:create'] as never) : [],
      allBranches: true,
      allowedBranchIds: [],
    } as AuthenticatedUser;
  };

  beforeAll(async () => {
    for (const name of ['Leo Studio A', 'Leo Studio B']) {
      const o = await prisma.organization.create({ data: { name: `${name} ${stamp}`, slug: `leo-${name.slice(-1).toLowerCase()}-${stamp}`, currency: 'INR', timezone: 'Asia/Kolkata' } });
      orgIds.push(o.id);
    }
    [tenantA, tenantB] = orgIds;
    owner = await mkUser(tenantA, UserRole.OWNER, 'Asha Owner');
    instructor = await mkUser(tenantA, UserRole.INSTRUCTOR, 'Ishan Teacher');
    receptionist = await mkUser(tenantA, UserRole.RECEPTIONIST, 'Rhea Desk');
    ownerB = await mkUser(tenantB, UserRole.OWNER, 'Bina Owner');
    await prisma.lead.create({ data: { tenantId: tenantB, fullName: 'Other Studio Lead', phone: '9800000001', status: 'NEW', source: 'WALK_IN' } });

    // V2 studio: a batch taught by the instructor (with a fee package), another batch, a class that started 10 min ago
    const br = await prisma.branch.create({ data: { tenantId: tenantA, name: 'Leo Branch', slug: `leo-br-${stamp}`, streetAddress: '1 Road', city: 'Pune', state: 'MH', stateCode: '27', postalCode: '411001', phone: '9800000000', email: `br.${stamp}@example.test` } });
    branchId = br.id;
    const today = new Date(todayInTz('Asia/Kolkata') + 'T00:00:00.000Z'); // studio calendar date, as V2 stores sessionDate
    const b1 = await prisma.classBatch.create({ data: { tenantId: tenantA, branchId, instructorId: instructor.id, name: 'Leo Morning Batch', status: 'ACTIVE', startDate: today, capacity: 10, batchModelVersion: 2 } });
    const b2 = await prisma.classBatch.create({ data: { tenantId: tenantA, branchId, name: 'Leo Evening Batch', status: 'ACTIVE', startDate: today, batchModelVersion: 2 } });
    batchId = b1.id;
    otherBatchId = b2.id;
    await prisma.batchPricingPackage.create({ data: { tenantId: tenantA, batchId, name: 'Monthly', intervalType: 'MONTHLY', durationDays: 30, price: 2500, effectivePrice: 2500 } });
    const start = new Date(Date.now() - 10 * 60_000);
    const s1 = await prisma.classSessionInstance.create({ data: { tenantId: tenantA, branchId, batchId, instructorId: instructor.id, sessionDate: today, startTimestamp: start, endTimestamp: new Date(start.getTime() + 3_600_000), status: 'SCHEDULED' } });
    sessionId = s1.id;
    const st = await prisma.student.create({ data: { tenantId: tenantA, homeBranchId: branchId, fullName: 'Leo Student Kavya', mobilePhone: '+919811100001', emergencyContactName: 'Ma', emergencyContactPhone: '9811100002', emergencyContactRelation: 'mother', status: 'ACTIVE' } });
    studentId = st.id;
  });

  afterAll(async () => {
    await prisma.assistantAction.deleteMany({ where: { tenantId: { in: orgIds } } });
    await prisma.auditLog.deleteMany({ where: { tenantId: { in: orgIds } } });
    await prisma.sessionAttendance.deleteMany({ where: { tenantId: { in: orgIds } } });
    await prisma.batchEnrollment.deleteMany({ where: { tenantId: { in: orgIds } } });
    await prisma.classSessionInstance.deleteMany({ where: { tenantId: { in: orgIds } } });
    await prisma.batchPricingPackage.deleteMany({ where: { tenantId: { in: orgIds } } });
    await prisma.classBatch.deleteMany({ where: { tenantId: { in: orgIds } } });
    await prisma.student.deleteMany({ where: { tenantId: { in: orgIds } } });
    await prisma.lead.deleteMany({ where: { tenantId: { in: orgIds } } });
    await prisma.branch.deleteMany({ where: { tenantId: { in: orgIds } } });
    await prisma.organizationMember.deleteMany({ where: { tenantId: { in: orgIds } } });
    await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  });

  it('offers each role only the tools its console screens allow', async () => {
    const names = async (u: AuthenticatedUser) => {
      const ctx = await buildAssistantCtx(u);
      return [...readToolsFor(ctx), ...actionToolsFor(ctx)].map((t) => t.name);
    };
    const own = await names(owner);
    expect(own).toEqual(expect.arrayContaining(['studio_summary', 'find_students', 'outstanding_fees', 'collections_summary', 'add_enquiry', 'convert_enquiry', 'enroll_in_batch', 'mark_attendance']));
    expect(own).not.toContain('book_class');
    const ins = await names(instructor);
    expect(ins).toEqual(expect.arrayContaining(['list_classes', 'class_attendance', 'mark_attendance', 'list_batches']));
    expect(ins).not.toContain('enroll_in_batch');
    expect(ins).not.toContain('find_students');
    expect(ins).not.toContain('outstanding_fees');
    expect(ins).not.toContain('add_enquiry');
    const desk = await names(receptionist);
    expect(desk).toContain('add_enquiry');
    expect(desk).not.toContain('enroll_in_batch');
    expect(desk).not.toContain('mark_attendance');
    expect(desk).not.toContain('collections_summary');
  });

  it('refuses a tool the role may not use even when called directly', async () => {
    const r = await runTool(await buildAssistantCtx(instructor), 'outstanding_fees', {});
    expect(r.ok).toBe(false);
    const p = await prepareAction(await buildAssistantCtx(instructor), 'add_enquiry', { full_name: 'X Y', phone: '9876543210' });
    expect(p.card).toBeUndefined();
    expect(p.content).toMatch(/^Error:/);
  });

  it('keeps data inside the caller\'s studio', async () => {
    const r = await runTool(await buildAssistantCtx(owner), 'list_enquiries', { search: 'Other Studio' });
    expect(r.ok).toBe(true);
    expect(JSON.parse(r.content).count).toBe(0);
  });

  it('prepares a card, saves only on Confirm, and only once', async () => {
    const ctx = await buildAssistantCtx(owner);
    const prepared = await prepareAction(ctx, 'add_enquiry', { full_name: 'Leo Card Test', phone: '9876501234', interest: 'prenatal' });
    expect(prepared.card?.type).toBe('lead.create');
    expect(await prisma.lead.count({ where: { tenantId: tenantA, fullName: 'Leo Card Test' } })).toBe(0);

    // another user (even an owner of another studio) cannot run it
    const stolen = await executeAction(await buildAssistantCtx(ownerB), prepared.card!.id, deps);
    expect(stolen.status).toBe('error');
    expect(await prisma.lead.count({ where: { tenantId: tenantA, fullName: 'Leo Card Test' } })).toBe(0);

    const done = await executeAction(ctx, prepared.card!.id, deps);
    expect(done).toMatchObject({ status: 'completed' });
    const again = await executeAction(ctx, prepared.card!.id, deps);
    expect(again).toMatchObject({ status: 'completed', duplicate: true });
    expect(await prisma.lead.count({ where: { tenantId: tenantA, fullName: 'Leo Card Test' } })).toBe(1);
  });

  it('does not run cancelled or expired cards', async () => {
    const ctx = await buildAssistantCtx(owner);
    const a = await prepareAction(ctx, 'add_enquiry', { full_name: 'Leo Cancelled', phone: '9876501235' });
    await cancelAction(ctx, a.card!.id);
    expect((await executeAction(ctx, a.card!.id, deps)).status).toBe('error');

    const b = await prepareAction(ctx, 'update_enquiry', { enquiry: 'Leo Card Test', status: 'CONTACTED' });
    expect(b.card).toBeDefined();
    await prisma.assistantAction.update({ where: { id: b.card!.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await executeAction(ctx, b.card!.id, deps)).toMatchObject({ status: 'error', message: expect.stringMatching(/expired/i) });
    expect(await prisma.lead.count({ where: { tenantId: tenantA, fullName: 'Leo Cancelled' } })).toBe(0);
  });

  it('asks for details instead of guessing', async () => {
    const r = await prepareAction(await buildAssistantCtx(owner), 'update_enquiry', { enquiry: 'Nobody Matches This' , status: 'LOST' });
    expect(r.card).toBeUndefined();
    expect(JSON.parse(r.content).status).toBe('needs_details');
  });

  it('opens only pages the role can open', async () => {
    const ins = await buildAssistantCtx(instructor);
    expect(pageAllowed(ins, '/billing')).toBe(false);
    expect(pageAllowed(ins, '/instructor')).toBe(true);
    expect(openPageCommand(await buildAssistantCtx(owner), 'students kholo')?.page.route).toBe('/students');
    expect(openPageCommand(await buildAssistantCtx(owner), 'how many students joined this month?')).toBeNull();
  });

  it('enrolls in a batch on Confirm (V2) and shows the student in the batch', async () => {
    const ctx = await buildAssistantCtx(owner);
    const p = await prepareAction(ctx, 'enroll_in_batch', { student: 'Leo Student Kavya', batch: 'Leo Morning Batch' });
    expect(p.card?.type).toBe('batch.enroll');
    expect(p.card?.lines.find((l) => l.label === 'Fee package')?.value).toMatch(/Monthly/);
    expect(await prisma.batchEnrollment.count({ where: { tenantId: tenantA, studentId } })).toBe(0);
    expect(await executeAction(ctx, p.card!.id, deps)).toMatchObject({ status: 'completed' });
    const e = await prisma.batchEnrollment.findFirstOrThrow({ where: { tenantId: tenantA, studentId, batchId } });
    expect(e.startDate?.toISOString()).toMatch(/T00:00:00\.000Z$/);
    const again = await prepareAction(ctx, 'enroll_in_batch', { student: 'Kavya', batch: 'Leo Morning Batch' });
    expect(JSON.parse(again.content)).toMatchObject({ status: 'needs_details', message: expect.stringMatching(/already enrolled/) });
    const roster = JSON.parse((await runTool(ctx, 'batch_students', { batch: 'Leo Morning Batch' })).content);
    expect(roster.students.map((x: { name: string }) => x.name)).toEqual(['Leo Student Kavya']);
  });

  it('marks attendance for a started class and reports it on the sheet', async () => {
    const ctx = await buildAssistantCtx(instructor);
    const before = JSON.parse((await runTool(ctx, 'class_attendance', { class_id: sessionId })).content);
    expect(before.summary).toMatchObject({ expected: 1, notMarked: 1 });
    const p = await prepareAction(ctx, 'mark_attendance', { class_id: sessionId, status: 'PRESENT', everyone_else: true });
    expect(p.card?.type).toBe('session.attendance');
    expect(await executeAction(ctx, p.card!.id, deps)).toMatchObject({ status: 'completed' });
    const after = JSON.parse((await runTool(ctx, 'class_attendance', { class_id: sessionId })).content);
    expect(after.summary).toMatchObject({ present: 1, notMarked: 0 });
    const t = todayInTz('Asia/Kolkata');
    const classes = JSON.parse((await runTool(ctx, 'list_classes', { from: addDays(t, -1), to: t })).content);
    expect(classes.classes.find((c: { id: string }) => c.id === sessionId)).toMatchObject({ studentsExpected: 1, present: 1 });
  });

  it("shows a teacher only their own batches, without fees", async () => {
    const r = JSON.parse((await runTool(await buildAssistantCtx(instructor), 'list_batches', {})).content);
    expect(r.batches.map((b: { name: string }) => b.name)).toEqual(['Leo Morning Batch']);
    expect(r.batches[0].fees).toBeUndefined();
    const own = JSON.parse((await runTool(await buildAssistantCtx(owner), 'list_batches', {})).content);
    expect(own.batches.map((b: { name: string }) => b.name)).toEqual(expect.arrayContaining(['Leo Morning Batch', 'Leo Evening Batch']));
    expect(own.batches.find((b: { id: string }) => b.id === batchId).fees[0]).toMatchObject({ package: 'Monthly', price: 2500 });
    expect(otherBatchId).toBeTruthy();
  });

  it('sends only the tools a question needs', async () => {
    const ctx = await buildAssistantCtx(owner);
    const names = (q: string) => toolsForQuestion(ctx, [{ role: 'user', content: q }]).map((t) => t.name);
    expect(names('kiski fees baaki hai?')).toEqual(expect.arrayContaining(['outstanding_fees']));
    expect(names('kiski fees baaki hai?')).not.toContain('add_enquiry');
    expect(names('aaj ki class me attendance')).toEqual(expect.arrayContaining(['list_classes', 'mark_attendance']));
    expect(names('hello')).toContain('studio_summary'); // nothing matched: all tools
  });

  it('strips copied app notes and spots fake card claims', () => {
    expect(stripAppNotesServer('Done. [App note: card abc executed]')).toBe('Done.');
    expect(claimsCard('Card is ready, please press Confirm.')).toBe(true);
    expect(claimsCard('Which phone number should I use?')).toBe(false);
  });

  it('picks Groq when only GROQ_API_KEY is set', () => {
    const keep = { ...process.env };
    try {
      for (const k of ['AI_PROVIDER', 'AI_BASE_URL', 'AI_ENDPOINT_URL', 'AI_MODEL', 'ANTHROPIC_API_KEY', 'AI_API_KEY']) delete process.env[k];
      process.env.GROQ_API_KEY = 'gsk_test_only';
      const p = envProvider();
      expect(p).toMatchObject({ preset: 'groq', kind: 'openai', baseUrl: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-120b' });
      delete process.env.GROQ_API_KEY;
      process.env.ANTHROPIC_API_KEY = 'sk-ant-test-only';
      expect(envProvider()).toMatchObject({ kind: 'anthropic', toolMode: 'native' });
      delete process.env.ANTHROPIC_API_KEY;
      expect(envProvider()).toBeNull();
    } finally {
      process.env = keep;
    }
  });
});
