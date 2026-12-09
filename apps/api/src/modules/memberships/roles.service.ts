import {
  Injectable,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { prisma, UserRole } from '@yogaos/database';
import {
  CreateTenantRoleRequest,
  UpdateTenantRoleRequest,
  TenantRoleDetails,
} from '@yogaos/contracts';
import {
  Permissions,
  PermissionType,
  PermissionCatalog,
  RolePermissionsMap,
  isStaffPermission,
  resolveEffectivePermissions,
  UserRoleType,
} from '@yogaos/permissions';
import { AuditService } from '../../common/services/audit.service.js';

const RESERVED_SLUGS = new Set([
  'owner',
  'manager',
  'instructor',
  'receptionist',
  'therapist',
  'accountant',
  'super_admin',
  'super-admin',
  'student',
]);

@Injectable()
export class RolesService {
  constructor(private readonly audit: AuditService) {}

  getPermissionCatalog(callerPermissions: readonly PermissionType[]) {
    return {
      catalog: PermissionCatalog,
      defaultRolePermissions: RolePermissionsMap,
      callerPermissions: [...callerPermissions],
    };
  }

  async listRoles(tenantId: string): Promise<TenantRoleDetails[]> {
    const roles = await prisma.tenantRole.findMany({
      where: { tenantId },
      include: {
        _count: {
          select: { members: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    return roles.map((r) => this.mapRoleDetails(r));
  }

  async getRole(tenantId: string, roleId: string): Promise<TenantRoleDetails> {
    const role = await prisma.tenantRole.findUnique({
      where: { id: roleId },
      include: {
        _count: {
          select: { members: true },
        },
      },
    });

    if (!role || role.tenantId !== tenantId) {
      throw new NotFoundException('Custom role not found in this organization');
    }

    return this.mapRoleDetails(role);
  }

  async createRole(
    tenantId: string,
    callerUserId: string,
    callerPermissions: readonly PermissionType[],
    data: CreateTenantRoleRequest,
    meta: { ip?: string; userAgent?: string } = {}
  ): Promise<TenantRoleDetails> {
    const baseRole = (data.baseRole ?? 'RECEPTIONIST') as UserRole;
    if (baseRole === UserRole.OWNER) {
      throw new ForbiddenException('Built-in OWNER role cannot be cloned or customized');
    }

    const validatedPermissions = this.validateAndDedupePermissions(
      data.permissions,
      baseRole,
      callerPermissions
    );

    const slug = this.normalizeSlug(data.slug || data.name);
    if (!slug || slug.length < 2) {
      throw new BadRequestException('Role slug must contain at least 2 alphanumeric characters');
    }
    if (RESERVED_SLUGS.has(slug)) {
      throw new BadRequestException(`Slug "${slug}" is reserved for built-in roles`);
    }

    const existing = await prisma.tenantRole.findUnique({
      where: {
        tenantId_slug: {
          tenantId,
          slug,
        },
      },
    });

    if (existing) {
      throw new ConflictException(`A custom role with slug "${slug}" already exists`);
    }

    const created = await prisma.tenantRole.create({
      data: {
        tenantId,
        name: data.name.trim(),
        slug,
        description: data.description?.trim() || null,
        baseRole,
        permissions: validatedPermissions,
      },
      include: {
        _count: {
          select: { members: true },
        },
      },
    });

    await this.audit.log({
      tenantId,
      userId: callerUserId,
      action: 'TENANT_ROLE_CREATED',
      resourceType: 'TenantRole',
      resourceId: created.id,
      ipAddress: meta.ip,
      userAgent: meta.userAgent,
      details: {
        name: created.name,
        slug: created.slug,
        baseRole: created.baseRole,
        permissions: created.permissions,
      },
    });

    return this.mapRoleDetails(created);
  }

  async updateRole(
    tenantId: string,
    roleId: string,
    callerUserId: string,
    callerPermissions: readonly PermissionType[],
    data: UpdateTenantRoleRequest,
    meta: { ip?: string; userAgent?: string } = {}
  ): Promise<TenantRoleDetails> {
    const existing = await prisma.tenantRole.findUnique({
      where: { id: roleId },
    });

    if (!existing || existing.tenantId !== tenantId) {
      throw new NotFoundException('Custom role not found in this organization');
    }

    const targetBaseRole = (data.baseRole ?? existing.baseRole) as UserRole;
    if (targetBaseRole === UserRole.OWNER) {
      throw new ForbiddenException('Built-in OWNER role cannot be assigned as a custom baseRole');
    }

    const targetPermissions = data.permissions ?? existing.permissions;
    const validatedPermissions = this.validateAndDedupePermissions(
      targetPermissions,
      targetBaseRole,
      callerPermissions
    );

    const updated = await prisma.tenantRole.update({
      where: { id: roleId },
      data: {
        name: data.name ? data.name.trim() : undefined,
        description:
          data.description !== undefined ? data.description?.trim() || null : undefined,
        baseRole: data.baseRole ? (data.baseRole as UserRole) : undefined,
        permissions: data.permissions ? validatedPermissions : undefined,
      },
      include: {
        _count: {
          select: { members: true },
        },
      },
    });

    await this.audit.log({
      tenantId,
      userId: callerUserId,
      action: 'TENANT_ROLE_UPDATED',
      resourceType: 'TenantRole',
      resourceId: updated.id,
      ipAddress: meta.ip,
      userAgent: meta.userAgent,
      details: {
        name: updated.name,
        baseRole: updated.baseRole,
        permissions: updated.permissions,
      },
    });

    return this.mapRoleDetails(updated);
  }

  async deleteRole(
    tenantId: string,
    roleId: string,
    callerUserId: string,
    meta: { ip?: string; userAgent?: string } = {}
  ): Promise<void> {
    const existing = await prisma.tenantRole.findUnique({
      where: { id: roleId },
      include: {
        _count: {
          select: { members: true },
        },
      },
    });

    if (!existing || existing.tenantId !== tenantId) {
      throw new NotFoundException('Custom role not found in this organization');
    }

    if (existing._count.members > 0) {
      throw new ConflictException(
        'Cannot delete a custom role while staff members are assigned to it. Reassign those members first.'
      );
    }

    await prisma.tenantRole.delete({
      where: { id: roleId },
    });

    await this.audit.log({
      tenantId,
      userId: callerUserId,
      action: 'TENANT_ROLE_DELETED',
      resourceType: 'TenantRole',
      resourceId: roleId,
      ipAddress: meta.ip,
      userAgent: meta.userAgent,
      details: { name: existing.name, slug: existing.slug },
    });
  }

  private validateAndDedupePermissions(
    requested: readonly string[],
    baseRole: UserRole,
    callerPermissions: readonly PermissionType[]
  ): PermissionType[] {
    const deduped: PermissionType[] = [];
    const seen = new Set<string>();

    for (const rawPerm of requested) {
      if (!isStaffPermission(rawPerm)) {
        throw new BadRequestException(`Invalid or unknown permission "${rawPerm}"`);
      }
      if (!callerPermissions.includes(rawPerm)) {
        throw new ForbiddenException(
          `Privilege escalation blocked: caller does not hold permission "${rawPerm}"`
        );
      }
      if (
        baseRole === UserRole.ACCOUNTANT &&
        (rawPerm === Permissions.STUDENT_HEALTH_VIEW || rawPerm.startsWith('therapy:'))
      ) {
        throw new ForbiddenException(
          `ACCOUNTANT roles cannot hold health or therapy permission "${rawPerm}"`
        );
      }
      if (!seen.has(rawPerm)) {
        seen.add(rawPerm);
        deduped.push(rawPerm);
      }
    }

    if (deduped.length === 0) {
      throw new BadRequestException('A custom role must grant at least one permission');
    }

    return deduped;
  }

  private normalizeSlug(raw: string): string {
    return raw
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  private mapRoleDetails(role: {
    id: string;
    tenantId: string;
    name: string;
    slug: string;
    description: string | null;
    baseRole: UserRole;
    permissions: string[];
    createdAt: Date;
    updatedAt: Date;
    _count?: { members: number };
  }): TenantRoleDetails {
    return {
      id: role.id,
      tenantId: role.tenantId,
      name: role.name,
      slug: role.slug,
      description: role.description,
      baseRole: role.baseRole as any,
      permissions: resolveEffectivePermissions({
        role: role.baseRole as UserRoleType,
        customRolePermissions: role.permissions,
      }),
      memberCount: role._count?.members ?? 0,
      createdAt: role.createdAt.toISOString(),
      updatedAt: role.updatedAt.toISOString(),
    };
  }
}
