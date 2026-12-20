import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma } from '@yogaos/database';
import { UpdateStudentSelfProfileSchema } from '@yogaos/contracts';
import { AuditService } from '../src/common/services/audit.service.js';
import { CryptoService } from '../src/common/services/crypto.service.js';
import { OnlineClassroomService } from '../src/modules/bookings/online-classroom.service.js';
import { StudentPortalService } from '../src/modules/students/student-portal.service.js';

describe('YogaOS Phase 5D: Student V2 Profile Read & Safe Self/Owner Editing', () => {
  const audit = new AuditService();
  const crypto = new CryptoService();
  const onlineClassroom = new OnlineClassroomService(crypto);
  const portalService = new StudentPortalService(
    crypto,
    null as any,
    null as any,
    onlineClassroom,
    audit
  );

  const createdOrgIds: string[] = [];
  let tenantId: string;
  let branchId: string;
  let studentId: string;
  let studentToken: string;

  beforeAll(async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const org = await prisma.organization.create({
      data: {
        name: `Profile Studio ${suffix}`,
        slug: `v2-prof-${suffix}`,
        currency: 'INR',
        timezone: 'Asia/Kolkata',
      },
    });
    tenantId = org.id;
    createdOrgIds.push(tenantId);

    const branch = await prisma.branch.create({
      data: {
        tenantId,
        name: 'Profile Branch',
        slug: `prof-b-${suffix}`,
        streetAddress: '1 St',
        city: 'Bengaluru',
        state: 'Karnataka',
        stateCode: '29',
        postalCode: '560038',
        phone: '+918099990001',
        email: `pb-${suffix}@prof.test`,
      },
    });
    branchId = branch.id;

    const s = await prisma.student.create({
      data: {
        tenantId,
        homeBranchId: branchId,
        fullName: 'Meera Original',
        mobilePhone: `+9199001${suffix.slice(0, 5)}`,
        email: `meera-${suffix}@prof.test`,
        status: 'ACTIVE',
        emergencyContactName: 'Guardian One',
        emergencyContactRelation: 'Parent',
        emergencyContactPhone: '+919900000011',
      },
    });
    studentId = s.id;

    studentToken = `prof-tok-${suffix}`;
    await prisma.studentPortalSession.create({
      data: {
        tenantId,
        studentId,
        tokenHash: crypto.hashToken(studentToken),
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });
  });

  afterAll(async () => {
    if (createdOrgIds.length > 0) {
      await prisma.organization.deleteMany({ where: { id: { in: createdOrgIds } } });
    }
  });

  it('returns existing Student profile fields including null optional fields without health leaks', async () => {
    const dash = await portalService.getV2Dashboard(studentToken);
    expect(dash.student.id).toBe(studentId);
    expect(dash.student.fullName).toBe('Meera Original');
    expect(dash.student.dateOfBirth).toBeNull();
    expect(dash.student.gender).toBeNull();
    expect(dash.student.billingAddress).toBeNull();
    expect(dash.student.emergencyContactName).toBe('Guardian One');
    expect(dash.student.status).toBe('ACTIVE');
    expect(dash.student.joinedAt).toBeTruthy();
    expect(JSON.stringify(dash)).not.toContain('hasHealthAlert');
    expect(JSON.stringify(dash)).not.toContain('portalPinHash');
  });

  it('rejects unauthorized fields in UpdateStudentSelfProfileSchema (strict allow-list)', () => {
    expect(() =>
      UpdateStudentSelfProfileSchema.parse({ fullName: 'Hacked', tenantId: 'other-tenant' })
    ).toThrow();
    expect(() =>
      UpdateStudentSelfProfileSchema.parse({ status: 'INACTIVE' })
    ).toThrow();
    expect(() =>
      UpdateStudentSelfProfileSchema.parse({ homeBranchId: branchId })
    ).toThrow();
    expect(() =>
      UpdateStudentSelfProfileSchema.parse({ portalPinHash: 'fake' })
    ).toThrow();
  });

  it('updates allowed fields for authenticated student, preserves Student ID, and logs audit', async () => {
    const updated = await portalService.updateSelfProfile(studentToken, {
      fullName: 'Meera Updated',
      dateOfBirth: '1998-05-14',
      gender: 'Female',
      billingAddress: { street: '42 Yoga Lane, Bengaluru' },
    });
    expect(updated.id).toBe(studentId);
    expect(updated.fullName).toBe('Meera Updated');
    expect(updated.dateOfBirth).toBe('1998-05-14');
    expect(updated.gender).toBe('Female');
    expect(updated.billingAddress).toEqual({ street: '42 Yoga Lane, Bengaluru' });

    const auditRow = await prisma.auditLog.findFirst({
      where: { tenantId, action: 'STUDENT_SELF_PROFILE_UPDATED', resourceId: studentId },
      orderBy: { createdAt: 'desc' },
    });
    expect(auditRow).toBeTruthy();
  });
});
