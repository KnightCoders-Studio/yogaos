import {
  Controller,
  Get,
  Query,
  UseGuards,
  BadRequestException,
} from '@nestjs/common';
import { AuditLogListQuerySchema } from '@yogaos/contracts';
import { Permissions } from '@yogaos/permissions';
import { AuditService } from '../services/audit.service.js';
import { AuthGuard } from '../guards/auth.guard.js';
import { RolesGuard } from '../guards/roles.guard.js';
import { BranchScopeGuard } from '../guards/branch-scope.guard.js';
import { RequirePermission } from '../decorators/roles.decorator.js';
import { CurrentUser, AuthenticatedUser } from '../decorators/current-user.decorator.js';
import { extractUserBranchScope } from '../utils/branch-scope.util.js';

@Controller('audit-logs')
@UseGuards(AuthGuard, RolesGuard, BranchScopeGuard)
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @RequirePermission(Permissions.AUDIT_VIEW)
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: any
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }

    const validated = AuditLogListQuerySchema.parse(query);
    const data = await this.auditService.queryLogs(
      user.activeTenantId,
      validated,
      extractUserBranchScope(user)
    );

    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }
}
