import { AsyncLocalStorage } from 'async_hooks';
import { Injectable } from '@nestjs/common';
import { UserRole } from '@yogaos/database';
import { PermissionType } from '@yogaos/permissions';

export interface BranchScopeData {
  allBranches: boolean;
  allowedBranchIds: string[];
}

export interface TenantContext {
  userId?: string;
  tenantId?: string;
  userRole?: UserRole;
  customRoleId?: string | null;
  effectivePermissions?: PermissionType[];
  branchScope?: BranchScopeData;
  actorType?: 'USER' | 'SYSTEM_WORKER';
  isSuperAdmin?: boolean;
  sessionId?: string;
}

const asyncLocalStorage = new AsyncLocalStorage<TenantContext>();

@Injectable()
export class TenantContextService {
  run<R>(context: TenantContext, callback: () => R): R {
    return asyncLocalStorage.run(context, callback);
  }

  enterWith(context: TenantContext): void {
    asyncLocalStorage.enterWith(context);
  }

  get(): TenantContext {
    return asyncLocalStorage.getStore() || {};
  }

  getTenantId(): string | undefined {
    return asyncLocalStorage.getStore()?.tenantId;
  }

  getUserId(): string | undefined {
    return asyncLocalStorage.getStore()?.userId;
  }

  getUserRole(): UserRole | undefined {
    return asyncLocalStorage.getStore()?.userRole;
  }

  getEffectivePermissions(): PermissionType[] {
    return asyncLocalStorage.getStore()?.effectivePermissions ?? [];
  }

  getBranchScope(): BranchScopeData {
    return (
      asyncLocalStorage.getStore()?.branchScope ?? {
        allBranches: true,
        allowedBranchIds: [],
      }
    );
  }
}

export const tenantContext = new TenantContextService();
