import {
  Injectable,
  ConflictException,
  UnauthorizedException,
  ForbiddenException,
  NotFoundException,
  BadRequestException,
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
import { CryptoService } from '../../common/services/crypto.service.js';
import { AuditService } from '../../common/services/audit.service.js';

@Injectable()
export class AuthService {
  constructor(
    private readonly crypto: CryptoService,
    private readonly audit: AuditService
  ) {}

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
    const user = await prisma.user.findUnique({
      where: { email: data.email.toLowerCase() },
      include: {
        credentials: {
          where: { type: 'PASSWORD' },
        },
        memberships: {
          where: { status: 'ACTIVE' },
          include: {
            organization: true,
            customRole: true,
            branchAccesses: { select: { branchId: true } },
          },
        },
      },
    });

    if (!user || user.credentials.length === 0) {
      await this.audit.log({
        action: 'AUTH_LOGIN_FAILED',
        resourceType: 'User',
        ipAddress: meta.ip,
        userAgent: meta.userAgent,
        details: { email: data.email },
      });
      throw new UnauthorizedException('Invalid email or password');
    }

    const credential = user.credentials[0];
    const passwordMatch = await this.crypto.comparePassword(data.password, credential.secretHash);

    if (!passwordMatch) {
      await this.audit.log({
        userId: user.id,
        action: 'AUTH_LOGIN_FAILED',
        resourceType: 'User',
        resourceId: user.id,
        ipAddress: meta.ip,
        userAgent: meta.userAgent,
      });
      throw new UnauthorizedException('Invalid email or password');
    }

    if (user.deletedAt) {
      throw new UnauthorizedException('Account has been deactivated');
    }

    const sessionToken = this.crypto.generateRandomToken();
    const tokenHash = this.crypto.hashToken(sessionToken);
    const activeTenantId = user.memberships.length > 0 ? user.memberships[0].tenantId : null;

    await prisma.session.create({
      data: {
        userId: user.id,
        tokenHash,
        activeTenantId,
        userAgent: meta.userAgent || null,
        ipAddress: meta.ip || null,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), // 7 days
      },
    });

    await this.audit.log({
      userId: user.id,
      tenantId: activeTenantId,
      action: 'AUTH_LOGIN_SUCCESS',
      resourceType: 'User',
      resourceId: user.id,
      ipAddress: meta.ip,
      userAgent: meta.userAgent,
    });

    return {
      user: this.mapUserProfile(user),
      token: sessionToken,
      activeTenantId,
      memberships: user.memberships.map((m) => this.mapMembershipSummary(m)),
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
          where: { status: 'ACTIVE' },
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

    const isDev = process.env.NODE_ENV !== 'production';
    return {
      message: 'If an account exists for that email, a password reset link has been generated.',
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

    if (!resetRecord || resetRecord.usedAt || resetRecord.expiresAt < new Date()) {
      throw new BadRequestException('Password reset token is invalid or has expired');
    }

    const secretHash = await this.crypto.hashPassword(data.newPassword);

    await prisma.$transaction(async (tx) => {
      await tx.userCredential.updateMany({
        where: { userId: resetRecord.userId, type: 'PASSWORD' },
        data: { secretHash },
      });

      await tx.passwordResetToken.update({
        where: { id: resetRecord.id },
        data: { usedAt: new Date() },
      });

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
