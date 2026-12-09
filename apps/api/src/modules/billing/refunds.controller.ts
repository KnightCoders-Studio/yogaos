import {
  Controller,
  Get,
  Post,
  Query,
  Body,
  UseGuards,
  BadRequestException,
} from '@nestjs/common';
import {
  ProcessRefundSchema,
  RefundListQuerySchema,
} from '@yogaos/contracts';
import { Permissions } from '@yogaos/permissions';
import { RefundsService } from './refunds.service.js';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { BranchScopeGuard } from '../../common/guards/branch-scope.guard.js';
import {
  RequirePermission,
  RequireAnyPermission,
} from '../../common/decorators/roles.decorator.js';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
import { extractUserBranchScope } from '../../common/utils/branch-scope.util.js';

@Controller('billing/refunds')
@UseGuards(AuthGuard, RolesGuard, BranchScopeGuard)
export class RefundsController {
  constructor(private readonly refundsService: RefundsService) {}

  @Post()
  @RequirePermission(Permissions.BILLING_ISSUE_REFUND)
  async processRefund(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: any
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = ProcessRefundSchema.parse(body);
    const refund = await this.refundsService.processRefund(
      user.activeTenantId,
      validated,
      user.id,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: refund,
      timestamp: new Date().toISOString(),
    };
  }

  @Get()
  @RequireAnyPermission(Permissions.BILLING_VIEW_FINANCIALS, Permissions.BILLING_RECORD_PAYMENT)
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: any
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = RefundListQuerySchema.parse(query);
    const refunds = await this.refundsService.getRefunds(
      user.activeTenantId,
      validated,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: refunds,
      timestamp: new Date().toISOString(),
    };
  }
}
