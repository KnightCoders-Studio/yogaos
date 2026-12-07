import {
  Injectable,
  ConflictException,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { prisma, UserRole, MemberStatus, InvitationStatus } from '@yogaos/database';
import {
  InviteMemberRequest,
  ProvisionMemberRequest,
  UpdateMemberStatusRequest,
  OrganizationMemberDetails,
} from '@yogaos/contracts';
import { CryptoService } from '../../common/services/crypto.service.js';
import { AuditService } from '../../common/services/audit.service.js';

@Injectable()
export class MembershipsService {
  constructor(
    private readonly crypto: CryptoService,
    private readonly audit: AuditService
  ) {}

  async getMembers(tenantId: string): Promise<OrganizationMemberDetails[]> {
    const members = await prisma.organizationMember.findMany({
      where: { tenantId },
      include: {
        user: true,
      },
      orderBy: { createdAt: 'asc' },
    });

    return members.map((m) => ({
      id: m.id,
      tenantId: m.tenantId,
      userId: m.userId,
      role: m.role as any,
      status: m.status as any,
      branchScope: m.branchScope,
      user: {
        id: m.user.id,
        email: m.user.email,
        fullName: m.user.fullName,
        phone: m.user.phone,
        avatarUrl: m.user.avatarUrl,
        isEmailVerified: m.user.isEmailVerified,
        isPhoneVerified: m.user.isPhoneVerified,
      },
      createdAt: m.createdAt.toISOString(),
    }));
  }

  async inviteMember(
    tenantId: string,
    invitedByUserId: string,
    data: InviteMemberRequest,
    meta: { ip?: string; userAgent?: string } = {}
  ): Promise<{ invitationId: string; inviteToken: string; status: string }> {
    const email = data.email.toLowerCase();

    // 1. Check if user already exists and is already an active member of this studio
    const existingUser = await prisma.user.findUnique({
      where: { email },
      include: {
        memberships: {
          where: { tenantId },
        },
      },
    });

    if (existingUser && existingUser.memberships.length > 0) {
      throw new ConflictException('User is already a member of this organization');
    }

    const inviteToken = this.crypto.generateRandomToken();
    const tokenHash = this.crypto.hashToken(inviteToken);
    const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000); // 72 hours

    // 2. Create Invitation record
    const invitation = await prisma.invitation.create({
      data: {
        tenantId,
        email,
        role: data.role as UserRole,
        tokenHash,
        invitedByUserId,
        expiresAt,
      },
    });

    await this.audit.log({
      tenantId,
      userId: invitedByUserId,
      action: 'MEMBER_INVITED',
      resourceType: 'Invitation',
      resourceId: invitation.id,
      ipAddress: meta.ip,
      userAgent: meta.userAgent,
      details: { email, role: data.role },
    });

    return {
      invitationId: invitation.id,
      inviteToken,
      status: invitation.status,
    };
  }

  async provisionMember(
    tenantId: string,
    createdByUserId: string,
    data: ProvisionMemberRequest,
    meta: { ip?: string; userAgent?: string } = {}
  ): Promise<OrganizationMemberDetails> {
    const email = data.email.toLowerCase().trim();
    const secretHash = await this.crypto.hashPassword(data.password);

    const existingUser = await prisma.user.findUnique({
      where: { email },
      include: {
        credentials: { where: { type: 'PASSWORD' } },
        memberships: { where: { tenantId } },
      },
    });

    if (existingUser && existingUser.memberships.length > 0) {
      throw new ConflictException('A user with this email is already a member of this studio');
    }

    const member = await prisma.$transaction(async (tx) => {
      let targetUserId: string;

      if (existingUser) {
        targetUserId = existingUser.id;
        if (existingUser.credentials.length === 0) {
          await tx.userCredential.create({
            data: { userId: targetUserId, type: 'PASSWORD', secretHash },
          });
        }
      } else {
        const createdUser = await tx.user.create({
          data: {
            email,
            fullName: data.fullName.trim(),
            phone: data.phone?.trim() || null,
            isEmailVerified: true,
          },
        });
        await tx.userCredential.create({
          data: {
            userId: createdUser.id,
            type: 'PASSWORD',
            secretHash,
          },
        });
        targetUserId = createdUser.id;
      }

      const orgMember = await tx.organizationMember.create({
        data: {
          tenantId,
          userId: targetUserId,
          role: data.role as UserRole,
          status: MemberStatus.ACTIVE,
        },
        include: { user: true },
      });

      if (data.role === 'INSTRUCTOR') {
        await tx.instructorProfile.upsert({
          where: { tenantId_userId: { tenantId, userId: targetUserId } },
          create: {
            tenantId,
            userId: targetUserId,
            displayName: orgMember.user.fullName,
            isActive: true,
          },
          update: { isActive: true },
        });
      }

      return orgMember;
    });

    await this.audit.log({
      tenantId,
      userId: createdByUserId,
      action: 'MEMBER_PROVISIONED',
      resourceType: 'OrganizationMember',
      resourceId: member.id,
      ipAddress: meta.ip,
      userAgent: meta.userAgent,
      details: { email, role: data.role },
    });

    return {
      id: member.id,
      tenantId: member.tenantId,
      userId: member.userId,
      role: member.role as any,
      status: member.status as any,
      branchScope: member.branchScope,
      user: {
        id: member.user.id,
        email: member.user.email,
        fullName: member.user.fullName,
        phone: member.user.phone,
        avatarUrl: member.user.avatarUrl,
        isEmailVerified: member.user.isEmailVerified,
        isPhoneVerified: member.user.isPhoneVerified,
      },
      createdAt: member.createdAt.toISOString(),
    };
  }

  async acceptInvitation(
    userId: string,
    inviteToken: string,
    meta: { ip?: string; userAgent?: string } = {}
  ): Promise<{ tenantId: string; role: string }> {
    const tokenHash = this.crypto.hashToken(inviteToken);
    const invitation = await prisma.invitation.findUnique({
      where: { tokenHash },
      include: { organization: true },
    });

    if (!invitation || invitation.status !== 'PENDING') {
      throw new NotFoundException('Invitation token is invalid or has already been used');
    }

    if (invitation.expiresAt < new Date()) {
      await prisma.invitation.update({
        where: { id: invitation.id },
        data: { status: 'EXPIRED' as InvitationStatus },
      });
      throw new BadRequestException('Invitation has expired');
    }

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User account not found');
    }

    // Connect user as active member of this organization
    const member = await prisma.$transaction(async (tx) => {
      const newMember = await tx.organizationMember.create({
        data: {
          tenantId: invitation.tenantId,
          userId,
          role: invitation.role,
          status: 'ACTIVE' as MemberStatus,
        },
      });

      await tx.invitation.update({
        where: { id: invitation.id },
        data: {
          status: 'ACCEPTED' as InvitationStatus,
          acceptedAt: new Date(),
        },
      });

      return newMember;
    });

    await this.audit.log({
      tenantId: invitation.tenantId,
      userId,
      action: 'MEMBER_JOINED',
      resourceType: 'OrganizationMember',
      resourceId: member.id,
      ipAddress: meta.ip,
      userAgent: meta.userAgent,
      details: { role: member.role },
    });

    return {
      tenantId: member.tenantId,
      role: member.role,
    };
  }

  async updateMemberStatus(
    tenantId: string,
    memberId: string,
    currentUserId: string,
    data: UpdateMemberStatusRequest,
    meta: { ip?: string; userAgent?: string } = {}
  ): Promise<void> {
    const member = await prisma.organizationMember.findUnique({
      where: { id: memberId },
    });

    if (!member || member.tenantId !== tenantId) {
      throw new NotFoundException('Member record not found in this organization');
    }

    // Safety check: Cannot suspend yourself if you are an OWNER
    if (member.userId === currentUserId && member.role === 'OWNER' && data.status === 'SUSPENDED') {
      throw new BadRequestException('Studio owners cannot suspend their own membership');
    }

    await prisma.organizationMember.update({
      where: { id: memberId },
      data: {
        status: data.status as MemberStatus,
        role: data.role ? (data.role as UserRole) : undefined,
      },
    });

    await this.audit.log({
      tenantId,
      userId: currentUserId,
      action: 'MEMBER_STATUS_UPDATED',
      resourceType: 'OrganizationMember',
      resourceId: memberId,
      ipAddress: meta.ip,
      userAgent: meta.userAgent,
      details: { targetUserId: member.userId, newStatus: data.status, newRole: data.role },
    });
  }

  async removeMember(
    tenantId: string,
    memberId: string,
    currentUserId: string,
    meta: { ip?: string; userAgent?: string } = {}
  ): Promise<void> {
    const member = await prisma.organizationMember.findUnique({
      where: { id: memberId },
    });

    if (!member || member.tenantId !== tenantId) {
      throw new NotFoundException('Member record not found in this organization');
    }

    // Cannot remove yourself if owner
    if (member.userId === currentUserId && member.role === 'OWNER') {
      throw new BadRequestException('Studio owner cannot remove own membership from organization');
    }

    await prisma.organizationMember.delete({
      where: { id: memberId },
    });

    await this.audit.log({
      tenantId,
      userId: currentUserId,
      action: 'MEMBER_REMOVED',
      resourceType: 'OrganizationMember',
      resourceId: memberId,
      ipAddress: meta.ip,
      userAgent: meta.userAgent,
      details: { targetUserId: member.userId, removedRole: member.role },
    });
  }
}
