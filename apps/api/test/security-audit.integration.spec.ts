import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { prisma } from '@yogaos/database';
import { CreateMediaAssetSchema, UpdateBatchSchema } from '@yogaos/contracts';
import { CryptoService } from '../src/common/services/crypto.service.js';
import { AuditService } from '../src/common/services/audit.service.js';
import { createLinkTicket, LINK_TICKET_TTL_MS, readLinkTicket } from '../src/common/security/link-ticket.js';
import { tenantContext } from '../src/common/context/tenant-context.js';
import { ChatsService, isAllowedChatMime } from '../src/modules/chats/chats.service.js';
import { LoginHardeningService } from '../src/modules/auth/login-hardening.service.js';
import { EphemeralAuthStoreService } from '../src/modules/auth/ephemeral-auth-store.service.js';
import { UnifiedAuthService } from '../src/modules/auth/unified-auth.service.js';
import { StudentPortalService } from '../src/modules/students/student-portal.service.js';
import { EngagementService } from '../src/modules/engagement/engagement.service.js';
import { FinanceService } from '../src/modules/finance/finance.service.js';
import { MediaService } from '../src/modules/media/media.service.js';
import { RemindersService } from '../src/modules/reminders/reminders.service.js';

const crypto = new CryptoService(), audit = new AuditService(), chats = new ChatsService(crypto), store = new EphemeralAuthStoreService();
const login = () => new UnifiedAuthService(crypto, audit, new LoginHardeningService(null), store);
const tag = randomUUID().slice(0, 8), phone = `9${String(Date.now()).slice(-9)}`;
let tenantId: string, otherTenantId: string, branchA: string, branchB: string, userId: string, studentA: string, studentB: string, foreignStudent: string;

const org = (n: string) => prisma.organization.create({ data: { name: `Sec ${n} ${tag}`, slug: `sec-${n}-${tag}`, currency: 'INR', timezone: 'Asia/Kolkata' } });
const branch = (t: string, n: string) => prisma.branch.create({ data: { tenantId: t, name: n, slug: `${n}-${tag}`, streetAddress: '1', city: 'Mumbai', state: 'Maharashtra', stateCode: '27', postalCode: '400001', phone: '+919000000000', email: `${n}-${tag}@sec.test` } });
const student = (t: string, b: string, n: string, extra = {}) => prisma.student.create({ data: { tenantId: t, homeBranchId: b, fullName: n, mobilePhone: `+91${phone}`, status: 'ACTIVE', emergencyContactName: 'P', emergencyContactRelation: 'P', emergencyContactPhone: '+919900000001', ...extra } });
const session = async (portal: string) => {
  const token = crypto.generateRandomToken();
  const row = await prisma.session.create({ data: { userId, portal, tokenHash: crypto.hashToken(token), activeTenantId: tenantId, ipAddress: '10.9.9.9', expiresAt: new Date(Date.now() + 3600_000) } });
  return { token, id: row.id };
};

