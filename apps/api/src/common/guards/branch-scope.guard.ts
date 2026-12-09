import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthenticatedUser } from '../decorators/current-user.decorator.js';
import { extractUserBranchScope } from '../utils/branch-scope.util.js';

export const REQUIRE_ALL_BRANCHES_KEY = 'require_all_branches';
export const RequireAllBranches = () => SetMetadata(REQUIRE_ALL_BRANCHES_KEY, true);

@Injectable()
export class BranchScopeGuard implements CanActivate {
  private readonly reflector: Reflector;

  constructor(reflector?: Reflector) {
    this.reflector = reflector || new Reflector();
  }

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{
      user?: AuthenticatedUser;
      params?: Record<string, any>;
      query?: Record<string, any>;
      body?: Record<string, any>;
    }>();

    const user = request.user;
    if (!user) {
      return true;
    }

    const scope = extractUserBranchScope(user);
    if (scope.allBranches) {
      return true;
    }

    const requireAllBranches = this.reflector.getAllAndOverride<boolean>(
      REQUIRE_ALL_BRANCHES_KEY,
      [context.getHandler(), context.getClass()]
    );

    if (requireAllBranches) {
      throw new ForbiddenException('This operation requires full multi-branch access');
    }

    const candidateBranchId =
      request.query?.branchId ||
      request.query?.homeBranchId ||
      request.body?.branchId ||
      request.body?.homeBranchId ||
      request.params?.branchId;

    if (
      typeof candidateBranchId === 'string' &&
      candidateBranchId.length > 0 &&
      !scope.allowedBranchIds.includes(candidateBranchId)
    ) {
      throw new ForbiddenException('Access denied: branch is outside your assigned branch scope');
    }

    return true;
  }
}
