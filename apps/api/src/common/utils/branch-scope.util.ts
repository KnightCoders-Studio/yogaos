import { ForbiddenException } from '@nestjs/common';
import { tenantContext } from '../context/tenant-context.js';
import type { AuthenticatedUser } from '../decorators/current-user.decorator.js';

export interface BranchScopeContext {
  allBranches: boolean;
  allowedBranchIds: string[];
  instructorId?: string;
}

export const UNRESTRICTED_BRANCH_SCOPE: BranchScopeContext = {
  allBranches: true,
  allowedBranchIds: [],
};

export function extractUserBranchScope(user?: AuthenticatedUser | null): BranchScopeContext {
  if (!user) {
    return UNRESTRICTED_BRANCH_SCOPE;
  }
  return {
    allBranches: user.activeRole === 'OWNER' ? true : user.allBranches ?? true,
    allowedBranchIds: user.allowedBranchIds ?? [],
    ...(['INSTRUCTOR', 'THERAPIST'].includes(user.activeRole ?? '') ? { instructorId: user.id } : {}),
  };
}

export function assertSessionAccess(
  session: { branchId: string; instructorId: string },
  explicit?: BranchScopeContext | null,
): void {
  assertBranchAllowed(session.branchId, explicit);
  const instructorId = resolveEffectiveBranchScope(explicit).instructorId;
  if (instructorId && instructorId !== session.instructorId) {
    throw new ForbiddenException('This class is assigned to another instructor');
  }
}

export function resolveEffectiveBranchScope(
  explicit?: BranchScopeContext | null
): BranchScopeContext {
  if (explicit) {
    return explicit;
  }
  const fromContext = tenantContext.get()?.branchScope;
  if (fromContext) {
    return fromContext;
  }
  return UNRESTRICTED_BRANCH_SCOPE;
}

export function assertBranchAllowed(
  branchId: string | null | undefined,
  explicit?: BranchScopeContext | null,
  allowNullBranch = false
): void {
  const scope = resolveEffectiveBranchScope(explicit);
  if (scope.allBranches) {
    return;
  }

  if (!branchId) {
    if (!allowNullBranch) {
      throw new ForbiddenException('Access denied: operation requires full multi-branch access');
    }
    return;
  }

  if (!scope.allowedBranchIds.includes(branchId)) {
    throw new ForbiddenException('Access denied: resource belongs to an unassigned branch');
  }
}

export function assertAllBranchesAccess(
  explicit?: BranchScopeContext | null,
  actionLabel = 'This operation'
): void {
  const scope = resolveEffectiveBranchScope(explicit);
  if (!scope.allBranches) {
    throw new ForbiddenException(`${actionLabel} requires full multi-branch access`);
  }
}

export function applyBranchFilter<T extends string>(
  fieldName: T,
  requestedBranchId?: string | null,
  explicit?: BranchScopeContext | null,
  includeNullValues = false
): Record<string, any> {
  const scope = resolveEffectiveBranchScope(explicit);

  if (scope.allBranches) {
    return requestedBranchId ? { [fieldName]: requestedBranchId } : {};
  }

  if (requestedBranchId) {
    if (!scope.allowedBranchIds.includes(requestedBranchId)) {
      throw new ForbiddenException('Access denied: requested branch is outside your branch scope');
    }
    return { [fieldName]: requestedBranchId };
  }

  if (includeNullValues) {
    return {
      OR: [
        { [fieldName]: { in: scope.allowedBranchIds } },
        { [fieldName]: null },
      ],
    };
  }

  return {
    [fieldName]: { in: scope.allowedBranchIds },
  };
}
