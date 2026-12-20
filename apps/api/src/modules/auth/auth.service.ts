import { localAuthDebugEnabled } from '../../common/security/dev-auth-policy.js';
import { appUrl, emailConfigured, sendEmail } from '../../common/services/email.js';
import {
  Injectable,
  Optional,
  ConflictException,
  UnauthorizedException,
  ForbiddenException,
  NotFoundException,
  BadRequestException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { prisma } from '@yogaos/database';
import {
  RegisterRequest,
  LoginRequest,
  AuthResponse,
  UserProfile,
  MembershipSummary,
  ForgotPasswordRequest,
  ResetPasswordRequest,
} from '@yogaos/contracts';
import { resolveEffectivePermissions, UserRoleType } from '@yogaos/permissions';
import { getLogger } from '@yogaos/logger';
import { CryptoService } from '../../common/services/crypto.service.js';
import {isJourney} from '../../common/guards/academy-role.js';
import { AuditService } from '../../common/services/audit.service.js';
import { LoginHardeningService } from './login-hardening.service.js';

// Precomputed valid bcrypt(12) hash used for constant-time comparison when email does not exist
const DUMMY_BCRYPT_HASH =
  '$2b$12$C6UzMDM.H6dfI/f/IKcEeO9gQ2pS7J6S2F5J7n0sX1pY3wR7K9n3u';

const logger = getLogger('AuthService');

@Injectable()
export class AuthService {
  private readonly loginHardening: LoginHardeningService;

  constructor(
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    @Optional() loginHardening?: LoginHardeningService
  ) {
    this.loginHardening = loginHardening || new LoginHardeningService();
  }

  async register(
    data: RegisterRequest,
    meta: { ip?: string; userAgent?: string } = {}
  ): Promise<AuthResponse> {
    const existing = await prisma.user.findUnique({
      where: { email: data.email.toLowerCase() },
    });

    if (existing) {
      throw new ConflictException('A user with this email address already exists');
    }

    const secretHash = await this.crypto.hashPassword(data.password);
    const sessionToken = this.crypto.generateRandomToken();
    const tokenHash = this.crypto.hashToken(sessionToken);

    const user = await prisma.$transaction(async (tx) => {
      const newUser = await tx.user.create({
        data: {
          email: data.email.toLowerCase(),
          fullName: data.fullName,
          phone: data.phone || null,
          canCreateStudio: data.portal === 'MANAGEMENT',
          academyJourney: data.portal === 'MANAGEMENT' ? null : data.academyJourney ?? 'student',
        },
      });

      await tx.userCredential.create({
        data: {
          userId: newUser.id,
          type: 'PASSWORD',
          secretHash,
        },
      });

      await tx.session.create({
        data: {
          userId: newUser.id,
          portal: data.portal ?? 'ACADEMY',
          tokenHash,
          userAgent: meta.userAgent || null,
          ipAddress: meta.ip || null,
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), // 7 days
        },
      });

      return newUser;
    });

    await this.audit.log({
      userId: user.id,
      action: 'AUTH_REGISTER',
      resourceType: 'User',
      resourceId: user.id,
      ipAddress: meta.ip,
      userAgent: meta.userAgent,
    });

    return {
      user: this.mapUserProfile(user),
      token: sessionToken,
      activeTenantId: null,
      memberships: [],
    };
  }

  async login(
    data: LoginRequest,
    meta: { ip?: string; userAgent?: string } = {}
  ): Promise<AuthResponse> {
    const normalizedEmail = data.email.trim().toLowerCase();
    const clientIp = meta.ip || 'unknown';

    if (await this.loginHardening.checkAcctIpBlocked(normalizedEmail, clientIp)) {
      await this.audit.log({
        action: 'AUTH_LOGIN_RATE_LIMITED_ACCT_IP',
        resourceType: 'User',
        ipAddress: clientIp,
        userAgent: meta.userAgent,
      });
      throw new HttpException(
        'Too many failed sign-in attempts from this location. Please try again later.',
        HttpStatus.TOO_MANY_REQUESTS
      );
    }

    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      include: {
        credentials: {
          where: { type: 'PASSWORD' },
        },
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

    if (!user || user.credentials.length === 0) {
      await this.crypto.comparePassword(data.password, DUMMY_BCRYPT_HASH);
      await this.loginHardening.recordFailedAttempt(normalizedEmail, clientIp);
      await this.audit.log({
        action: 'AUTH_LOGIN_FAILED',
        resourceType: 'User',
        ipAddress: clientIp,
        userAgent: meta.userAgent,
      });
      throw new UnauthorizedException('Invalid email or password');
    }

    const credential = user.credentials[0];
    const passwordMatch = await this.crypto.comparePassword(data.password, credential.secretHash);

    if (!passwordMatch) {
      await this.loginHardening.recordFailedAttempt(normalizedEmail, clientIp);
      await this.audit.log({
        userId: user.id,
        action: 'AUTH_LOGIN_FAILED',
        resourceType: 'User',
        resourceId: user.id,
        ipAddress: clientIp,
        userAgent: meta.userAgent,
      });
      throw new UnauthorizedException('Invalid email or password');
    }

    if (user.deletedAt) {
      throw new UnauthorizedException('Account has been deactivated');
    }

    // Global distributed spray step-up check: never block normal trusted IP logins
    if (await this.loginHardening.isGlobalSprayActive(normalizedEmail)) {
      const now = new Date();
      const trustedSession = await prisma.session.findFirst({
        where: {
          userId: user.id,
          ipAddress: clientIp,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        select: { id: true },
      });

      const recentChallenge = trustedSession
        ? null
        : await prisma.emailLoginChallenge.findFirst({
            where: {
              userId: user.id,
              ipAddress: clientIp,
              consumedAt: { gte: new Date(now.getTime() - 30 * 60 * 1000) },
            },
            select: { id: true },
          });

      if (!trustedSession && !recentChallenge) {
        const rawChallengeToken = this.crypto.generateRandomToken();
        const tokenHash = this.crypto.hashToken(rawChallengeToken);
        await prisma.emailLoginChallenge.create({
          data: {
            userId: user.id,
            tokenHash,
            ipAddress: clientIp,
            userAgent: meta.userAgent || null,
            expiresAt: new Date(now.getTime() + 15 * 60 * 1000),
          },
        });

        await this.audit.log({
          userId: user.id,
          action: 'AUTH_LOGIN_STEP_UP_ISSUED',
          resourceType: 'EmailLoginChallenge',
          ipAddress: clientIp,
          userAgent: meta.userAgent,
        });

        logger.info({ userId: user.id, ipAddress: clientIp }, 'Login verification challenge issued for unrecognized IP');
        if (emailConfigured()) {
          const portal = data.portal === 'MANAGEMENT' ? 'MANAGEMENT' : 'ACADEMY';
          const link = `${appUrl(portal)}/verify-sign-in?token=${encodeURIComponent(rawChallengeToken)}`;
          await sendEmail({
            to: user.email,
            toName: user.fullName,
            subject: 'Confirm your YogaOS sign-in',
            text: `Namaste ${user.fullName},\n\nSomeone is signing in to your account from a new location. If this is you, open this link on the same device within 15 minutes, then sign in again:\n\n${link}\n\nIf this was not you, change your password.\n\nYogaOS`,
          }).catch((err) => logger.warn({ err, userId: user.id }, 'Login verification email failed'));
        }

        const isDev = localAuthDebugEnabled();
        throw new UnauthorizedException({
          statusCode: HttpStatus.UNAUTHORIZED,
          code: 'EMAIL_STEP_UP_REQUIRED',
          message:
            'Additional email verification is required for this sign-in location. Check your email for the single-use verification link.',
          ...(isDev ? { challengeToken: rawChallengeToken } : {}),
        });
      }
    }

    await this.loginHardening.clearAcctIpFailures(normalizedEmail, clientIp);

    const sessionToken = this.crypto.generateRandomToken();
    const tokenHash = this.crypto.hashToken(sessionToken);
    const portal = data.portal ?? 'ACADEMY';
    if (portal === 'MANAGEMENT' && !user.memberships.length && !user.canCreateStudio) {
      const invite = await prisma.invitation.findFirst({where:{email:{equals:user.email,mode:'insensitive'},status:'PENDING',expiresAt:{gt:new Date()},organization:{deletedAt:null}}});
      if (!invite) throw new ForbiddenException('Management access requires an approved staff membership or studio owner registration.');
    }
    if(portal==='ACADEMY'){
      const requested=data.academyJourney??'student';
      if(!user.academyJourney){await prisma.user.updateMany({where:{id:user.id,academyJourney:null},data:{academyJourney:requested}});const current=await prisma.user.findUniqueOrThrow({where:{id:user.id},select:{academyJourney:true}});user.academyJourney=current.academyJourney;}
      if(user.academyJourney!==requested)throw new ForbiddenException(`This account is registered for ${user.academyJourney}. Sign in using that account type.`);
    }
    const activeTenantId = portal === 'MANAGEMENT' ? user.memberships[0]?.tenantId ?? null : null;

    await prisma.session.create({
      data: {
        userId: user.id,
        portal,
        tokenHash,
        activeTenantId,
        userAgent: meta.userAgent || null,
        ipAddress: clientIp === 'unknown' ? null : clientIp,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), // 7 days
      },
    });

    await this.audit.log({
      userId: user.id,
      tenantId: activeTenantId,
      action: 'AUTH_LOGIN_SUCCESS',
      resourceType: 'User',
      resourceId: user.id,
      ipAddress: clientIp,
      userAgent: meta.userAgent,
    });

    return {
      user: this.mapUserProfile(user),
      token: sessionToken,
      activeTenantId,
      memberships: portal === 'MANAGEMENT' ? user.memberships.map((m) => this.mapMembershipSummary(m)) : [],
    };
  }

  async verifyLoginChallenge(
    token: string,
    meta: { ip?: string; userAgent?: string } = {}
  ): Promise<{ verified: boolean; message: string }> {
    const tokenHash = this.crypto.hashToken(token);
    const challenge = await prisma.emailLoginChallenge.findUnique({
      where: { tokenHash },
    });

    if (!challenge || challenge.consumedAt || challenge.expiresAt < new Date()) {
      throw new BadRequestException('Login verification link is invalid or has expired');
    }

    if(challenge.ipAddress!==meta.ip)throw new BadRequestException('Open the verification link from the same sign-in location');
    const consumed=await prisma.emailLoginChallenge.updateMany({where:{id:challenge.id,consumedAt:null,expiresAt:{gt:new Date()}},data:{consumedAt:new Date()}});
    if(consumed.count!==1)throw new BadRequestException('Verification link already used or expired');

    await this.audit.log({
      userId: challenge.userId,
      action: 'AUTH_LOGIN_STEP_UP_VERIFIED',
      resourceType: 'EmailLoginChallenge',
      resourceId: challenge.id,
      ipAddress: meta.ip,
      userAgent: meta.userAgent,
    });

    return {
      verified: true,
      message: 'Sign-in location verified. You may now sign in again from your device.',
    };
  }

  async logout(sessionToken: string): Promise<void> {
    const tokenHash = this.crypto.hashToken(sessionToken);
    const session = await prisma.session.findUnique({
      where: { tokenHash },
    });

    if (session) {
      await prisma.session.update({
        where: { id: session.id },
        data: { revokedAt: new Date() },
      });

      await this.audit.log({
        userId: session.userId,
        tenantId: session.activeTenantId,
        action: 'AUTH_LOGOUT',
        resourceType: 'Session',
        resourceId: session.id,
      });
    }
  }

  async getProfile(userId: string): Promise<UserProfile & { memberships: MembershipSummary[] }> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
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

    if (!user) {
      throw new NotFoundException('User profile not found');
    }

    return {
      ...this.mapUserProfile(user),
      memberships: user.memberships.map((m) => this.mapMembershipSummary(m)),
    };
  }

  async switchTenant(
    userId: string,
    sessionId: string,
    targetTenantId: string,
    meta: { ip?: string; userAgent?: string } = {}
  ): Promise<{ activeTenantId: string; role: string }> {
    // 1. Validate that the user is an ACTIVE member of target organization
    const membership = await prisma.organizationMember.findUnique({
      where: {
        tenantId_userId: {
          tenantId: targetTenantId,
          userId,
        },
      },
      include: {
        organization: true,
      },
    });

    if (!membership || membership.status !== 'ACTIVE') {
      await this.audit.log({
        userId,
        tenantId: targetTenantId,
        action: 'TENANT_SWITCH_DENIED',
        resourceType: 'Organization',
        resourceId: targetTenantId,
        ipAddress: meta.ip,
        userAgent: meta.userAgent,
      });
      throw new ForbiddenException('User is not an active member of this organization');
    }

    // 2. Update session active tenant
    await prisma.session.update({
      where: { id: sessionId },
      data: { activeTenantId: targetTenantId },
    });

    await this.audit.log({
      userId,
      tenantId: targetTenantId,
      action: 'TENANT_SWITCH_SUCCESS',
      resourceType: 'Organization',
      resourceId: targetTenantId,
      ipAddress: meta.ip,
      userAgent: meta.userAgent,
    });

    return {
      activeTenantId: membership.tenantId,
      role: membership.role,
    };
  }

  async forgotPassword(
    data: ForgotPasswordRequest,
    meta: { ip?: string; userAgent?: string } = {}
  ): Promise<{ message: string; resetToken?: string }> {
    if(!localAuthDebugEnabled()&&!emailConfigured())return {message:'Password reset email delivery is not configured. Contact your administrator.'};
    const email = data.email.toLowerCase();
    const user = await prisma.user.findUnique({ where: { email } });

    if (!user || user.deletedAt) {
      // Do not leak email existence in response
      return { message: 'If an account exists for that email, a password reset link has been generated.' };
    }

    const rawToken = this.crypto.generateRandomToken();
    const tokenHash = this.crypto.hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    await prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt,
      },
    });

    await this.audit.log({
      userId: user.id,
      action: 'AUTH_PASSWORD_RESET_REQUESTED',
      resourceType: 'PasswordResetToken',
      ipAddress: meta.ip,
      userAgent: meta.userAgent,
    });

    if (emailConfigured()) {
      const portal = data.portal === 'MANAGEMENT' ? 'MANAGEMENT' : 'ACADEMY';
      const link = `${appUrl(portal)}/reset-password?token=${encodeURIComponent(rawToken)}`;
      // Delivery problems are logged, never revealed: the response must not show whether the email exists.
      await sendEmail({
        to: user.email,
        toName: user.fullName,
        subject: 'Reset your YogaOS password',
        text: `Namaste ${user.fullName},\n\nWe received a request to reset your password. Open this link within 1 hour to choose a new one:\n\n${link}\n\nIf you did not ask for this, you can ignore this email; your password stays the same.\n\nYogaOS`,
      }).catch((err) => logger.warn({ err, userId: user.id }, 'Password reset email failed'));
    }

    const isDev = localAuthDebugEnabled();
    return {
      message: 'If an account exists for that email, a password reset link has been sent.',
      ...(isDev ? { resetToken: rawToken } : {}),
    };
  }

  async resetPassword(
    data: ResetPasswordRequest,
    meta: { ip?: string; userAgent?: string } = {}
  ): Promise<{ message: string }> {
    const tokenHash = this.crypto.hashToken(data.token);
    const resetRecord = await prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!resetRecord || resetRecord.user.deletedAt || resetRecord.usedAt || resetRecord.expiresAt < new Date()) {
      throw new BadRequestException('Password reset token is invalid or has expired');
    }

    const secretHash = await this.crypto.hashPassword(data.newPassword);

    await prisma.$transaction(async (tx) => {
      const consumed = await tx.passwordResetToken.updateMany({where:{id:resetRecord.id,usedAt:null,expiresAt:{gt:new Date()}},data:{usedAt:new Date()}});
      if(consumed.count!==1)throw new BadRequestException('Password reset token is invalid or has expired');
      await tx.userCredential.updateMany({
        where: { userId: resetRecord.userId, type: 'PASSWORD' },
        data: { secretHash },
      });

      await tx.passwordResetToken.updateMany({where:{userId:resetRecord.userId,usedAt:null},data:{usedAt:new Date()}});
      await tx.studentPortalSession.updateMany({where:{student:{academyUserId:resetRecord.userId},revokedAt:null},data:{revokedAt:new Date()}});

      // Revoke active sessions on password change
      await tx.session.updateMany({
        where: { userId: resetRecord.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });

    await this.audit.log({
      userId: resetRecord.userId,
      action: 'AUTH_PASSWORD_RESET_COMPLETED',
      resourceType: 'User',
      resourceId: resetRecord.userId,
      ipAddress: meta.ip,
      userAgent: meta.userAgent,
    });

    return { message: 'Password has been reset successfully. Please sign in with your new password.' };
  }

  private mapUserProfile(user: {
    id: string;
    email: string;
    fullName: string;
    phone?: string | null;
    avatarUrl?: string | null;
    isEmailVerified: boolean;
    isPhoneVerified: boolean;
    isSuperAdmin?: boolean;
    canCreateStudio?: boolean;
    academyJourney?: string | null;
  }): UserProfile {
    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      phone: user.phone || null,
      avatarUrl: user.avatarUrl || null,
      isEmailVerified: user.isEmailVerified,
      isPhoneVerified: user.isPhoneVerified,
      isSuperAdmin: user.isSuperAdmin ?? false,
      canCreateStudio: user.canCreateStudio ?? false,
      academyJourney: isJourney(user.academyJourney)?user.academyJourney:null,
    };
  }

  private mapMembershipSummary(membership: {
    id: string;
    tenantId: string;
    role: string;
    customRoleId?: string | null;
    customRole?: { name: string; permissions: string[] } | null;
    allBranches?: boolean;
    branchAccesses?: Array<{ branchId: string }>;
    status: string;
    organization: { name: string; slug: string };
  }): MembershipSummary {
    const allBranches = membership.role === 'OWNER' ? true : membership.allBranches ?? true;
    const allowedBranchIds = allBranches
      ? []
      : (membership.branchAccesses?.map((b) => b.branchId) ?? []);
    return {
      id: membership.id,
      tenantId: membership.tenantId,
      organizationName: membership.organization.name,
      organizationSlug: membership.organization.slug,
      role: membership.role as any,
      customRoleId: membership.customRoleId ?? null,
      customRoleName: membership.customRole?.name ?? null,
      effectivePermissions: resolveEffectivePermissions({
        role: membership.role as UserRoleType,
        customRolePermissions: membership.customRole?.permissions ?? null,
      }),
      allBranches,
      allowedBranchIds,
      status: membership.status as any,
    };
  }
}
