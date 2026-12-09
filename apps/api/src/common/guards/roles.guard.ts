import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@yogaos/database';
import {
  resolveEffectivePermissions,
  PermissionType,
  UserRoleType,
} from '@yogaos/permissions';
import {
  ROLES_KEY,
  PERMISSION_KEY,
  ANY_PERMISSION_KEY,
} from '../decorators/roles.decorator.js';
import { AuthenticatedUser } from '../decorators/current-user.decorator.js';

@Injectable()
export class RolesGuard implements CanActivate {
  private readonly reflector: Reflector;

  constructor(reflector?: Reflector) {
    this.reflector = reflector || new Reflector();
  }

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<UserRole[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const requiredPermission = this.reflector.getAllAndOverride<PermissionType>(
      PERMISSION_KEY,
      [context.getHandler(), context.getClass()]
    );

    const requiredAnyPermissions = this.reflector.getAllAndOverride<PermissionType[]>(
      ANY_PERMISSION_KEY,
      [context.getHandler(), context.getClass()]
    );

    if (
      !requiredRoles &&
      !requiredPermission &&
      (!requiredAnyPermissions || requiredAnyPermissions.length === 0)
    ) {
      return true;
    }

    const request = context.switchToHttp().getRequest<{ user?: AuthenticatedUser }>();
    const user = request.user;

    if (!user || !user.activeRole) {
      throw new ForbiddenException('Tenant organization context and active role required');
    }

    // Role check
    if (requiredRoles && !requiredRoles.includes(user.activeRole)) {
      throw new ForbiddenException(
        `Insufficient role: requires one of [${requiredRoles.join(', ')}], active role is ${user.activeRole}`
      );
    }

    const effectivePermissions =
      user.effectivePermissions ??
      resolveEffectivePermissions({ role: user.activeRole as UserRoleType });

    // Single permission check
    if (requiredPermission && !effectivePermissions.includes(requiredPermission)) {
      throw new ForbiddenException(
        `Insufficient permission: requires ${requiredPermission} for role ${user.activeRole}`
      );
    }

    // Any-of permission check
    if (
      requiredAnyPermissions &&
      requiredAnyPermissions.length > 0 &&
      !requiredAnyPermissions.some((perm) => effectivePermissions.includes(perm))
    ) {
      throw new ForbiddenException(
        `Insufficient permission: requires one of [${requiredAnyPermissions.join(', ')}] for role ${user.activeRole}`
      );
    }

    return true;
  }
}
