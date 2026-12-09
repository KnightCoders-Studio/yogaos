import { Injectable } from '@nestjs/common';
import { prisma } from '@yogaos/database';
import { getLogger } from '@yogaos/logger';
import { AuditLogListQuery } from '@yogaos/contracts';
import { applyBranchFilter, BranchScopeContext } from '../utils/branch-scope.util.js';

const logger = getLogger('AuditService');

export interface LogAuditEventParams {
  tenantId?: string | null;
  branchId?: string | null;
  userId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  details?: Record<string, unknown> | null;
}

@Injectable()
export class AuditService {
  async log(params: LogAuditEventParams): Promise<void> {
    try {
      await prisma.auditLog.create({
        data: {
          tenantId: params.tenantId || null,
          branchId: params.branchId || null,
          userId: params.userId || null,
          action: params.action,
          resourceType: params.resourceType,
          resourceId: params.resourceId || null,
          ipAddress: params.ipAddress || null,
          userAgent: params.userAgent || null,
          details: params.details ? JSON.parse(JSON.stringify(params.details)) : undefined,
        },
      });

      logger.info(
        {
          tenantId: params.tenantId,
          branchId: params.branchId ?? undefined,
          userId: params.userId,
          action: params.action,
          resourceType: params.resourceType,
        },
        `Security Audit: ${params.action}`
      );
    } catch (err) {
      // Never let audit log failure crash the primary business transaction
      logger.error({ err, action: params.action }, 'Failed to record audit log');
    }
  }

  async queryLogs(
    tenantId: string,
    query: AuditLogListQuery = { page: 1, limit: 50 },
    branchScope?: BranchScopeContext
  ) {
    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 50));
    const skip = (page - 1) * limit;

    // Scoped callers (!allBranches) only see events stamped with their assigned branches;
    // org-wide logs (branchId = null) and other branches are strictly excluded.
    const branchWhere = applyBranchFilter('branchId', query.branchId, branchScope, false);

    const where: Record<string, any> = {
      tenantId,
      ...branchWhere,
    };

    if (query.action) {
      where.action = query.action.trim();
    }

    if (query.resourceType) {
      where.resourceType = query.resourceType.trim();
    }

    const [total, items] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        include: {
          branch: { select: { id: true, name: true } },
          user: { select: { id: true, fullName: true, email: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
    ]);

    return {
      logs: items.map((item) => ({
        id: item.id,
        tenantId: item.tenantId,
        branchId: item.branchId,
        branchName: item.branch?.name ?? null,
        userId: item.userId,
        userName: item.user?.fullName ?? null,
        userEmail: item.user?.email ?? null,
        action: item.action,
        resourceType: item.resourceType,
        resourceId: item.resourceId,
        ipAddress: item.ipAddress,
        details: item.details,
        createdAt: item.createdAt.toISOString(),
      })),
      total,
      page,
      limit,
    };
  }
}
