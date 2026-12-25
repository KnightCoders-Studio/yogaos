import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { isYttcTrainee } from '../institute/yttc-trainee.js';
import * as crypto from 'crypto';
import { prisma } from '@yogaos/database';
import type {
  AuthAppOrigin,
  ExchangeHandoffRequest,
  MembershipSummary,
  UnifiedAuthenticatedResult,
  UnifiedLoginRequest,
  UnifiedLoginResponse,
  UnifiedLoginSelectRequest,
  UnifiedWorkspaceChoice,
  UserProfile,
} from '@yogaos/contracts';
import { resolveEffectivePermissions, type UserRoleType } from '@yogaos/permissions';
import { CryptoService } from '../../common/services/crypto.service.js';
import { AuditService } from '../../common/services/audit.service.js';
import { LoginHardeningService } from './login-hardening.service.js';
import { EphemeralAuthStoreService } from './ephemeral-auth-store.service.js';
import { getStudentPasswordHash, isOwnerStudentPassword } from '../students/owner-student-password.js';

/** Suspended studios are read too, only to tell their people why they cannot sign in. */
const OPEN_OR_SUSPENDED = { OR: [{ deletedAt: null }, { suspendedAt: { not: null } }] };

const DUMMY_BCRYPT_HASH =
  '$2a$12$LJ3m4ys3Lk0TSwH0J.v4G.7xJ7gT1N0qJ7xJ7gT1N0qJ7xJ7gT1N0';

const SELECTION_TTL_SECONDS = 120;
const HANDOFF_TTL_SECONDS = 60;

type InternalVerifiedChoice = UnifiedWorkspaceChoice &
  (
    | {
        kind: 'MANAGEMENT_MEMBER';
        userId: string;
        membershipId: string;
        tenantId: string;
      }
    | {
        kind: 'SUPERADMIN';
        userId: string;
      }
    | {
        kind: 'ACADEMY_USER';
        userId: string;
        academyJourney: 'student' | 'training' | 'careers';
      }
    | {
        kind: 'MANAGEMENT_STUDENT';
        credentialFingerprint: string;
        studentId: string;
        tenantId: string;
      }
  );

interface StoredSelectionPayload {
  choices: InternalVerifiedChoice[];
  ip?: string;
  userAgent?: string;
}

interface StoredHandoffPayload {
  destinationApp: AuthAppOrigin;
  result: Omit<UnifiedAuthenticatedResult, 'requiresHandoff' | 'handoffCode'>;
}

export function staffHomeForRole(role: string): string {
  if (role === 'INSTRUCTOR' || role === 'THERAPIST') return '/instructor';
  if (role === 'ACCOUNTANT') return '/billing/invoices';
  return '/dashboard';
}

function isSafeRelativePath(path: string): boolean {
  return path.startsWith('/') && !path.startsWith('//') && !path.includes('\\');
}

@Injectable()
export class UnifiedAuthService {
  constructor(
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly loginHardening: LoginHardeningService,
    private readonly ephemeralStore: EphemeralAuthStoreService
  ) {}

