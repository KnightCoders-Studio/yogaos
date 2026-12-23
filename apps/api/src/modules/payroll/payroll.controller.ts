import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Query,
  Body,
  UseGuards,
  HttpCode,
  HttpStatus,
  BadRequestException,
} from '@nestjs/common';
import {
  UpdateInstructorCompensationRequest,
  UpdateInstructorCompensationSchema,
  CreateTeacherPayoutRequest,
  CreateTeacherPayoutSchema,
  MarkTeacherPayoutPaidRequest,
  MarkTeacherPayoutPaidSchema,
  CreateStudentFeeChallanRequest,
  CreateStudentFeeChallanSchema,
  CollectStudentFeeRequest,
  CollectStudentFeeSchema,
} from '@yogaos/contracts';
import { Permissions } from '@yogaos/permissions';
import { PayrollService } from './payroll.service.js';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { BranchScopeGuard } from '../../common/guards/branch-scope.guard.js';
import {
  RequireRoles,
  RequirePermission,
} from '../../common/decorators/roles.decorator.js';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
import { extractUserBranchScope } from '../../common/utils/branch-scope.util.js';

@Controller('payroll')
@UseGuards(AuthGuard, RolesGuard, BranchScopeGuard)
export class PayrollController {
  constructor(private readonly payrollService: PayrollService) {}

  @Get('overview')
  @RequirePermission(Permissions.PAYROLL_VIEW)
  async getOverview(
    @CurrentUser() user: AuthenticatedUser,
    @Query('periodStart') periodStart?: string,
    @Query('periodEnd') periodEnd?: string,
    @Query('branchId') branchId?: string
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const data = await this.payrollService.getOverview(
      user.activeTenantId,
      periodStart,
      periodEnd,
      extractUserBranchScope(user),
      branchId
    );
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }

  @Get('my-payouts')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST')
  async getMyPayouts(@CurrentUser() user: AuthenticatedUser) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const data = await this.payrollService.getMyPayroll(
      user.activeTenantId,
      user.id,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }

  @Patch('teachers/:instructorId/compensation')
  @RequirePermission(Permissions.PAYROLL_MANAGE)
  async updateTeacherCompensation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('instructorId') instructorId: string,
    @Body() body: UpdateInstructorCompensationRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = UpdateInstructorCompensationSchema.parse(body);
    const updated = await this.payrollService.updateTeacherCompensation(
      user.activeTenantId,
      instructorId,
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

  @Post('teachers/payouts')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission(Permissions.PAYROLL_MANAGE)
  async createTeacherPayout(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: CreateTeacherPayoutRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = CreateTeacherPayoutSchema.parse(body);
    const payout = await this.payrollService.createTeacherPayout(
      user.activeTenantId,
      validated,
      user.id,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: payout,
      timestamp: new Date().toISOString(),
    };
  }

  @Post('teachers/payouts/:id/pay')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(Permissions.PAYROLL_MANAGE)
  async markPayoutPaid(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: MarkTeacherPayoutPaidRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = MarkTeacherPayoutPaidSchema.parse(body);
    const paid = await this.payrollService.markPayoutPaid(
      user.activeTenantId,
      id,
      validated,
      user.id,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: paid,
      timestamp: new Date().toISOString(),
    };
  }

  @Post('teachers/payouts/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(Permissions.PAYROLL_MANAGE)
  async cancelPayout(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const data = await this.payrollService.cancelPayout(user.activeTenantId, id, user.id, extractUserBranchScope(user));
    return { success: true, data, timestamp: new Date().toISOString() };
  }

  @Post('students/fee-challan')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission(Permissions.BILLING_RECORD_PAYMENT)
  async createFeeChallan(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: CreateStudentFeeChallanRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = CreateStudentFeeChallanSchema.parse(body);
    const invoice = await this.payrollService.createStudentFeeChallan(
      user.activeTenantId,
      validated,
      user.id,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: invoice,
      timestamp: new Date().toISOString(),
    };
  }

  @Post('students/collect')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission(Permissions.BILLING_RECORD_PAYMENT)
  async collectStudentFee(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: CollectStudentFeeRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = CollectStudentFeeSchema.parse(body);
    const receipt = await this.payrollService.collectStudentFee(
      user.activeTenantId,
      validated,
      user.id,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: receipt,
      timestamp: new Date().toISOString(),
    };
  }
}
