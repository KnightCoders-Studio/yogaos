import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Req,
  UseGuards,
  BadRequestException,
} from '@nestjs/common';
import { FastifyRequest } from 'fastify';
import {
  CreateTenantRoleRequest,
  CreateTenantRoleRequestSchema,
  UpdateTenantRoleRequest,
  UpdateTenantRoleRequestSchema,
} from '@yogaos/contracts';
import { Permissions, resolveEffectivePermissions, UserRoleType } from '@yogaos/permissions';
import { RolesService } from './roles.service.js';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import {
  RequirePermission,
  RequireAnyPermission,
} from '../../common/decorators/roles.decorator.js';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';

@Controller('organizations/roles')
@UseGuards(AuthGuard, RolesGuard)
export class RolesController {
  constructor(private readonly rolesService: RolesService) {}

  private getCallerPermissions(user: AuthenticatedUser) {
    return (
      user.effectivePermissions ??
      resolveEffectivePermissions({ role: (user.activeRole || 'RECEPTIONIST') as UserRoleType })
    );
  }

  @Get('permissions')
  @RequireAnyPermission(Permissions.ROLES_MANAGE, Permissions.STAFF_INVITE)
  getPermissionsCatalog(@CurrentUser() user: AuthenticatedUser) {
    if (!user.activeTenantId) {
      throw new BadRequestException('Active organization context required');
    }
    const data = this.rolesService.getPermissionCatalog(this.getCallerPermissions(user));
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }

  @Get()
  @RequireAnyPermission(Permissions.ROLES_MANAGE, Permissions.STAFF_INVITE)
  async listRoles(@CurrentUser() user: AuthenticatedUser) {
    if (!user.activeTenantId) {
      throw new BadRequestException('Active organization context required');
    }
    const data = await this.rolesService.listRoles(user.activeTenantId);
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }

  @Get(':id')
  @RequireAnyPermission(Permissions.ROLES_MANAGE, Permissions.STAFF_INVITE)
  async getRole(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') roleId: string
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('Active organization context required');
    }
    const data = await this.rolesService.getRole(user.activeTenantId, roleId);
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }

  @Post()
  @RequirePermission(Permissions.ROLES_MANAGE)
  async createRole(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: CreateTenantRoleRequest,
    @Req() req: FastifyRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('Active organization context required');
    }
    const validated = CreateTenantRoleRequestSchema.parse(body);
    const data = await this.rolesService.createRole(
      user.activeTenantId,
      user.id,
      this.getCallerPermissions(user),
      validated,
      {
        ip: req.ip,
        userAgent: req.headers['user-agent'],
      }
    );
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }

  @Patch(':id')
  @RequirePermission(Permissions.ROLES_MANAGE)
  async updateRole(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') roleId: string,
    @Body() body: UpdateTenantRoleRequest,
    @Req() req: FastifyRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('Active organization context required');
    }
    const validated = UpdateTenantRoleRequestSchema.parse(body);
    const data = await this.rolesService.updateRole(
      user.activeTenantId,
      roleId,
      user.id,
      this.getCallerPermissions(user),
      validated,
      {
        ip: req.ip,
        userAgent: req.headers['user-agent'],
      }
    );
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }

  @Delete(':id')
  @RequirePermission(Permissions.ROLES_MANAGE)
  async deleteRole(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') roleId: string,
    @Req() req: FastifyRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('Active organization context required');
    }
    await this.rolesService.deleteRole(user.activeTenantId, roleId, user.id, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
    return {
      success: true,
      message: 'Custom role deleted',
      timestamp: new Date().toISOString(),
    };
  }
}
