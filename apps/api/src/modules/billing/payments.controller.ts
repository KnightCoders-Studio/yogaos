import {
  Controller,
  Get,
  Post,
  Param,
  Query,
  Body,
  UseGuards,
  BadRequestException,
  Res,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import {
  RecordPaymentRequest,
  RecordPaymentSchema,
  PaymentListQuerySchema,
} from '@yogaos/contracts';
import { Permissions } from '@yogaos/permissions';
import { PaymentsService } from './payments.service.js';
import { feeBill } from './bill-documents.js';
import { sendBill } from './send-bill.js';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { BranchScopeGuard } from '../../common/guards/branch-scope.guard.js';
import {
  RequirePermission,
  RequireAnyPermission,
} from '../../common/decorators/roles.decorator.js';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
import { extractUserBranchScope } from '../../common/utils/branch-scope.util.js';

@Controller('billing/payments')
@UseGuards(AuthGuard, RolesGuard, BranchScopeGuard)
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Get()
  @RequireAnyPermission(Permissions.BILLING_VIEW_FINANCIALS, Permissions.BILLING_RECORD_PAYMENT)
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: any
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = PaymentListQuerySchema.parse(query);
    const payments = await this.paymentsService.getPayments(
      user.activeTenantId,
      validated,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: payments,
      timestamp: new Date().toISOString(),
    };
  }

  @Get(':id')
  @RequireAnyPermission(Permissions.BILLING_VIEW_FINANCIALS, Permissions.BILLING_RECORD_PAYMENT)
  async get(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const payment = await this.paymentsService.getPayment(
      user.activeTenantId,
      id,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: payment,
      timestamp: new Date().toISOString(),
    };
  }

  /** Invoice of a fee that was collected without a separate invoice. */
  @Get(':id/pdf')
  @RequireAnyPermission(Permissions.BILLING_VIEW_FINANCIALS, Permissions.BILLING_RECORD_PAYMENT)
  async downloadPdf(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Res() reply: FastifyReply) {
    if (!user.activeTenantId) throw new BadRequestException('No active organization context selected');
    return sendBill(reply, await feeBill(user.activeTenantId, id, { branchScope: extractUserBranchScope(user) }));
  }

  @Get('student/:studentId')
  @RequireAnyPermission(Permissions.BILLING_VIEW_FINANCIALS, Permissions.BILLING_RECORD_PAYMENT)
  async getStudentPayments(
    @CurrentUser() user: AuthenticatedUser,
    @Param('studentId') studentId: string
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const payments = await this.paymentsService.getStudentPayments(
      user.activeTenantId,
      studentId,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: payments,
      timestamp: new Date().toISOString(),
    };
  }

  @Post()
  @RequirePermission(Permissions.BILLING_RECORD_PAYMENT)
  async record(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: RecordPaymentRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = RecordPaymentSchema.parse(body);
    const payment = await this.paymentsService.recordPayment(
      user.activeTenantId,
      validated,
      user.id,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: payment,
      timestamp: new Date().toISOString(),
    };
  }
}
