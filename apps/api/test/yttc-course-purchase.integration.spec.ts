import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@yogaos/database';
import { CryptoService } from '../src/common/services/crypto.service.js';
import { AuditService } from '../src/common/services/audit.service.js';
import { InvoicesService } from '../src/modules/billing/invoices.service.js';
import { NumberingService } from '../src/modules/billing/numbering.service.js';
import { TaxSettingsService } from '../src/modules/billing/tax-settings.service.js';
import { CoursePurchaseService } from '../src/modules/institute/course-purchase.service.js';
import { StudentsService } from '../src/modules/students/students.service.js';
import { markYttcTrainee, yttcTraineeIds } from '../src/modules/institute/yttc-trainee.js';

/** A YTTC trainee sees the studio's YTTC courses, buys one, and the owner confirms the payment to enroll them. */
describe('YTTC course purchase from the trainee dashboard', () => {
  const crypto = new CryptoService();
  const audit = new AuditService();
  const numbering = new NumberingService();
  const invoices = new InvoicesService(numbering, new TaxSettingsService(audit), audit);
  const svc = new CoursePurchaseService(crypto, invoices, numbering);
  const stamp = `${Date.now()}`;
  let tenantId = '', studentId = '', ownerId = '', courseId = '', freeCourseId = '', onlineCourseId = '', token = '';
  const bearer = () => `Bearer ${token}`;
  const owner = () => ({ id: ownerId, activeTenantId: tenantId, activeRole: 'OWNER', effectivePermissions: ['billing:record_payment', 'institute:admissions_manage'] }) as any;

  beforeAll(async () => {
    tenantId = (await prisma.organization.create({ data: { name: `Buy ${stamp}`, slug: `buy-${stamp}`, timezone: 'Asia/Kolkata' } })).id;
    ownerId = (await prisma.user.create({ data: { email: `owner.${stamp}@example.test`, fullName: 'Owner' } })).id;
    await prisma.organizationMember.create({ data: { tenantId, userId: ownerId, role: 'OWNER', status: 'ACTIVE' } });
    const branchId = (await prisma.branch.create({ data: { tenantId, name: 'B', slug: `buy-b-${stamp}`, streetAddress: '1', city: 'Pune', state: 'MH', stateCode: '27', postalCode: '411001', phone: '9800000004', email: `bb.${stamp}@example.test` } })).id;
    studentId = (await prisma.student.create({ data: { tenantId, homeBranchId: branchId, fullName: 'Trainee', mobilePhone: `+9196${stamp.slice(-8)}`, status: 'ACTIVE', emergencyContactName: 'P', emergencyContactRelation: 'P', emergencyContactPhone: '+919900000003' } })).id;
    const categoryId = (await prisma.instituteCourseCategory.create({ data: { tenantId, name: 'Training' } })).id;
    const base = { tenantId, categoryId, kind: 'YTTC', status: 'OPEN', hours: 200, durationDays: 30, capacity: 10, syllabus: 'S', requiredAttendance: 75, passPercent: 60 };
    courseId = (await prisma.instituteCourse.create({ data: { ...base, name: 'YTTC 200', feeMinor: 900000 } })).id;
    freeCourseId = (await prisma.instituteCourse.create({ data: { ...base, name: 'YTTC Intro', feeMinor: 0 } })).id;
    onlineCourseId = (await prisma.instituteCourse.create({ data: { ...base, name: 'YTTC 300', feeMinor: 1200000 } })).id;
    await markYttcTrainee(prisma, tenantId, studentId, ownerId);
    token = 'st_' + crypto.generateRandomToken(32);
    await prisma.studentPortalSession.create({ data: { tenantId, studentId, academyJourney: 'training', tokenHash: crypto.hashToken(token), expiresAt: new Date(Date.now() + 3600000) } });
  });

  afterAll(async () => {
    await prisma.studentPortalSession.deleteMany({ where: { tenantId } });
    await prisma.paymentTransaction.deleteMany({ where: { tenantId } });
    await prisma.instituteEnrollment.deleteMany({ where: { tenantId } });
    await prisma.taxInvoice.deleteMany({ where: { tenantId } });
    await prisma.auditLog.deleteMany({ where: { tenantId } });
    await prisma.studentActivity.deleteMany({ where: { tenantId } });
    await prisma.instituteCourse.deleteMany({ where: { tenantId } });
    await prisma.instituteCourseCategory.deleteMany({ where: { tenantId } });
    await prisma.student.deleteMany({ where: { tenantId } });
    await prisma.branch.deleteMany({ where: { tenantId } });
    await prisma.organizationMember.deleteMany({ where: { tenantId } });
    await prisma.$executeRawUnsafe('DELETE FROM "NumberSequence" WHERE "tenantId" = $1', tenantId).catch(() => undefined);
    await prisma.organization.deleteMany({ where: { id: tenantId } });
    await prisma.user.deleteMany({ where: { id: ownerId } });
  });

  it('flags only trainees in the student list', async () => {
    const branchId = (await prisma.branch.findFirstOrThrow({ where: { tenantId } })).id;
    const regular = await prisma.student.create({ data: { tenantId, homeBranchId: branchId, fullName: 'Regular', mobilePhone: `+9195${stamp.slice(-8)}`, status: 'ACTIVE', emergencyContactName: 'P', emergencyContactRelation: 'P', emergencyContactPhone: '+919900000003' } });
    expect([...(await yttcTraineeIds(prisma, tenantId, [studentId, regular.id]))]).toEqual([studentId]);
  });

  it('marks a new student as a trainee without assigning a course or invoice', async () => {
    const branchId = (await prisma.branch.findFirstOrThrow({ where: { tenantId } })).id;
    const fresh = await prisma.student.create({ data: { tenantId, homeBranchId: branchId, fullName: 'Fresh', mobilePhone: `+9194${stamp.slice(-8)}`, status: 'ACTIVE', emergencyContactName: 'P', emergencyContactRelation: 'P', emergencyContactPhone: '+919900000003' } });
    const isTrainee = async () => (await new StudentsService(crypto, audit).getStudent(tenantId, fresh.id, 'OWNER', ownerId)).isYttcTrainee;
    expect(await isTrainee()).toBe(false);
    await svc.markTrainee(owner(), fresh.id);
    expect(await isTrainee()).toBe(true);
    expect(await prisma.instituteEnrollment.count({ where: { tenantId, studentId: fresh.id } })).toBe(0);
    expect(await prisma.taxInvoice.count({ where: { tenantId, studentId: fresh.id } })).toBe(0);
  });

  it('lists open YTTC courses as available', async () => {
    const list = await svc.studentCourses(bearer());
    expect(list.map((c) => c.name).sort()).toEqual(['YTTC 200', 'YTTC 300', 'YTTC Intro']);
    expect(list.every((c) => c.state === 'AVAILABLE')).toBe(true);
  });

  it('enrolls at once in a free course', async () => {
    expect((await svc.purchase(bearer(), freeCourseId, { paymentChoice: 'OFFLINE' })).state).toBe('ENROLLED');
  });

  it('pay at studio: pending until the owner confirms, then enrolled with a paid invoice', async () => {
    const r = await svc.purchase(bearer(), courseId, { paymentChoice: 'OFFLINE' });
    expect(r.state).toBe('PENDING');
    await expect(svc.purchase(bearer(), courseId, { paymentChoice: 'OFFLINE' })).rejects.toThrow(/already waiting/);
    const pending = await svc.list(owner());
    expect(pending).toHaveLength(1);
    expect(pending[0].choice).toBe('OFFLINE');
    const ok = await svc.confirm(owner(), pending[0].id, { paymentMode: 'UPI', utrReference: 'UTR123' });
    expect(ok.receiptNumber).toBeTruthy();
    const inv = await prisma.taxInvoice.findFirst({ where: { tenantId, id: pending[0].invoice!.id } });
    expect(inv?.status).toBe('PAID');
    const list = await svc.studentCourses(bearer());
    expect(list.find((c) => c.id === courseId)?.state).toBe('ENROLLED');
    await expect(svc.confirm(owner(), pending[0].id, { paymentMode: 'UPI' })).rejects.toThrow(/already handled/);
  });

  it('pay online (test) then the owner can reject, voiding the invoice', async () => {
    await svc.purchase(bearer(), onlineCourseId, { paymentChoice: 'ONLINE' });
    const mine = (await svc.studentCourses(bearer())).find((c) => c.id === onlineCourseId)!;
    expect(mine.state).toBe('PENDING');
    await svc.payOnlineTest(bearer(), mine.purchase!.id);
    const [row] = await svc.list(owner());
    expect(row.onlineTestPaid).toBe(true);
    await svc.reject(owner(), row.id);
    const inv = await prisma.taxInvoice.findFirst({ where: { tenantId, id: row.invoice!.id } });
    expect(inv?.status).toBe('VOID');
    expect((await svc.studentCourses(bearer())).find((c) => c.id === onlineCourseId)?.state).toBe('AVAILABLE');
  });
});
