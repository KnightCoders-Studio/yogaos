import { SetMetadata } from '@nestjs/common';
import { UserRole } from '@yogaos/database';
import { PermissionType } from '@yogaos/permissions';

export const ROLES_KEY = 'roles';
export const RequireRoles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);

export const PERMISSION_KEY = 'permission';
export const RequirePermission = (permission: PermissionType) =>
  SetMetadata(PERMISSION_KEY, permission);

export const ANY_PERMISSION_KEY = 'any_permission';
export const RequireAnyPermission = (...permissions: PermissionType[]) =>
  SetMetadata(ANY_PERMISSION_KEY, permissions);
