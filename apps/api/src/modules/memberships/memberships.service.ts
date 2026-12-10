import {
  Injectable,
  ConflictException,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { prisma, Prisma, UserRole, MemberStatus, InvitationStatus } from '@yogaos/database';
import {
  InviteMemberRequest,
  ProvisionMemberRequest,
  UpdateMemberStatusRequest,
  OrganizationMemberDetails,
} from '@yogaos/contracts';
import {
  PermissionType,
  UserRoleType,
  resolveEffectivePermissions,
} from '@yogaos/permissions';
import { CryptoService } from '../../common/services/crypto.service.js';
import { AuditService } from '../../common/services/audit.service.js';
import { BranchScopeContext } from '../../common/utils/branch-scope.util.js';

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
        customRole: true,
        branchAccesses: { select: { branchId: true } },
      },
      orderBy: { createdAt: 'asc' },
    });

    return members.map((m) => this.mapMemberDetails(m));
  }

  async inviteMember(
    tenantId: string,
    invitedByUserId: string,
    data: InviteMemberRequest,
    meta: { ip?: string; userAgent?: string } = {},
    callerPermissions?: readonly PermissionType[],
    callerBranchScope?: BranchScopeContext
  ): Promise<{ invitationId: string; inviteToken: string; status: string }> {
    const email = data.email.toLowerCase();

    const resolvedAssignment = await this.validateRoleAssignment(
      tenantId,
      data.role as UserRole,
      data.customRoleId ?? null,
      callerPermissions
    );

    const legacyBranchIds = Array.isArray(data.branchScope) ? data.branchScope : undefined;
    const requestedAllBranches =
      data.allBranches !== undefined
        ? data.allBranches
        : legacyBranchIds && legacyBranchIds.length > 0
          ? false
          : true;
    const requestedBranchIds = data.allowedBranchIds ?? legacyBranchIds ?? [];

    const resolvedBranchAccess = await this.validateBranchAssignment(
      tenantId,
      resolvedAssignment.role,
      requestedAllBranches,
      requestedBranchIds,
      callerBranchScope
    );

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

    const invitation = await prisma.invitation.create({
      data: {
        tenantId,
        email,
        role: resolvedAssignment.role,
        customRoleId: resolvedAssignment.customRoleId,
        allBranches: resolvedBranchAccess.allBranches,
        allowedBranchIds: resolvedBranchAccess.allowedBranchIds,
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
      details: {
        email,
        role: resolvedAssignment.role,
        customRoleId: resolvedAssignment.customRoleId,
        allBranches: resolvedBranchAccess.allBranches,
        allowedBranchIds: resolvedBranchAccess.allowedBranchIds,
      },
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
    meta: { ip?: string; userAgent?: string } = {},
    callerPermissions?: readonly PermissionType[],
    callerBranchScope?: BranchScopeContext
  ): Promise<OrganizationMemberDetails> {
    const email = data.email.toLowerCase().trim();
    const resolvedAssignment = await this.validateRoleAssignment(
      tenantId,
      (data.role || 'INSTRUCTOR') as UserRole,
      data.customRoleId ?? null,
      callerPermissions
    );

    const resolvedBranchAccess = await this.validateBranchAssignment(
      tenantId,
      resolvedAssignment.role,
      data.allBranches ?? true,
      data.allowedBranchIds ?? [],
      callerBranchScope
    );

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
          role: resolvedAssignment.role,
          customRoleId: resolvedAssignment.customRoleId,
          allBranches: resolvedBranchAccess.allBranches,
          branchScope: resolvedBranchAccess.allBranches
            ? Prisma.JsonNull
            : resolvedBranchAccess.allowedBranchIds,
          status: MemberStatus.ACTIVE,
          ...(resolvedBranchAccess.allBranches || resolvedBranchAccess.allowedBranchIds.length === 0
            ? {}
            : {
                branchAccesses: {
                  create: resolvedBranchAccess.allowedBranchIds.map((branchId) => ({
                    branchId,
                  })),
                },
              }),
        },
        include: {
          user: true,
          customRole: true,
          branchAccesses: { select: { branchId: true } },
        },
      });

      if (resolvedAssignment.role === 'INSTRUCTOR') {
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
      details: {
        email,
        role: member.role,
        customRoleId: member.customRoleId,
        allBranches: resolvedBranchAccess.allBranches,
        allowedBranchIds: resolvedBranchAccess.allowedBranchIds,
      },
    });

    return this.mapMemberDetails(member);
  }

  async acceptInvitation(
    userId: string,
    inviteToken: string,
    meta: { ip?: string; userAgent?: string } = {}
  ): Promise<{ tenantId: string; role: string; customRoleId?: string | null; allBranches: boolean }> {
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

    if (user.email.toLowerCase() !== invitation.email.toLowerCase()) throw new ForbiddenException('Invitation belongs to a different email address');

    const effectiveAllBranches =
      invitation.role === UserRole.OWNER ? true : invitation.allBranches;

    let validBranchIds: string[] = [];
    if (!effectiveAllBranches && invitation.allowedBranchIds.length > 0) {
      const branches = await prisma.branch.findMany({
        where: {
          tenantId: invitation.tenantId,
          id: { in: invitation.allowedBranchIds },
          deletedAt: null,
        },
        select: { id: true },
      });
      validBranchIds = branches.map((b) => b.id);
    }

    const finalAllBranches = effectiveAllBranches || validBranchIds.length === 0;

    const member = await prisma.$transaction(async (tx) => {
      const newMember = await tx.organizationMember.create({
        data: {
          tenantId: invitation.tenantId,
          userId,
          role: invitation.role,
          customRoleId: invitation.role === UserRole.OWNER ? null : invitation.customRoleId,
          allBranches: finalAllBranches,
          branchScope: finalAllBranches ? Prisma.JsonNull : validBranchIds,
          status: 'ACTIVE' as MemberStatus,
          ...(finalAllBranches
            ? {}
            : {
                branchAccesses: {
                  create: validBranchIds.map((branchId) => ({ branchId })),
                },
              }),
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
      details: {
        role: member.role,
        customRoleId: member.customRoleId,
        allBranches: finalAllBranches,
        allowedBranchIds: validBranchIds,
      },
    });

    return {
      tenantId: member.tenantId,
      role: member.role,
      customRoleId: member.customRoleId,
      allBranches: finalAllBranches,
    };
  }

  async updateMemberStatus(
    tenantId: string,
    memberId: string,
    currentUserId: string,
    data: UpdateMemberStatusRequest,
    meta: { ip?: string; userAgent?: string } = {},
    callerPermissions?: readonly PermissionType[],
    callerBranchScope?: BranchScopeContext
  ): Promise<void> {
    const member = await prisma.organizationMember.findUnique({
      where: { id: memberId },
      include: {
        branchAccesses: { select: { branchId: true } },
      },
    });

    if (!member || member.tenantId !== tenantId) {
      throw new NotFoundException('Member record not found in this organization');
    }

    if (member.userId === currentUserId && member.role === 'OWNER' && data.status === 'SUSPENDED') {
      throw new BadRequestException('Studio owners cannot suspend their own membership');
    }

    const nextRole = (data.role ?? member.role) as UserRole;
    const nextStatus = (data.status ?? member.status) as MemberStatus;

    let nextCustomRoleId: string | null = member.customRoleId ?? null;
    if (data.customRoleId !== undefined) {
      nextCustomRoleId = data.customRoleId;
    } else if (data.role === UserRole.OWNER) {
      nextCustomRoleId = null;
    }

    const isChangingRoleOrCustomRole =
      data.role !== undefined || data.customRoleId !== undefined;

    const resolvedAssignment = isChangingRoleOrCustomRole
      ? await this.validateRoleAssignment(
          tenantId,
          nextRole,
          nextCustomRoleId,
          callerPermissions
        )
      : { role: nextRole, customRoleId: nextCustomRoleId };

    if (
      member.role === UserRole.OWNER &&
      callerPermissions &&
      !callerPermissions.includes('org:manage')
    ) {
      throw new ForbiddenException('Only a studio OWNER can modify another OWNER membership');
    }

    const isChangingBranchAccess =
      data.allBranches !== undefined ||
      data.allowedBranchIds !== undefined ||
      (resolvedAssignment.role === UserRole.OWNER && !member.allBranches);

    const existingBranchIds = member.branchAccesses?.map((b) => b.branchId) ?? [];
    const resolvedBranchAccess = isChangingBranchAccess
      ? await this.validateBranchAssignment(
          tenantId,
          resolvedAssignment.role,
          resolvedAssignment.role === UserRole.OWNER
            ? true
            : (data.allBranches ?? (data.allowedBranchIds ? false : member.allBranches)),
          data.allowedBranchIds ?? existingBranchIds,
          callerBranchScope
        )
      : {
          allBranches: member.allBranches,
          allowedBranchIds: existingBranchIds,
        };

    const losesActiveOwnerStanding =
      member.role === UserRole.OWNER &&
      member.status === MemberStatus.ACTIVE &&
      (resolvedAssignment.role !== UserRole.OWNER || nextStatus !== MemberStatus.ACTIVE);

    try {
      await prisma.$transaction(
        async (tx) => {
          if (losesActiveOwnerStanding) {
            const activeOwnerCount = await tx.organizationMember.count({
              where: {
                tenantId,
                role: UserRole.OWNER,
                status: MemberStatus.ACTIVE,
              },
            });

            if (activeOwnerCount <= 1) {
              throw new ConflictException(
                'Cannot demote or suspend the last active studio OWNER'
              );
            }
          }

          await tx.organizationMember.update({
            where: { id: memberId },
            data: {
              status: data.status ? nextStatus : undefined,
              role: isChangingRoleOrCustomRole ? resolvedAssignment.role : undefined,
              customRoleId: isChangingRoleOrCustomRole ? resolvedAssignment.customRoleId : undefined,
              ...(isChangingBranchAccess
                ? {
                    allBranches: resolvedBranchAccess.allBranches,
                    branchScope: resolvedBranchAccess.allBranches
                      ? Prisma.JsonNull
                      : resolvedBranchAccess.allowedBranchIds,
                  }
                : {}),
            },
          });

          if (isChangingBranchAccess) {
            await tx.organizationMemberBranch.deleteMany({
              where: { memberId },
            });
            if (
              !resolvedBranchAccess.allBranches &&
              resolvedBranchAccess.allowedBranchIds.length > 0
            ) {
              await tx.organizationMemberBranch.createMany({
                data: resolvedBranchAccess.allowedBranchIds.map((branchId) => ({
                  memberId,
                  branchId,
                })),
              });
            }
          }

          if (resolvedAssignment.role === UserRole.INSTRUCTOR) {
            const targetUser = await tx.user.findUnique({ where: { id: member.userId } });
            if (targetUser) {
              await tx.instructorProfile.upsert({
                where: { tenantId_userId: { tenantId, userId: member.userId } },
                create: {
                  tenantId,
                  userId: member.userId,
                  displayName: targetUser.fullName,
                  isActive: true,
                },
                update: { isActive: true },
              });
            }
          }
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
      );
    } catch (err) {
      if ((err as { code?: string })?.code === 'P2034') {
        throw new ConflictException('Concurrent modification on last studio OWNER; please retry');
      }
      throw err;
    }

    await this.audit.log({
      tenantId,
      userId: currentUserId,
      action: 'MEMBER_STATUS_UPDATED',
      resourceType: 'OrganizationMember',
      resourceId: memberId,
      ipAddress: meta.ip,
      userAgent: meta.userAgent,
      details: {
        targetUserId: member.userId,
        newStatus: data.status,
        newRole: resolvedAssignment.role,
        newCustomRoleId: resolvedAssignment.customRoleId,
        allBranches: resolvedBranchAccess.allBranches,
        allowedBranchIds: resolvedBranchAccess.allowedBranchIds,
      },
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

    if (member.userId === currentUserId && member.role === 'OWNER') {
      throw new BadRequestException('Studio owner cannot remove own membership from organization');
    }

    try {
      await prisma.$transaction(
        async (tx) => {
          if (member.role === UserRole.OWNER && member.status === MemberStatus.ACTIVE) {
            const activeOwnerCount = await tx.organizationMember.count({
              where: {
                tenantId,
                role: UserRole.OWNER,
                status: MemberStatus.ACTIVE,
              },
            });

            if (activeOwnerCount <= 1) {
              throw new ConflictException(
                'Cannot remove the last active studio OWNER from the organization'
              );
            }
          }

          await tx.organizationMember.delete({
            where: { id: memberId },
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
      );
    } catch (err) {
      if ((err as { code?: string })?.code === 'P2034') {
        throw new ConflictException('Concurrent modification on last studio OWNER; please retry');
      }
      throw err;
    }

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

  private async validateRoleAssignment(
    tenantId: string,
    role: UserRole,
    customRoleId: string | null,
    callerPermissions?: readonly PermissionType[]
  ): Promise<{ role: UserRole; customRoleId: string | null }> {
    if (role === UserRole.OWNER && customRoleId) {
      throw new BadRequestException('Built-in OWNER role cannot be combined with a custom role');
    }

    let customRolePermissions: readonly string[] | null = null;
    if (customRoleId) {
      const customRole = await prisma.tenantRole.findUnique({
        where: { id: customRoleId },
      });
      if (!customRole || customRole.tenantId !== tenantId) {
        throw new NotFoundException('Custom role not found in this organization');
      }
      if (customRole.baseRole === UserRole.OWNER) {
        throw new BadRequestException('Custom roles cannot target OWNER');
      }
      customRolePermissions = customRole.permissions;
    }

    if (callerPermissions) {
      const targetPermissions = resolveEffectivePermissions({
        role: role as UserRoleType,
        customRolePermissions,
      });

      for (const perm of targetPermissions) {
        if (!callerPermissions.includes(perm)) {
          throw new ForbiddenException(
            `Privilege escalation blocked: cannot assign role granting "${perm}" without holding that permission`
          );
        }
      }
    }

    return {
      role,
      customRoleId: role === UserRole.OWNER ? null : customRoleId,
    };
  }

  private async validateBranchAssignment(
    tenantId: string,
    role: UserRole,
    allBranches: boolean,
    allowedBranchIds: string[],
    callerBranchScope?: BranchScopeContext
  ): Promise<{ allBranches: boolean; allowedBranchIds: string[] }> {
    const dedupedBranchIds = Array.from(new Set(allowedBranchIds.filter(Boolean)));

    if (role === UserRole.OWNER) {
      if (!allBranches || dedupedBranchIds.length > 0) {
        throw new BadRequestException('Studio OWNER always requires access to all branches');
      }
      if (callerBranchScope && !callerBranchScope.allBranches) {
        throw new ForbiddenException('Branch-scoped admins cannot grant all-branch access');
      }
      return { allBranches: true, allowedBranchIds: [] };
    }

    if (callerBranchScope && !callerBranchScope.allBranches) {
      if (allBranches) {
        throw new ForbiddenException(
          'Branch escalation blocked: branch-scoped staff cannot grant all-branch access'
        );
      }
      for (const bid of dedupedBranchIds) {
        if (!callerBranchScope.allowedBranchIds.includes(bid)) {
          throw new ForbiddenException(
            'Branch escalation blocked: cannot assign a branch outside your own scope'
          );
        }
      }
    }

    if (allBranches) {
      return { allBranches: true, allowedBranchIds: [] };
    }

    if (dedupedBranchIds.length === 0) {
      throw new BadRequestException(
        'Select at least one studio branch when restricting a member to specific branches'
      );
    }

    const validBranches = await prisma.branch.findMany({
      where: {
        tenantId,
        id: { in: dedupedBranchIds },
        deletedAt: null,
      },
      select: { id: true },
    });

    if (validBranches.length !== dedupedBranchIds.length) {
      throw new ForbiddenException(
        'One or more specified branches do not exist in this organization'
      );
    }

    return {
      allBranches: false,
      allowedBranchIds: validBranches.map((b) => b.id),
    };
  }

  private mapMemberDetails(m: {
    id: string;
    tenantId: string;
    userId: string;
    role: UserRole;
    customRoleId: string | null;
    customRole?: { name: string; permissions: string[] } | null;
    allBranches: boolean;
    branchAccesses?: Array<{ branchId: string }>;
    status: MemberStatus;
    branchScope: unknown;
    createdAt: Date;
    user: {
      id: string;
      email: string;
      fullName: string;
      phone: string | null;
      avatarUrl: string | null;
      isEmailVerified: boolean;
      isPhoneVerified: boolean;
      isSuperAdmin?: boolean;
    };
  }): OrganizationMemberDetails {
    const effectivePermissions = resolveEffectivePermissions({
      role: m.role as UserRoleType,
      customRolePermissions: m.customRole?.permissions ?? null,
    });
    const allBranches = m.role === UserRole.OWNER ? true : m.allBranches;
    const allowedBranchIds = allBranches
      ? []
      : (m.branchAccesses?.map((b) => b.branchId) ?? []);

    return {
      id: m.id,
      tenantId: m.tenantId,
      userId: m.userId,
      role: m.role as any,
      customRoleId: m.customRoleId,
      customRoleName: m.customRole?.name ?? null,
      effectivePermissions,
      status: m.status as any,
      allBranches,
      allowedBranchIds,
      branchScope: allBranches ? null : allowedBranchIds,
      user: {
        id: m.user.id,
        email: m.user.email,
        fullName: m.user.fullName,
        phone: m.user.phone,
        avatarUrl: m.user.avatarUrl,
        isEmailVerified: m.user.isEmailVerified,
        isPhoneVerified: m.user.isPhoneVerified,
        isSuperAdmin: m.user.isSuperAdmin,
      },
      createdAt: m.createdAt.toISOString(),
    };
  }
}
