import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import { prisma } from '@yogaos/database';
import { CreateStudioRequestSchema, type StudioLogin } from '@yogaos/contracts';
import { AuthGuard } from '../src/common/guards/auth.guard.js';
import { AuditService } from '../src/common/services/audit.service.js';
import { CryptoService } from '../src/common/services/crypto.service.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { EphemeralAuthStoreService } from '../src/modules/auth/ephemeral-auth-store.service.js';
import { LoginHardeningService } from '../src/modules/auth/login-hardening.service.js';
import { UnifiedAuthService } from '../src/modules/auth/unified-auth.service.js';
import { SuperadminGuard } from '../src/modules/organizations/superadmin.controller.js';
import { generatePassword, SuperadminService } from '../src/modules/organizations/superadmin.service.js';

const run = Date.now().toString(36), slug = `sa-${run}`;
const crypto = new CryptoService(), audit = new AuditService();
const service = new SuperadminService(crypto, audit), auth = new AuthService(crypto, audit), guard = new AuthGuard(crypto);
const signIn = new UnifiedAuthService(crypto, audit, new LoginHardeningService(), new EphemeralAuthStoreService());
const enter = (email: string, password: string) => signIn.unifiedLogin({ email, password, currentApp: 'MANAGEMENT' }, { ip: `test-${run}` }) as Promise<any>;

/** The same two guards the superadmin routes use; other routes only have the first. */
const open = async (token: string, url: string, method = 'GET') => {
  const request: any = { url, method, headers: { authorization: `Bearer ${token}` } };
  const context = { switchToHttp: () => ({ getRequest: () => request }) } as ExecutionContext;
  await guard.canActivate(context);
  if (url.startsWith('/v1/superadmin')) new SuperadminGuard().canActivate(context);
  return request.user;
};

let adminId = '', adminToken = '', studioId = '', ownerId = '', ownerToken = '', first: StudioLogin;
const actor = () => ({ userId: adminId });

