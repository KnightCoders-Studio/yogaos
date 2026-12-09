import {
  Controller,
  Get,
  Patch,
  Query,
  Body,
  UseGuards,
  BadRequestException,
} from '@nestjs/common';
import {
  UpdateOrganizationTaxSettingsSchema,
} from '@yogaos/contracts';
import { Permissions } from '@yogaos/permissions';
import { TaxSettingsService } from './tax-settings.service.js';
import { CollectionsSummaryService } from './collections-summary.service.js';
import { RefundsService } from './refunds.service.js';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { BranchScopeGuard, RequireAllBranches } from '../../common/guards/branch-scope.guard.js';
import {
  RequireRoles,
  RequireAnyPermission,
} from '../../common/decorators/roles.decorator.js';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
import { extractUserBranchScope } from '../../common/utils/branch-scope.util.js';

@Controller('billing')
@UseGuards(AuthGuard, RolesGuard, BranchScopeGuard)
export class BillingCommonController {
  constructor(
    private readonly taxSettingsService: TaxSettingsService,
    private readonly collectionsSummaryService: CollectionsSummaryService,
    private readonly refundsService: RefundsService
  ) {}

  @Get('credit-notes')
  @RequireAnyPermission(Permissions.BILLING_VIEW_FINANCIALS, Permissions.BILLING_RECORD_PAYMENT)
  async getCreditNotes(
    @CurrentUser() user: AuthenticatedUser,
    @Query('invoiceId') invoiceId?: string,
    @Query('branchId') branchId?: string
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const notes = await this.refundsService.getCreditNotes(
      user.activeTenantId,
      invoiceId,
      extractUserBranchScope(user),
      branchId
    );
    return {
      success: true,
      data: notes,
      timestamp: new Date().toISOString(),
    };
  }

  @Get('settings/tax')
  @RequireAnyPermission(
    Permissions.ORG_MANAGE,
    Permissions.BILLING_VIEW_FINANCIALS,
    Permissions.BILLING_EXPORT_REPORTS
  )
  async getTaxSettings(@CurrentUser() user: AuthenticatedUser) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const settings = await this.taxSettingsService.getTaxSettings(user.activeTenantId);
    return {
      success: true,
      data: settings,
      timestamp: new Date().toISOString(),
    };
  }

  @Patch('settings/tax')
  @RequireRoles('OWNER', 'MANAGER')
  @RequireAllBranches()
  async updateTaxSettings(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: any
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = UpdateOrganizationTaxSettingsSchema.parse(body);
    const updated = await this.taxSettingsService.updateTaxSettings(
      user.activeTenantId,
      validated,
      user.id,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: updated,
      timestamp: new Date().toISOString(),
    };
  }

  @Get('summary/daily')
  @RequireAnyPermission(Permissions.BILLING_VIEW_FINANCIALS, Permissions.BILLING_RECORD_PAYMENT)
  async getDailySummary(
    @CurrentUser() user: AuthenticatedUser,
    @Query('date') date?: string,
    @Query('branchId') branchId?: string
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const summary = await this.collectionsSummaryService.getDailySummary(
      user.activeTenantId,
      date,
      extractUserBranchScope(user),
      branchId
    );
    return {
      success: true,
      data: summary,
      timestamp: new Date().toISOString(),
    };
  }
}
