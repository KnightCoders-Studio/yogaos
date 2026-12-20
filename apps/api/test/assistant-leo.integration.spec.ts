import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, UserRole, MemberStatus } from '@yogaos/database';
import { AuditService } from '../src/common/services/audit.service.js';
import { LeadsService } from '../src/modules/leads/leads.service.js';
import { BookingsService } from '../src/modules/bookings/bookings.service.js';
import type { AuthenticatedUser } from '../src/common/decorators/current-user.decorator.js';
import { buildAssistantCtx } from '../src/modules/assistant/context.js';
import { readToolsFor, runTool } from '../src/modules/assistant/tools.js';
import { actionToolsFor, cancelAction, executeAction, prepareAction } from '../src/modules/assistant/actions.js';
import { openPageCommand, pageAllowed } from '../src/modules/assistant/pages.js';
import { claimsCard, stripAppNotesServer } from '../src/modules/assistant/chat.js';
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
  const deps = { leads: new LeadsService(new AuditService()), bookings: new BookingsService(new AuditService()) };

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
      effectivePermissions: role === 'RECEPTIONIST' ? (['booking:create', 'student:create'] as never) : [],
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
  });

  afterAll(async () => {
    await prisma.assistantAction.deleteMany({ where: { tenantId: { in: orgIds } } });
    await prisma.auditLog.deleteMany({ where: { tenantId: { in: orgIds } } });
    await prisma.lead.deleteMany({ where: { tenantId: { in: orgIds } } });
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
    expect(own).toEqual(expect.arrayContaining(['studio_summary', 'find_students', 'outstanding_fees', 'collections_summary', 'add_enquiry', 'book_class']));
    const ins = await names(instructor);
    expect(ins).toEqual(expect.arrayContaining(['list_classes', 'class_roster', 'book_class']));
    expect(ins).not.toContain('find_students');
    expect(ins).not.toContain('outstanding_fees');
    expect(ins).not.toContain('add_enquiry');
    const desk = await names(receptionist);
    expect(desk).toContain('add_enquiry');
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
