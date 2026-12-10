import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { UserRole } from '@yogaos/database';
import { PermissionType } from '@yogaos/permissions';

export interface AuthenticatedUser {
  id: string;
  portal?: 'ACADEMY' | 'MANAGEMENT';
  canCreateStudio?: boolean;
  academyJourney?: 'student' | 'training' | 'careers';
  email: string;
  fullName: string;
  phone?: string | null;
  isSuperAdmin?: boolean;
  activeTenantId?: string | null;
  activeRole?: UserRole | null;
  customRoleId?: string | null;
  customRoleName?: string | null;
  effectivePermissions?: PermissionType[];
  allBranches?: boolean;
  allowedBranchIds?: string[];
  sessionId: string;
}

export const CurrentUser = createParamDecorator(
  (data: unknown, ctx: ExecutionContext): AuthenticatedUser | undefined => {
    const request = ctx.switchToHttp().getRequest();
    return request.user;
  }
);
