import { BadRequestException, Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, UseGuards } from '@nestjs/common';
import { RecordEnrollmentPaymentSchema } from '@yogaos/contracts';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { BranchScopeGuard } from '../../common/guards/branch-scope.guard.js';
import { RequireRoles } from '../../common/decorators/roles.decorator.js';
import { AuthenticatedUser, CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { extractUserBranchScope } from '../../common/utils/branch-scope.util.js';
import { BatchFeesService, DEFAULT_DUE_SOON_DAYS } from './batch-fees.service.js';

/** Fees for regular (monthly) and fixed-duration class batches. */
@Controller('classes')
@UseGuards(AuthGuard, RolesGuard, BranchScopeGuard)
export class BatchFeesController {
  constructor(private readonly fees: BatchFeesService) {}

  private tenant(user: AuthenticatedUser): string {
    if (!user.activeTenantId) throw new BadRequestException('No active organization context selected');
    return user.activeTenantId;
  }

  private dueSoon(raw: unknown): number {
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 && n <= 60 ? Math.floor(n) : DEFAULT_DUE_SOON_DAYS;
  }

  @Get('fees/due')
  @RequireRoles('OWNER', 'MANAGER', 'RECEPTIONIST', 'ACCOUNTANT')
  async feesDue(@CurrentUser() user: AuthenticatedUser, @Query('dueSoonDays') dueSoonDays?: string) {
    const data = await this.fees.feesDue(this.tenant(user), extractUserBranchScope(user), this.dueSoon(dueSoonDays));
    return { success: true, data, timestamp: new Date().toISOString() };
  }

  @Get('batches/:batchId/fees')
  @RequireRoles('OWNER', 'MANAGER', 'RECEPTIONIST', 'ACCOUNTANT')
  async batchFees(@CurrentUser() user: AuthenticatedUser, @Param('batchId') batchId: string, @Query('dueSoonDays') dueSoonDays?: string) {
    const data = await this.fees.batchFees(this.tenant(user), batchId, extractUserBranchScope(user), this.dueSoon(dueSoonDays));
    return { success: true, data, timestamp: new Date().toISOString() };
  }

  @Get('enrollments/:id/payments')
  @RequireRoles('OWNER', 'MANAGER', 'RECEPTIONIST', 'ACCOUNTANT')
  async payments(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    const data = await this.fees.listPayments(this.tenant(user), id, extractUserBranchScope(user));
    return { success: true, data, timestamp: new Date().toISOString() };
  }

  @Post('enrollments/:id/payments')
  @HttpCode(HttpStatus.CREATED)
  @RequireRoles('OWNER', 'MANAGER', 'RECEPTIONIST', 'ACCOUNTANT')
  async recordPayment(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() body: unknown) {
    const dto = RecordEnrollmentPaymentSchema.parse(body);
    const data = await this.fees.recordPayment(this.tenant(user), id, dto, user.id, extractUserBranchScope(user));
    return { success: true, data, timestamp: new Date().toISOString() };
  }
}