describe('superadmin', () => {
  beforeAll(async () => {
    const admin = await prisma.user.create({ data: { email: `admin-${run}@example.test`, fullName: 'Admin', isSuperAdmin: true, credentials: { create: { type: 'PASSWORD', secretHash: await crypto.hashPassword('Admin-pass-1') } } } });
    adminId = admin.id;
  });
  afterAll(async () => {
    const users = await prisma.user.findMany({ where: { OR: [{ id: adminId }, { email: { endsWith: `${slug}.local` } }] }, select: { id: true } });
    const ids = users.map((u) => u.id);
    await prisma.auditLog.deleteMany({ where: { OR: [{ userId: { in: ids } }, ...(studioId ? [{ tenantId: studioId }] : [])] } });
    await prisma.studentPortalSession.deleteMany({ where: { tenantId: studioId } });
    await prisma.student.deleteMany({ where: { tenantId: studioId } });
    await prisma.branch.deleteMany({ where: { tenantId: studioId } });
    await prisma.instituteProductCategory.deleteMany({ where: { tenantId: studioId } });
    await prisma.organization.deleteMany({ where: { slug } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  });

  it('signs in without a studio and reaches only the superadmin page', async () => {
    const res = await enter(`admin-${run}@example.test`, 'Admin-pass-1');
    expect(res).toMatchObject({ status: 'AUTHENTICATED', targetPath: '/superadmin', activeTenantId: null });
    adminToken = res.token;
    expect((await open(adminToken, '/v1/superadmin/studios')).isSuperAdmin).toBe(true);
    await expect(open(adminToken, '/v1/students')).rejects.toThrow('staff membership');
  });

  it('opens a studio with a login that works only for that studio', async () => {
    first = await service.createStudio(CreateStudioRequestSchema.parse({ name: 'SA Yoga', slug, ownerName: 'Asha', ownerEmail: '' }), actor());
    expect(first.loginId).toBe(`owner@${slug}.local`);
    const res = await enter(first.loginId, first.password);
    expect(res).toMatchObject({ status: 'AUTHENTICATED', role: 'OWNER', targetPath: '/dashboard' });
    expect(res.memberships).toHaveLength(1);
    studioId = res.activeTenantId; ownerId = res.user.id; ownerToken = res.token;
    expect((await open(ownerToken, '/v1/students')).activeTenantId).toBe(studioId);
    await expect(open(ownerToken, '/v1/superadmin/studios')).rejects.toThrow('Only the superadmin');
    const row = (await service.listStudios()).find((s) => s.id === studioId);
    expect(row).toMatchObject({ slug, suspended: false, owners: [{ id: ownerId, email: first.loginId }] });
    expect(JSON.stringify(row)).not.toMatch(/secretHash|password/i);
  });

  it('refuses a used web address or email, and owners who sign themselves up', async () => {
    await expect(service.createStudio({ name: 'Copy', slug, ownerName: 'B' }, actor())).rejects.toThrow('already used');
    await expect(service.createStudio({ name: 'Copy', slug: `${slug}-2`, ownerName: 'B', ownerEmail: first.loginId }, actor())).rejects.toThrow('already has an account');
    expect(await prisma.organization.count({ where: { slug: `${slug}-2` } })).toBe(0);
    await expect(auth.register({ portal: 'MANAGEMENT', email: `new-${run}@example.test`, password: 'Password1', fullName: 'New' })).rejects.toThrow('superadmin');
  });

  it('suspends the studio for staff and students, and brings it back', async () => {
    const branch = await prisma.branch.create({ data: { tenantId: studioId, name: 'Main', slug: 'main', streetAddress: '1 Road', city: 'Pune', state: 'Maharashtra', stateCode: '27', postalCode: '411001', phone: '+919876543210', email: 'main@example.test' } });
    const student = await prisma.student.create({ data: { tenantId: studioId, homeBranchId: branch.id, fullName: 'Stu', emergencyContactName: 'Test', emergencyContactPhone: '+919876543210', emergencyContactRelation: 'Friend', email: `stu-${run}@example.test`, mobilePhone: `8${Date.now().toString().slice(-9)}`, portalPinHash: await crypto.hashPassword('Student-1') } });
    const studentIn = () => enter(student.email!, 'Student-1');
    expect((await studentIn()).role).toBe('STUDENT');

    await service.setSuspended(studioId, true, actor());
    expect((await service.listStudios()).find((s) => s.id === studioId)?.suspended).toBe(true);
    await expect(open(ownerToken, '/v1/students')).rejects.toThrow();
    await expect(enter(first.loginId, first.password)).rejects.toThrow('suspended');
    await expect(studentIn()).rejects.toThrow('suspended');
    await expect(enter(first.loginId, 'wrong-password')).rejects.toThrow('Invalid email');
    await expect(auth.login({ portal: 'MANAGEMENT', email: first.loginId, password: first.password }, { ip: `test-${run}` })).rejects.toThrow();

    await service.setSuspended(studioId, false, actor());
    expect((await studentIn()).role).toBe('STUDENT');
    ownerToken = (await enter(first.loginId, first.password)).token;
    expect((await open(ownerToken, '/v1/students')).activeRole).toBe('OWNER');
  });

  it('makes a new owner password: the old one and the open sessions stop working', async () => {
    const next = await service.newOwnerPassword(studioId, ownerId, actor());
    expect(next.password).not.toBe(first.password);
    await expect(open(ownerToken, '/v1/students')).rejects.toThrow('Session is invalid');
    await expect(enter(first.loginId, first.password)).rejects.toThrow('Invalid email');
    expect((await enter(next.loginId, next.password)).role).toBe('OWNER');
    await expect(service.newOwnerPassword(studioId, adminId, actor())).rejects.toThrow('not found');
  });

  it('generates strong passwords that are easy to read out', () => {
    const made = Array.from({ length: 200 }, generatePassword);
    expect(new Set(made).size).toBe(200);
    for (const p of made) expect(p).toMatch(/^(?=.*[a-z])(?=.*[2-9])[a-hjkmnp-z2-9]{4}(-[a-hjkmnp-z2-9]{4}){2}$/);
  });
});
