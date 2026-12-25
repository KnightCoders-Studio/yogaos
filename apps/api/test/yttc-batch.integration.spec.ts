import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@yogaos/database';
import { CreateBatchRequestSchema } from '@yogaos/contracts';
import { AuditService } from '../src/common/services/audit.service.js';
import { CryptoService } from '../src/common/services/crypto.service.js';
import { InvoicesService } from '../src/modules/billing/invoices.service.js';
import { NumberingService } from '../src/modules/billing/numbering.service.js';
import { TaxSettingsService } from '../src/modules/billing/tax-settings.service.js';
import { BatchFeesService } from '../src/modules/classes/batch-fees.service.js';
import { BatchesService } from '../src/modules/classes/batches.service.js';
import { ConflictValidationService } from '../src/modules/classes/conflict-validation.service.js';
import { AdmissionsService } from '../src/modules/institute/admissions.service.js';
import { batchOnReturn } from '../src/modules/institute/course-batch.js';
import { CoursePurchaseService } from '../src/modules/institute/course-purchase.service.js';
import { markYttcTrainee } from '../src/modules/institute/yttc-trainee.js';
import { WebsiteService } from '../src/modules/website/website.service.js';

/** A YTTC batch needs no dates or schedule, goes only on a YTTC course, and regular students never see it. */
describe('YTTC batch without a schedule', () => {
  const audit = new AuditService();
  const crypto = new CryptoService();
  const numbering = new NumberingService();
  const invoices = new InvoicesService(numbering, new TaxSettingsService(audit), audit);
  const batches = new BatchesService(new ConflictValidationService(), audit);
  const admissions = new AdmissionsService(crypto, invoices, {} as any);
  const purchases = new CoursePurchaseService(crypto, invoices, numbering);
  const stamp = `${Date.now()}`;
  let tenantId = '', ownerId = '', branchId = '', courseId = '', otherCourseId = '', yttcBatchId = '';
  const owner = () => ({ id: ownerId, activeTenantId: tenantId, activeRole: 'OWNER', effectivePermissions: ['institute:admissions_manage', 'institute:academics_manage', 'billing:record_payment'] }) as any;
  const newStudent = (n: number) => prisma.student.create({ data: { tenantId, homeBranchId: branchId, fullName: `T${n}`, mobilePhone: `+919${n}${stamp.slice(-8)}`, status: 'ACTIVE', emergencyContactName: 'P', emergencyContactRelation: 'P', emergencyContactPhone: '+919900000003' } });

  beforeAll(async () => {
    tenantId = (await prisma.organization.create({ data: { name: `YB ${stamp}`, slug: `yb-${stamp}`, timezone: 'Asia/Kolkata' } })).id;
    ownerId = (await prisma.user.create({ data: { email: `yb.${stamp}@example.test`, fullName: 'Owner' } })).id;
    branchId = (await prisma.branch.create({ data: { tenantId, name: 'B', slug: `yb-b-${stamp}`, streetAddress: '1', city: 'Pune', state: 'MH', stateCode: '27', postalCode: '411001', phone: '9800000004', email: `ybb.${stamp}@example.test` } })).id;
    const categoryId = (await prisma.instituteCourseCategory.create({ data: { tenantId, name: 'Training' } })).id;
    const base = { tenantId, categoryId, status: 'OPEN', hours: 200, durationDays: 30, capacity: 10, syllabus: 'S', requiredAttendance: 75, passPercent: 60, feeMinor: 0 };
    courseId = (await prisma.instituteCourse.create({ data: { ...base, kind: 'YTTC', name: 'YTTC 200' } })).id;
    otherCourseId = (await prisma.instituteCourse.create({ data: { ...base, kind: 'GENERAL', name: 'Workshop' } })).id;
  });

  afterAll(async () => {
    const where = { tenantId };
    await prisma.studentPortalSession.deleteMany({ where });
    await prisma.instituteEnrollment.deleteMany({ where });
    await prisma.courseOffering.deleteMany({ where });
    await prisma.classBatch.deleteMany({ where });
    await prisma.instituteCourse.deleteMany({ where });
    await prisma.instituteCourseCategory.deleteMany({ where });
    await prisma.auditLog.deleteMany({ where });
    await prisma.studentActivity.deleteMany({ where });
    await prisma.student.deleteMany({ where });
    await prisma.branch.deleteMany({ where });
    await prisma.organization.deleteMany({ where: { id: tenantId } });
    await prisma.user.deleteMany({ where: { id: ownerId } });
  });

  it('publishes at once without dates or slots; a regular batch still needs both', async () => {
    const body = { name: 'YTTC Jan', branchId, category: 'YTTC', status: 'PUBLISHED' };
    const made = await batches.createBatch(tenantId, CreateBatchRequestSchema.parse(body), ownerId);
    yttcBatchId = made.id;
    expect(made).toMatchObject({ status: 'PUBLISHED', category: 'YTTC', endDate: null });
    expect(CreateBatchRequestSchema.safeParse({ ...body, category: 'PRACTICING' }).success).toBe(false);
    await expect(batches.createBatch(tenantId, { ...body, category: 'PRACTICING', startDate: new Date().toISOString() } as any, ownerId)).rejects.toThrow(/weekly class slot/);
    await expect(batches.updateBatch(tenantId, yttcBatchId, { category: 'PRACTICING' }, ownerId)).rejects.toThrow(/weekly class slot/);
  });

  it('publishes an existing YTTC draft without slots', async () => {
    const draft = await batches.createBatch(tenantId, { name: 'Old draft', branchId, category: 'YTTC' }, ownerId);
    expect(draft.status).toBe('DRAFT');
    expect((await batches.updateBatch(tenantId, draft.id, { status: 'PUBLISHED' }, ownerId)).status).toBe('PUBLISHED');
    await batches.updateBatch(tenantId, draft.id, { status: 'ARCHIVED' }, ownerId);
  });

  it('goes only on a YTTC course, needs no admission dates, and takes in the waiting trainees', async () => {
    const waiting = await newStudent(1);
    const enrollment = await prisma.instituteEnrollment.create({ data: { tenantId, courseId, studentId: waiting.id, trainingMinutes: 0, attendancePercent: 0, status: 'ACTIVE' } });
    await expect(admissions.publishOffering(owner(), { courseId: otherCourseId, batchId: yttcBatchId, status: 'PUBLISHED' })).rejects.toThrow(/only be assigned to a YTTC course/);
    expect((await admissions.list(owner())).batches).toEqual([expect.objectContaining({ id: yttcBatchId, category: 'YTTC', assignedTo: null })]);
    await admissions.publishOffering(owner(), { courseId, batchId: yttcBatchId, status: 'PUBLISHED' });
    expect((await admissions.list(owner())).batches[0].assignedTo).toBe('YTTC 200');
    expect((await prisma.instituteEnrollment.findUniqueOrThrow({ where: { id: enrollment.id } })).batchId).toBe(yttcBatchId);
    const catalog = await admissions.catalog(`yb-${stamp}`);
    expect(catalog.courses.map((c) => c.course.name)).toEqual(['YTTC 200']);
  });

  it('puts a trainee who takes the course later in the same batch', async () => {
    const later = await newStudent(2);
    await markYttcTrainee(prisma, tenantId, later.id, ownerId);
    const token = 'st_' + crypto.generateRandomToken(32);
    await prisma.studentPortalSession.create({ data: { tenantId, studentId: later.id, academyJourney: 'training', tokenHash: crypto.hashToken(token), expiresAt: new Date(Date.now() + 3600000) } });
    await purchases.purchase(`Bearer ${token}`, courseId, { paymentChoice: 'OFFLINE' });
    expect((await prisma.instituteEnrollment.findFirstOrThrow({ where: { tenantId, studentId: later.id } })).batchId).toBe(yttcBatchId);
  });

  it('gives one course several batches, but never one batch to two courses', async () => {
    const make = async (name: string) => (await batches.createBatch(tenantId, CreateBatchRequestSchema.parse({ name, branchId, category: 'YTTC', status: 'PUBLISHED' }), ownerId)).id;
    const [feb, mar, apr] = [await make('Feb'), await make('Mar'), await make('Apr')];
    const { categoryId: _c, ...course } = await prisma.instituteCourse.findUniqueOrThrow({ where: { id: courseId }, select: { categoryId: true, tenantId: true, status: true, hours: true, durationDays: true, capacity: true, syllabus: true, requiredAttendance: true, passPercent: true, feeMinor: true, kind: true } });
    const secondId = (await prisma.instituteCourse.create({ data: { ...course, categoryId: _c, name: 'YTTC 300' } })).id;
    // One taken batch refuses the whole request.
    await expect(admissions.publishOffering(owner(), { courseId: secondId, batchIds: [feb, yttcBatchId], status: 'PUBLISHED' })).rejects.toThrow(/already assigned to "YTTC 200"/);
    expect(await prisma.courseOffering.count({ where: { tenantId, courseId: secondId } })).toBe(0);
    expect(await admissions.publishOffering(owner(), { courseId, batchIds: [feb, mar], status: 'PUBLISHED' })).toHaveLength(2);
    await expect(admissions.publishOffering(owner(), { courseId, batchIds: [feb], status: 'PUBLISHED' })).rejects.toThrow(/already assigned to this course/);
    await expect(admissions.publishOffering(owner(), { courseId, batchIds: [], status: 'PUBLISHED' })).rejects.toThrow(/Choose 1 to 50/);

    // Several batches in the branch: the studio places the trainee, only in a batch of that course.
    const s4 = await newStudent(4);
    const waiting = await prisma.instituteEnrollment.create({ data: { tenantId, courseId, studentId: s4.id, trainingMinutes: 0, attendancePercent: 0, status: 'ACTIVE' } });
    expect((await admissions.list(owner())).waiting).toEqual([expect.objectContaining({ id: waiting.id, courseId, branchId })]);
    await expect(admissions.placeTrainee(owner(), waiting.id, { batchId: apr })).rejects.toThrow(/running batch of this course/);
    await admissions.placeTrainee(owner(), waiting.id, { batchId: feb });
    expect((await admissions.list(owner())).waiting).toEqual([]);

    // Closing admissions does not free a batch that still has trainees; an empty one is free, and can come back later.
    const [febOffer, marOffer] = await Promise.all([feb, mar].map((batchId) => prisma.courseOffering.findFirstOrThrow({ where: { tenantId, batchId } })));
    await admissions.publishOffering(owner(), { status: 'CLOSED' }, febOffer!.id);
    await admissions.publishOffering(owner(), { status: 'CLOSED' }, marOffer!.id);
    await expect(admissions.publishOffering(owner(), { courseId: secondId, batchIds: [feb], status: 'PUBLISHED' })).rejects.toThrow(/already assigned to "YTTC 200"/);
    await admissions.publishOffering(owner(), { courseId, batchIds: [mar], status: 'PUBLISHED' });
    expect(await prisma.courseOffering.count({ where: { tenantId, batchId: mar } })).toBe(1);
    await admissions.publishOffering(owner(), { status: 'CLOSED' }, marOffer!.id);
    await admissions.publishOffering(owner(), { courseId: secondId, batchIds: [mar, apr], status: 'PUBLISHED' });
    await expect(admissions.publishOffering(owner(), { status: 'PUBLISHED' }, marOffer!.id)).rejects.toThrow(/YTTC 300/);

    // A trainee who left and returns does not land in a batch that runs another course by now.
    expect(await batchOnReturn(prisma, tenantId, courseId, s4.id, mar)).toBe(yttcBatchId);
    expect(await batchOnReturn(prisma, tenantId, courseId, s4.id, feb)).toBe(feb);
  });

  it('stays out of the regular class list and the public site', async () => {
    const regular = await newStudent(3);
    const fees = Object.create(BatchFeesService.prototype) as BatchFeesService;
    expect((await fees.studentClasses(tenantId, regular.id)).batches).toEqual([]);
    const site = Object.create(WebsiteService.prototype) as WebsiteService;
    await expect(site.getPublicBatchDetail(`yb-${stamp}`, yttcBatchId)).rejects.toThrow();
  });
});
