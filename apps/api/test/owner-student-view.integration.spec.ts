import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@yogaos/database';
import { CryptoService } from '../src/common/services/crypto.service.js';
import { OwnerViewGuard } from '../src/common/guards/owner-view.guard.js';
import { ChatsService } from '../src/modules/chats/chats.service.js';
import { StudentPortalService } from '../src/modules/students/student-portal.service.js';

/** The owner opens a student's own dashboard: everything is readable, nothing can be changed, and it ends with the owner's login. */
describe('Owner view of a student dashboard', () => {
  const crypto = new CryptoService();
  const portal = new StudentPortalService(crypto, null as any, null as any, null as any);
  const guard = new OwnerViewGuard();
  const stamp = `${Date.now()}`;
  let tenantId = '', ownerId = '', sessionId = '', studentId = '', traineeId = '';

  const call = (method: string, url: string, token: string, scheme = 'Bearer') =>
    guard.canActivate({ getType: () => 'http', switchToHttp: () => ({ getRequest: () => ({ method, url, headers: { authorization: `${scheme} ${token}` } }) }) } as any);
  const signIn = async (userId: string, portalName: 'MANAGEMENT' | 'ACADEMY' = 'MANAGEMENT') =>
    (await prisma.session.create({ data: { userId, portal: portalName, tokenHash: crypto.hashToken(`${Math.random()}`), expiresAt: new Date(Date.now() + 3600_000) } as any })).id;

  beforeAll(async () => {
    tenantId = (await prisma.organization.create({ data: { name: `View ${stamp}`, slug: `view-${stamp}`, timezone: 'Asia/Kolkata' } })).id;
    const branchId = (await prisma.branch.create({ data: { tenantId, name: 'B', slug: `view-b-${stamp}`, streetAddress: '1', city: 'Pune', state: 'MH', stateCode: '27', postalCode: '411001', phone: '9800000003', email: `vb.${stamp}@example.test` } })).id;
    ownerId = (await prisma.user.create({ data: { email: `view.${stamp}@owner.test`, fullName: 'Owner', isEmailVerified: true } })).id;
    await prisma.organizationMember.create({ data: { tenantId, userId: ownerId, role: 'OWNER', status: 'ACTIVE', allBranches: true } });
    sessionId = await signIn(ownerId);
    const add = async (fullName: string, n: string) => (await prisma.student.create({ data: { tenantId, homeBranchId: branchId, fullName, mobilePhone: `+91${n}${stamp.slice(-8)}`, status: 'ACTIVE', emergencyContactName: 'P', emergencyContactRelation: 'P', emergencyContactPhone: '+919900000002' } })).id;
    // Neither student has a password.
    studentId = await add('Riya View', '95');
    traineeId = await add('Tara Trainee', '96');
    await prisma.studentActivity.create({ data: { tenantId, studentId: traineeId, activityType: 'YTTC_TRAINEE', title: 'Trainee' } });
  });

  afterAll(async () => {
    await prisma.studentPortalSession.deleteMany({ where: { tenantId } });
    await prisma.session.deleteMany({ where: { userId: ownerId } });
    await prisma.studentActivity.deleteMany({ where: { tenantId } });
    await prisma.student.deleteMany({ where: { tenantId } });
    await prisma.organizationMember.deleteMany({ where: { tenantId } });
    await prisma.branch.deleteMany({ where: { tenantId } });
    await prisma.organization.deleteMany({ where: { id: tenantId } });
    await prisma.user.deleteMany({ where: { id: ownerId } });
  });

  it('opens the same dashboard the student gets, for regular students and YTTC trainees', async () => {
    const { view } = await portal.openOwnerView(tenantId, studentId, sessionId);
    expect(view.academyJourney).toBe('student');
    expect((await portal.getDashboard(view.token)).student.id).toBe(studentId);
    expect((await portal.getBillingHistory(view.token, 1)).invoices).toEqual([]);
    const trainee = (await portal.openOwnerView(tenantId, traineeId, sessionId)).view;
    expect(trainee.academyJourney).toBe('training');
    expect((await portal.getDashboard(trainee.token)).student.id).toBe(traineeId);
  });

  it('refuses every change, but not reading or leaving', async () => {
    const { view } = await portal.openOwnerView(tenantId, studentId, sessionId);
    for (const [method, url] of [['POST', '/v1/institute/shop/student/orders'], ['PATCH', '/v1/public/student-portal/profile'], ['PUT', '/v1/public/student-portal/profile/photo'], ['POST', '/v1/public/student-portal/set-pin'], ['POST', '/v1/chats/rooms/x/messages'], ['DELETE', '/v1/chats/rooms/x/messages/y'], ['POST', '/v1/chats/rooms/x/messages?x=/chats/ticket']] as const)
      await expect(call(method, url, view.token), url).rejects.toThrow(/viewing this dashboard as the studio owner/);
    await expect(call('POST', '/v1/public/student-portal/book', view.token, 'bearer')).rejects.toThrow(/studio owner/);
    expect(await call('GET', '/v1/public/student-portal/dashboard', view.token)).toBe(true);
    expect(await call('POST', '/v1/public/student-portal/logout', view.token)).toBe(true);
  });

  it('leaves the student’s own login able to make changes', async () => {
    const token = `st_own_${stamp}`;
    await prisma.studentPortalSession.create({ data: { studentId, tenantId, tokenHash: crypto.hashToken(token), expiresAt: new Date(Date.now() + 3600_000) } });
    expect(await call('POST', '/v1/public/student-portal/book', token)).toBe(true);
    expect(await call('POST', '/v1/students', 'staff-token')).toBe(true);
  });

  it('keeps the photo a student adds for that student only, and refuses files that are not photos', async () => {
    const mine = new StudentPortalService(crypto, null as any, { log: async () => {} } as any, null as any) as any;
    mine.audit = { log: async () => {} };
    const token = `st_photo_${stamp}`, other = `st_photo_other_${stamp}`;
    for (const [id, raw] of [[studentId, token], [traineeId, other]] as const) await prisma.studentPortalSession.create({ data: { studentId: id, tenantId, tokenHash: crypto.hashToken(raw), expiresAt: new Date(Date.now() + 3600_000) } });
    const jpg = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64')}`;
    expect((await mine.getSelfProfile(token)).photo).toBeNull();
    await mine.setProfilePhoto(token, jpg);
    expect(await mine.getSelfProfile(token)).toMatchObject({ fullName: 'Riya View', photo: jpg });
    expect((await mine.getSelfProfile(other)).photo).toBeNull();
    await expect(mine.setProfilePhoto(token, `data:image/png;base64,${Buffer.from('<svg onload=alert(1)>').toString('base64')}`)).rejects.toThrow(/JPG, PNG or WebP/);
    await expect(mine.setProfilePhoto(token, `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(1024 * 1024)]).toString('base64')}`)).rejects.toThrow(/larger than 1 MB/);
    await expect(mine.setProfilePhoto(undefined, jpg)).rejects.toThrow(/token is required/);
    await mine.setProfilePhoto(token, null);
    expect((await mine.getSelfProfile(token)).photo).toBeNull();
  });

  it('does not show the student as online in chats', async () => {
    const chats = new ChatsService(crypto, ...([] as any[]) as any[]) as any;
    let touched = 0;
    chats.crypto = crypto;
    chats.touchPresence = async () => { touched++; };
    const { view } = await portal.openOwnerView(tenantId, studentId, sessionId);
    expect((await chats.resolveActor(`Bearer ${view.token}`)).actorId).toBe(studentId);
    expect(touched).toBe(0);
  });

  it('ends when the owner signs out or stops being the owner', async () => {
    const own = await signIn(ownerId);
    const { view } = await portal.openOwnerView(tenantId, studentId, own);
    await prisma.organizationMember.updateMany({ where: { tenantId, userId: ownerId }, data: { role: 'MANAGER' } });
    await expect(portal.getDashboard(view.token)).rejects.toThrow(/owner view has ended/);
    await prisma.organizationMember.updateMany({ where: { tenantId, userId: ownerId }, data: { role: 'OWNER' } });
    expect((await portal.getDashboard(view.token)).student.id).toBe(studentId);
    await prisma.session.update({ where: { id: own }, data: { revokedAt: new Date() } });
    await expect(portal.getDashboard(view.token)).rejects.toThrow(/owner view has ended/);
  });

  it('refuses students of another studio and inactive students', async () => {
    await expect(portal.openOwnerView('00000000-0000-0000-0000-000000000000', studentId, sessionId)).rejects.toThrow(/not found/);
    await prisma.student.update({ where: { id: studentId }, data: { status: 'SUSPENDED' } });
    await expect(portal.openOwnerView(tenantId, studentId, sessionId)).rejects.toThrow(/not active/);
    await prisma.student.update({ where: { id: studentId }, data: { status: 'ACTIVE' } });
  });
});