  private mapUserProfile(user: any): UserProfile {
    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      phone: user.phone ?? null,
      avatarUrl: user.avatarUrl ?? null,
      isEmailVerified: Boolean(user.isEmailVerified),
      isPhoneVerified: Boolean(user.isPhoneVerified),
      isSuperAdmin: Boolean(user.isSuperAdmin),
      academyJourney: user.academyJourney ?? null,
    };
  }

  private mapMembership(m: any): MembershipSummary {
    return {
      id: m.id,
      tenantId: m.tenantId,
      organizationName: m.organization.name,
      organizationSlug: m.organization.slug,
      role: m.role,
      customRoleId: m.customRoleId ?? null,
      customRoleName: m.customRole?.name ?? null,
      effectivePermissions: resolveEffectivePermissions({
        role: m.role as UserRoleType,
        customRolePermissions: m.customRole?.permissions ?? null,
      }),
      allBranches: m.allBranches ?? true,
      allowedBranchIds: m.branchAccesses?.map((b: any) => b.branchId) ?? [],
      status: m.status,
    };
  }

  private toPublicChoice(c: InternalVerifiedChoice): UnifiedWorkspaceChoice {
    return {
      choiceId: c.choiceId,
      app: c.app,
      workspaceType: c.workspaceType,
      role: c.role,
      organizationName: c.organizationName,
      organizationSlug: c.organizationSlug,
      targetPath: c.targetPath,
      label: c.label,
    };
  }

  private async isKnownPlace(email: string, ip: string): Promise<boolean> {
    if (ip === 'unknown') return false;
    return !!(await prisma.session.findFirst({
      where: { user: { email, deletedAt: null }, ipAddress: ip, createdAt: { gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } },
      select: { id: true },
    }));
  }

  async unifiedLogin(
    data: UnifiedLoginRequest,
    meta: { ip?: string; userAgent?: string } = {}
  ): Promise<UnifiedLoginResponse> {
    const loginId = data.email.trim().toLowerCase();
    const isEmail = loginId.includes('@');
    const phoneDigits = loginId.replace(/\D/g, '');
    const normalizedEmail = isEmail ? loginId : phoneDigits.slice(-10);
    const clientIp = meta.ip || 'unknown';

    if (await this.loginHardening.checkAcctIpBlocked(normalizedEmail, clientIp)) {
      await this.audit.log({
        action: 'AUTH_UNIFIED_LOGIN_RATE_LIMITED',
        resourceType: 'User',
        ipAddress: clientIp,
        userAgent: meta.userAgent,
      });
      throw new HttpException(
        'Too many failed sign-in attempts from this location. Please try again later.',
        HttpStatus.TOO_MANY_REQUESTS
      );
    }

    // Many wrong tries on one account from many addresses: only a place this person used before may go on.
    if (await this.loginHardening.isGlobalSprayActive(normalizedEmail) && !(await this.isKnownPlace(normalizedEmail, clientIp))) {
      await this.audit.log({ action: 'AUTH_UNIFIED_LOGIN_SPRAY_BLOCKED', resourceType: 'User', ipAddress: clientIp, userAgent: meta.userAgent });
      throw new HttpException(
        'Too many failed sign-in attempts on this account. Try again in 30 minutes, or from a device you already use.',
        HttpStatus.TOO_MANY_REQUESTS
      );
    }

    // Load candidate User AND candidate Management Students independently.
    // SECURITY: An email match NEVER establishes identity equivalence —
    // the password is verified independently against EVERY candidate hash.
    const [user, studentCandidates] = await Promise.all([
      isEmail ? prisma.user.findUnique({
        where: { email: normalizedEmail },
        include: {
          credentials: { where: { type: 'PASSWORD' } },
          memberships: {
            where: { status: 'ACTIVE', organization: OPEN_OR_SUSPENDED },
            include: {
              organization: true,
              customRole: true,
              branchAccesses: { select: { branchId: true } },
            },
          },
        },
      }) : Promise.resolve(null),
      prisma.student.findMany({
        where: {
          deletedAt: null,
          status: { notIn: ['INACTIVE', 'SUSPENDED'] },
          academyUserId: null,
          portalPinHash: { not: null },
          courseApplications: { none: {} },
          ...(isEmail ? { email: { equals: normalizedEmail, mode: 'insensitive' as const } } : { OR: [{ mobilePhone: loginId }, { mobilePhone: phoneDigits }, { mobilePhone: { endsWith: normalizedEmail } }] }),
          organization: OPEN_OR_SUSPENDED,
        },
        include: {
          organization: { select: { id: true, name: true, slug: true, timezone: true, suspendedAt: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    let checkedAnyCredential = false;
    let suspendedStudio = '';
    const wrongForStudents: string[] = [];
    const verifiedChoices: InternalVerifiedChoice[] = [];

    // 1. Independently verify User + UserCredential
    if (user && !user.deletedAt && user.credentials.length > 0) {
      checkedAnyCredential = true;
      const userPasswordOk = await this.crypto.comparePassword(
        data.password,
        user.credentials[0].secretHash
      );
      if (userPasswordOk) {
        if (user.isSuperAdmin) {
          verifiedChoices.push({
            choiceId: `super:${user.id}`,
            kind: 'SUPERADMIN',
            userId: user.id,
            app: 'MANAGEMENT',
            workspaceType: 'STAFF',
            role: 'SUPERADMIN',
            organizationName: 'All studios',
            organizationSlug: 'superadmin',
            targetPath: '/superadmin',
            label: 'All studios · SUPERADMIN',
          });
        }
        for (const m of user.memberships) {
          if (m.organization.suspendedAt) { suspendedStudio = m.organization.name; continue; }
          const targetPath = staffHomeForRole(m.role);
          verifiedChoices.push({
            choiceId: `mgmt:${m.id}`,
            kind: 'MANAGEMENT_MEMBER',
            userId: user.id,
            membershipId: m.id,
            tenantId: m.tenantId,
            app: 'MANAGEMENT',
            workspaceType: 'STAFF',
            role: m.role,
            organizationName: m.organization.name,
            organizationSlug: m.organization.slug,
            targetPath,
            label: `${m.organization.name} · ${m.role}`,
          });
        }

        if (
          user.academyJourney === 'student' ||
          user.academyJourney === 'training' ||
          user.academyJourney === 'careers'
        ) {
          // SECURITY: Never infer Student or Academy workspace access from a stale
          // `user.academyJourney` label on a staff account! Only include an Academy
          // choice when the user has genuine Academy records (linked Student,
          // CourseApplication, or TeacherApplication) OR has zero staff memberships
          // (pure Academy registrant with no staff role).
          const [linkedStudentCount, courseAppCount, teacherAppCount] =
            await Promise.all([
              user.academyJourney === 'student' || user.academyJourney === 'training'
                ? prisma.student.count({
                    where: {
                      academyUserId: user.id,
                      deletedAt: null,
                      status: { notIn: ['INACTIVE', 'SUSPENDED'] },
                      organization: { deletedAt: null },
                    },
                  })
                : Promise.resolve(0),
              user.academyJourney === 'student' || user.academyJourney === 'training'
                ? prisma.courseApplication.count({
                    where: { userId: user.id },
                  })
                : Promise.resolve(0),
              user.academyJourney === 'careers'
                ? prisma.teacherApplication.count({
                    where: { userId: user.id },
                  })
                : Promise.resolve(0),
            ]);

          const hasRealAcademyRecord =
            user.academyJourney === 'careers'
              ? teacherAppCount > 0
              : linkedStudentCount > 0 || courseAppCount > 0;

          const isPureAcademyAccount = user.memberships.length === 0;

          if (hasRealAcademyRecord || isPureAcademyAccount) {
            const journeyLabel =
              user.academyJourney === 'training'
                ? 'YTTC Training'
                : user.academyJourney === 'careers'
                ? 'Teacher Careers'
                : 'Student';
            verifiedChoices.push({
              choiceId: `acad:${user.id}:${user.academyJourney}`,
              kind: 'ACADEMY_USER',
              userId: user.id,
              academyJourney: user.academyJourney,
              app: 'ACADEMY',
              workspaceType: 'ACADEMY',
              role: user.academyJourney.toUpperCase(),
              organizationName: 'YogaOS Academy',
              organizationSlug: 'academy',
              targetPath: `/${user.academyJourney}`,
              label: `YogaOS Academy · ${journeyLabel}`,
            });
          }
        }
      }
    }

    // 2. Independently verify each Management-created Student with portalPinHash
    for (const s of studentCandidates) {
      if (!s.portalPinHash || (!isEmail && !s.mobilePhone.replace(/\D/g, "").endsWith(normalizedEmail))) continue;
      checkedAnyCredential = true;
      const ownerManaged = isOwnerStudentPassword(s.portalPinHash);
      const studentRateKey = `student:${s.id}`;
      // PINs are short, so every student account is locked by itself, whatever address the tries come from.
      if (await this.loginHardening.checkAcctIpBlocked(studentRateKey, clientIp) ||
          await this.loginHardening.isGlobalSprayActive(studentRateKey)) continue;
      const studentOk = (!ownerManaged || /^[0-9]{8}$/.test(data.password)) &&
        await this.crypto.comparePassword(data.password, getStudentPasswordHash(s.portalPinHash));
      if (studentOk) await this.loginHardening.clearAcctIpFailures(studentRateKey, clientIp);
      else if (ownerManaged) await this.loginHardening.recordFailedAttempt(studentRateKey, clientIp);
      else wrongForStudents.push(studentRateKey);
      if (studentOk && s.organization.suspendedAt) suspendedStudio = s.organization.name;
      else if (studentOk) {
        verifiedChoices.push({
          choiceId: `stu:${s.id}`,
          kind: 'MANAGEMENT_STUDENT',
          credentialFingerprint: this.crypto.hashToken(s.portalPinHash),
          studentId: s.id,
          tenantId: s.tenantId,
          app: 'ACADEMY',
          workspaceType: 'STUDENT',
          role: 'STUDENT',
          organizationName: s.organization.name,
          organizationSlug: s.organization.slug,
          targetPath: '/student',
          label: `${s.organization.name} · Student`,
        });
      }
    }

    if (!checkedAnyCredential) {
      await this.crypto.comparePassword(data.password, DUMMY_BCRYPT_HASH);
    }

    // The password was right, so saying why the door is closed tells a stranger nothing.
    if (verifiedChoices.length === 0 && suspendedStudio) {
      throw new ForbiddenException(`${suspendedStudio} is suspended right now, so nobody can sign in to it. Contact the YogaOS team.`);
    }

    if (verifiedChoices.length === 0) {
      // A right staff password with the same email is not a wrong PIN.
      for (const key of wrongForStudents) await this.loginHardening.recordFailedAttempt(key, clientIp);
      await this.loginHardening.recordFailedAttempt(normalizedEmail, clientIp);
      await this.audit.log({
        action: 'AUTH_UNIFIED_LOGIN_FAILED',
        resourceType: 'User',
        ipAddress: clientIp,
        userAgent: meta.userAgent,
      });
      throw new UnauthorizedException('Invalid email, mobile number or password');
    }

    await this.loginHardening.clearAcctIpFailures(normalizedEmail, clientIp);

    if (verifiedChoices.length === 1) {
      return this.issueForChoice(verifiedChoices[0], data.currentApp, meta);
    }

    const selectionToken = `sel_${crypto.randomBytes(32).toString('hex')}`;
    const payload: StoredSelectionPayload = {
      choices: verifiedChoices,
      ip: clientIp,
      userAgent: meta.userAgent,
    };
    await this.ephemeralStore.set('sel', selectionToken, payload, SELECTION_TTL_SECONDS);

    return {
      status: 'SELECTION_REQUIRED',
      selectionToken,
      expiresInSeconds: SELECTION_TTL_SECONDS,
      choices: verifiedChoices.map((c) => this.toPublicChoice(c)),
    };
  }

  async selectWorkspace(
    data: UnifiedLoginSelectRequest,
    meta: { ip?: string; userAgent?: string } = {}
  ): Promise<UnifiedAuthenticatedResult> {
    const stored = await this.ephemeralStore.consume<StoredSelectionPayload>(
      'sel',
      data.selectionToken
    );
    if (!stored) {
      throw new UnauthorizedException(
        'Workspace selection session expired or already used. Please sign in again.'
      );
    }

    const chosen = stored.choices.find((c) => c.choiceId === data.choiceId);
    if (!chosen) {
      throw new UnauthorizedException('Selected workspace is not authorized for this sign-in.');
    }

    return this.issueForChoice(chosen, data.currentApp, meta);
  }

  async exchangeHandoff(
    data: ExchangeHandoffRequest
  ): Promise<UnifiedAuthenticatedResult> {
    const stored = await this.ephemeralStore.consume<StoredHandoffPayload>(
      'ho',
      data.handoffCode
    );
    if (!stored) {
      throw new UnauthorizedException('Sign-in handoff expired or already used.');
    }

    if (stored.destinationApp !== data.expectedApp) {
      throw new UnauthorizedException('Sign-in handoff is not valid for this application.');
    }

    if (!isSafeRelativePath(stored.result.targetPath)) {
      throw new BadRequestException('Invalid destination path.');
    }

    return {
      ...stored.result,
      requiresHandoff: false,
    };
  }

  private async issueForChoice(
    choice: InternalVerifiedChoice,
    currentApp: AuthAppOrigin | undefined,
    meta: { ip?: string; userAgent?: string }
  ): Promise<UnifiedAuthenticatedResult> {
    const clientIp = meta.ip === 'unknown' ? null : meta.ip || null;
    if (!isSafeRelativePath(choice.targetPath)) {
      throw new BadRequestException('Invalid redirect target.');
    }

    let baseResult: Omit<UnifiedAuthenticatedResult, 'requiresHandoff' | 'handoffCode'>;

    if (choice.kind === 'SUPERADMIN') {
      const user = await prisma.user.findUnique({ where: { id: choice.userId } });
      if (!user || user.deletedAt || !user.isSuperAdmin) throw new UnauthorizedException('Account is unavailable.');
      const rawToken = this.crypto.generateRandomToken();
      await prisma.session.create({
        data: {
          userId: user.id,
          portal: 'MANAGEMENT',
          tokenHash: this.crypto.hashToken(rawToken),
          userAgent: meta.userAgent || null,
          ipAddress: clientIp,
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        },
      });
      await this.audit.log({
        userId: user.id,
        action: 'AUTH_UNIFIED_LOGIN_SUCCESS',
        resourceType: 'Session',
        ipAddress: clientIp,
        userAgent: meta.userAgent,
        details: { app: 'MANAGEMENT', role: 'SUPERADMIN', result: 'SUCCESS' },
      });
      baseResult = {
        status: 'AUTHENTICATED',
        app: 'MANAGEMENT',
        portal: 'MANAGEMENT',
        role: 'SUPERADMIN',
        activeTenantId: null,
        targetPath: '/superadmin',
        token: rawToken,
        user: this.mapUserProfile(user),
        memberships: [],
      };
    } else if (choice.kind === 'MANAGEMENT_MEMBER') {
      const user = await prisma.user.findUnique({
        where: { id: choice.userId },
        include: {
          memberships: {
            where: { status: 'ACTIVE', organization: { deletedAt: null } },
            include: {
              organization: true,
              customRole: true,
              branchAccesses: { select: { branchId: true } },
            },
          },
        },
      });
      if (!user || user.deletedAt) {
        throw new UnauthorizedException('Account is unavailable.');
      }
      const selectedMembership = user.memberships.find(
        (m) => m.id === choice.membershipId && m.tenantId === choice.tenantId
      );
      if (!selectedMembership) {
        throw new UnauthorizedException('Selected studio membership is no longer active.');
      }

      const rawToken = this.crypto.generateRandomToken();
      await prisma.session.create({
        data: {
          userId: user.id,
          portal: 'MANAGEMENT',
          tokenHash: this.crypto.hashToken(rawToken),
          activeTenantId: selectedMembership.tenantId,
          userAgent: meta.userAgent || null,
          ipAddress: clientIp,
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
      });

      await this.audit.log({
        userId: user.id,
        tenantId: selectedMembership.tenantId,
        action: 'AUTH_UNIFIED_LOGIN_SUCCESS',
        resourceType: 'Session',
        ipAddress: clientIp,
        userAgent: meta.userAgent,
        details: { app: 'MANAGEMENT', role: selectedMembership.role, result: 'SUCCESS' },
      });

      baseResult = {
        status: 'AUTHENTICATED',
        app: 'MANAGEMENT',
        portal: 'MANAGEMENT',
        role: selectedMembership.role,
        activeTenantId: selectedMembership.tenantId,
        targetPath: staffHomeForRole(selectedMembership.role),
        token: rawToken,
        user: this.mapUserProfile(user),
        memberships: user.memberships.map((m) => this.mapMembership(m)),
      };
    } else if (choice.kind === 'ACADEMY_USER') {
      const user = await prisma.user.findUnique({
        where: { id: choice.userId },
        include: {
          memberships: {
            where: { status: 'ACTIVE', organization: { deletedAt: null } },
            select: { id: true },
          },
        },
      });
      if (!user || user.deletedAt || user.academyJourney !== choice.academyJourney) {
        throw new UnauthorizedException('Academy account is unavailable.');
      }
      // Re-validate Academy authorization at session-issuance time so stale/forged
      // Redis choices can never grant a staff-only user an Academy Student session.
      if (user.memberships.length > 0) {
        const [linkedStudentCount, courseAppCount, teacherAppCount] = await Promise.all([
          choice.academyJourney === 'careers'
            ? Promise.resolve(0)
            : prisma.student.count({
                where: {
                  academyUserId: user.id,
                  deletedAt: null,
                  status: { notIn: ['INACTIVE', 'SUSPENDED'] },
                  organization: { deletedAt: null },
                },
              }),
          choice.academyJourney === 'careers'
            ? Promise.resolve(0)
            : prisma.courseApplication.count({ where: { userId: user.id } }),
          choice.academyJourney === 'careers'
            ? prisma.teacherApplication.count({ where: { userId: user.id } })
            : Promise.resolve(0),
        ]);
        const authorized =
          choice.academyJourney === 'careers'
            ? teacherAppCount > 0
            : linkedStudentCount > 0 || courseAppCount > 0;
        if (!authorized) {
          throw new UnauthorizedException(
            'Selected Academy workspace is not authorized for this account.'
          );
        }
      }

      const rawToken = this.crypto.generateRandomToken();
      await prisma.session.create({
        data: {
          userId: user.id,
          portal: 'ACADEMY',
          tokenHash: this.crypto.hashToken(rawToken),
          activeTenantId: null,
          userAgent: meta.userAgent || null,
          ipAddress: clientIp,
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
      });

      await this.audit.log({
        userId: user.id,
        action: 'AUTH_UNIFIED_LOGIN_SUCCESS',
        resourceType: 'Session',
        ipAddress: clientIp,
        userAgent: meta.userAgent,
        details: { app: 'ACADEMY', academyJourney: choice.academyJourney, result: 'SUCCESS' },
      });

      baseResult = {
        status: 'AUTHENTICATED',
        app: 'ACADEMY',
        portal: 'ACADEMY',
        role: choice.academyJourney.toUpperCase(),
        academyJourney: choice.academyJourney,
        activeTenantId: null,
        targetPath: `/${choice.academyJourney}`,
        token: rawToken,
        user: this.mapUserProfile(user),
        memberships: [],
      };
    } else {
      const rawToken = `st_${crypto.randomBytes(32).toString('hex')}`;
      const student = await prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM "Student" WHERE id = ${choice.studentId} AND "tenantId" = ${choice.tenantId} FOR UPDATE`;
        const current = await tx.student.findFirst({
          where: {
            id: choice.studentId,
            tenantId: choice.tenantId,
            deletedAt: null,
            status: { notIn: ['INACTIVE', 'SUSPENDED'] },
            academyUserId: null,
            courseApplications: { none: {} },
          },
          include: {
            organization: { select: { id: true, name: true, slug: true, timezone: true, deletedAt: true } },
          },
        });
        if (!current || current.organization.deletedAt || !current.portalPinHash ||
            this.crypto.hashToken(current.portalPinHash) !== choice.credentialFingerprint) {
          throw new UnauthorizedException('Student credentials changed. Sign in again.');
        }
        // A student the studio enrolled in a YTTC course opens the YTTC (training) workspace.
        const journey: 'student' | 'training' = (await isYttcTrainee(tx, current.tenantId, current.id)) ? 'training' : 'student';
        await tx.studentPortalSession.create({
          data: {
            studentId: current.id,
            tenantId: current.tenantId,
            academyJourney: journey,
            tokenHash: this.crypto.hashToken(rawToken),
            expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
          },
        });
        return { ...current, journey };
      });

      await this.audit.log({
        tenantId: student.tenantId,
        branchId: student.homeBranchId,
        action: 'AUTH_UNIFIED_STUDENT_LOGIN_SUCCESS',
        resourceType: 'Student',
        resourceId: student.id,
        ipAddress: clientIp,
        userAgent: meta.userAgent,
        details: { app: 'ACADEMY', portal: 'STUDENT_PORTAL', result: 'SUCCESS' },
      });

      baseResult = {
        status: 'AUTHENTICATED',
        app: 'ACADEMY',
        portal: 'STUDENT_PORTAL',
        role: 'STUDENT',
        academyJourney: student.journey,
        activeTenantId: student.tenantId,
        targetPath: `/${student.journey}`,
        token: rawToken,
        student: {
          id: student.id,
          fullName: student.fullName,
          mobilePhone: student.mobilePhone,
          email: student.email,
        },
        studio: {
          id: student.organization.id,
          name: student.organization.name,
          slug: student.organization.slug,
          timezone: student.organization.timezone,
        },
      };
    }

    const needsHandoff = Boolean(currentApp && currentApp !== baseResult.app);
    if (!needsHandoff) {
      return { ...baseResult, requiresHandoff: false };
    }

    // Never expose raw session tokens in cross-origin URLs — mint single-use 60s Redis handoff code
    const handoffCode = `ho_${crypto.randomBytes(32).toString('hex')}`;
    await this.ephemeralStore.set(
      'ho',
      handoffCode,
      { destinationApp: baseResult.app, result: baseResult } satisfies StoredHandoffPayload,
      HANDOFF_TTL_SECONDS
    );

    const { token: _omitted, ...safeCrossOriginResult } = baseResult;
    return {
      ...safeCrossOriginResult,
      requiresHandoff: true,
      handoffCode,
    };
  }
}