describe('Security audit fixes', () => {
  beforeAll(async () => {
    [tenantId, otherTenantId] = (await Promise.all([org('a'), org('b')])).map((o) => o.id) as [string, string];
    const [a, b, c] = await Promise.all([branch(tenantId, 'sec-one'), branch(tenantId, 'sec-two'), branch(otherTenantId, 'sec-far')]);
    branchA = a.id; branchB = b.id;
    const pin = await crypto.hashPassword('4821');
    studentA = (await student(tenantId, branchA, 'Asha', { portalPinHash: pin, email: `asha-${tag}@sec.test` })).id;
    studentB = (await student(tenantId, branchB, 'Bina', { mobilePhone: '+918000000001' })).id;
    foreignStudent = (await student(otherTenantId, c.id, 'Chitra', { portalPinHash: await crypto.hashPassword('7777') })).id;
    userId = (await prisma.user.create({ data: { email: `owner-${tag}@sec.test`, fullName: 'Owner', isEmailVerified: true, credentials: { create: { type: 'PASSWORD', secretHash: await crypto.hashPassword('Right@Pass1') } } } })).id;
    await prisma.organizationMember.create({ data: { tenantId, userId, role: 'OWNER', status: 'ACTIVE' } });
    await prisma.paymentTransaction.createMany({ data: [[branchA, studentA, 100], [branchB, studentB, 900]].map(([b2, s, amount]) => ({ tenantId, branchId: b2 as string, studentId: s as string, amount: amount as number, currency: 'INR', paymentMode: 'CASH' as const, status: 'COMPLETED' as const, paidAt: new Date() })) });
    await prisma.instituteExpense.create({ data: { tenantId, title: 'Rent', category: 'Rent', amountMinor: 5000, expenseDate: '2026-12-01' } as never }).catch(() => undefined);
  });
  afterAll(async () => {
    await store.onModuleDestroy();
    const t = { tenantId: { in: [tenantId, otherTenantId] } };
    await prisma.auditLog.deleteMany({ where: { OR: [t, { userId }] } });
    await prisma.reminderDeliveryLog.deleteMany({ where: t });
    await prisma.reminder.deleteMany({ where: t });
    await prisma.mediaAsset.deleteMany({ where: t });
    await prisma.paymentTransaction.deleteMany({ where: t });
    await prisma.instituteExpense.deleteMany({ where: t });
    await prisma.studentPortalSession.deleteMany({ where: t });
    await prisma.student.deleteMany({ where: t });
    await prisma.organizationMember.deleteMany({ where: t });
    await prisma.session.deleteMany({ where: { userId } });
    await prisma.userCredential.deleteMany({ where: { userId } });
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.branch.deleteMany({ where: t });
    await prisma.organization.deleteMany({ where: { id: { in: [tenantId, otherTenantId] } } });
  });

  it('opens the staff side of chat only with a Management login', async () => {
    const academy = await session('ACADEMY'), staff = await session('MANAGEMENT');
    await expect(chats.resolveActor(`Bearer ${academy.token}`, tenantId)).rejects.toThrow('Invalid or expired');
    expect((await chats.resolveActor(`Bearer ${staff.token}`, tenantId)).staffRole).toBe('OWNER');
  });

  it('never accepts a login token in an address, and a ticket ends with its login', async () => {
    const s = await session('MANAGEMENT');
    await expect(chats.resolveActor(undefined, tenantId, s.token)).rejects.toThrow('Sign in required');
    const { ticket } = chats.linkTicket(await chats.resolveActor(`Bearer ${s.token}`, tenantId));
    expect((await chats.resolveActor(undefined, otherTenantId, ticket)).tenantId).toBe(tenantId);
    await prisma.session.update({ where: { id: s.id }, data: { revokedAt: new Date() } });
    await expect(chats.resolveActor(undefined, undefined, ticket)).rejects.toThrow('Invalid or expired');
  });

  it('refuses changed and old tickets', () => {
    const t = createLinkTicket({ kind: 'STAFF', sessionId: 's1', tenantId: 't1' });
    expect(readLinkTicket(t)).toEqual({ kind: 'STAFF', sessionId: 's1', tenantId: 't1' });
    const forged = `ct_${Buffer.from(JSON.stringify(['STAFF', 's2', 't1', Date.now() + 1e9])).toString('base64url')}.${t.split('.')[1]}`;
    expect(readLinkTicket(forged)).toBeNull();
    expect(readLinkTicket(t, Date.now() + LINK_TICKET_TTL_MS + 1)).toBeNull();
    for (const bad of [undefined, '', 'ct_', 'ct_a.b', `${t}.x`]) expect(readLinkTicket(bad)).toBeNull();
  });

  it('refuses chat files that can run scripts', () => {
    for (const m of ['image/svg+xml', 'text/html', 'application/xhtml+xml', 'audio/x\r\nset-cookie: a=b']) expect(isAllowedChatMime(m), m).toBe(false);
    for (const m of ['image/png', 'audio/webm;codecs=opus', 'video/mp4', 'application/pdf']) expect(isAllowedChatMime(m), m).toBe(true);
  });

  it('locks a student PIN on the main login although every try comes from a new address', async () => {
    const auth = login(), email = `asha-${tag}@sec.test`;
    for (let i = 0; i < 15; i++) await expect(auth.unifiedLogin({ email, password: `10${i + 10}` } as never, { ip: `10.0.0.${i}` })).rejects.toThrow('Invalid');
    await expect(auth.unifiedLogin({ email, password: '4821' } as never, { ip: '10.0.1.1' })).rejects.toThrow('Too many');
    // The same student through the mobile number is a second way in, and is locked too.
    await expect(auth.unifiedLogin({ email: phone, password: '4821' } as never, { ip: '10.0.1.2' })).rejects.toThrow();
  }, 60_000);

  it('stops password guessing from many addresses, but not the owner on a known address', async () => {
    const auth = login(), email = `owner-${tag}@sec.test`;
    await session('MANAGEMENT');
    for (let i = 0; i < 15; i++) await expect(auth.unifiedLogin({ email, password: `wrong-${i}` } as never, { ip: `10.1.0.${i}` })).rejects.toThrow('Invalid');
    await expect(auth.unifiedLogin({ email, password: 'Right@Pass1' } as never, { ip: '10.1.1.1' })).rejects.toThrow('Too many');
    expect(await auth.unifiedLogin({ email, password: 'Right@Pass1' } as never, { ip: '10.9.9.9' })).toMatchObject({ status: 'AUTHENTICATED' });
  }, 60_000);

  it('does not tell a stranger whether a mobile number is registered, or where', async () => {
    const portal = new StudentPortalService(crypto, null as never, null as never, null as never, audit);
    const say = (mobilePhone: string, pinOrPassword: string) => portal.loginWithPin({ mobilePhone, pinOrPassword }).then((r) => r, (e: Error) => e.message);
    const unknown = await say('9111111111', '0000');
    expect(await say(phone, '0000')).toBe(unknown); // two studios have this number
    expect(await say('8000000001', '0000')).toBe(unknown); // registered, no PIN
    expect(await say(phone, '4821')).toMatchObject({ requiresStudioSelection: false, student: { id: studentA } });
    // The same PIN in both studios: now the person may choose, and the choice works.
    await prisma.student.update({ where: { id: foreignStudent }, data: { portalPinHash: await crypto.hashPassword('4821') } });
    const choice = await portal.loginWithPin({ mobilePhone: phone, pinOrPassword: '4821' });
    expect(choice.studios?.map((s) => s.slug).sort()).toEqual([`sec-a-${tag}`, `sec-b-${tag}`]);
    expect((await portal.loginWithPin({ mobilePhone: phone, pinOrPassword: '4821', studioSlug: `sec-b-${tag}` })).student?.id).toBe(foreignStudent);
  }, 30_000);

  it('keeps staff of one branch away from the other branch', async () => {
    const scope = { allBranches: false, allowedBranchIds: [branchA] }, engagement = new EngagementService(audit);
    await expect(engagement.assertStaffMaySee(tenantId, studentB, scope)).rejects.toThrow('unassigned branch');
    await expect(engagement.assertStaffMaySee(tenantId, foreignStudent, { allBranches: true, allowedBranchIds: [] })).rejects.toThrow('not found');
    await expect(engagement.assertStaffMaySee(tenantId, studentA, scope)).resolves.toBeUndefined();

    const finance = new FinanceService(audit, { feesDue: async () => ({ rows: [] }) } as never);
    const as = <T>(fn: () => Promise<T>) => tenantContext.run({ tenantId, userId, branchScope: scope } as never, fn);
    const seen = await as(() => finance.getDashboard(tenantId, {}));
    expect(seen.recentTransactions.map((x) => Number(x.amount))).toEqual([100]);
    expect(seen.totals.grossCollections).toBe(100);
    await expect(as(() => finance.getDashboard(tenantId, { branchId: branchB }))).rejects.toThrow('outside your branch');
    await expect(as(() => finance.recordOfflinePayment(tenantId, userId, { studentId: studentB, amount: 5, paymentMode: 'CASH', idempotencyKey: randomUUID() } as never))).rejects.toThrow('unassigned branch');
  });

  it('refuses a reminder for a person of another studio, even with a name given', async () => {
    const reminders = new RemindersService(), me = { id: userId, activeTenantId: tenantId, activeRole: 'OWNER' } as never;
    const make = (recipientActorId: string) => reminders.create(me, { title: 'Hello', dueAt: new Date(Date.now() + 1e6).toISOString(), recipientActorType: 'STUDENT', recipientActorId, recipientName: 'Someone' } as never);
    await expect(make(foreignStudent)).rejects.toThrow('not found');
    expect((await make(studentA)).recipientName).toBe('Asha');
  });

  it('refuses a media entry that points at a file of another studio', async () => {
    const media = new MediaService(audit), file = `studios/${otherTenantId}/documents/${randomUUID()}.pdf`;
    const add = (t: string, storageKey: string) => media.createMedia(t, CreateMediaAssetSchema.parse({ title: 'Notes', mediaType: 'DOCUMENT', fileName: 'n.pdf', fileSize: 10, mimeType: 'application/pdf', url: '/n.pdf', storageKey }), userId);
    await add(otherTenantId, file);
    await expect(add(tenantId, `studios/${tenantId}/documents/${file.split('/').pop()}`)).rejects.toThrow('another studio');
  });

  it('refuses links that run code', () => {
    for (const ok of ['', ' https://meet.google.com/abc ']) expect(UpdateBatchSchema.safeParse({ meetingUrl: ok }).success).toBe(true);
    expect(UpdateBatchSchema.safeParse({ meetingUrl: 'javascript:alert(1)' }).success).toBe(false);
    const media = { title: 'Pose', mediaType: 'IMAGE', fileName: 'a.png', fileSize: 1, mimeType: 'image/png', storageKey: 'k' };
    expect(CreateMediaAssetSchema.safeParse({ ...media, url: 'javascript:alert(1)' }).success).toBe(false);
    expect(CreateMediaAssetSchema.safeParse({ ...media, url: 'http://localhost:4000/v1/media/files/a.png' }).success).toBe(true);
  });
});
