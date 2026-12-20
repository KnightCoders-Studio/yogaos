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
  CreateInvoiceRequest,
  CreateInvoiceSchema,
  InvoiceListQuerySchema,
} from '@yogaos/contracts';
import { Permissions } from '@yogaos/permissions';
import { InvoicesService } from './invoices.service.js';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { BranchScopeGuard } from '../../common/guards/branch-scope.guard.js';
import {
  RequirePermission,
  RequireAnyPermission,
} from '../../common/decorators/roles.decorator.js';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
import { extractUserBranchScope } from '../../common/utils/branch-scope.util.js';

@Controller('billing/invoices')
@UseGuards(AuthGuard, RolesGuard, BranchScopeGuard)
export class InvoicesController {
  constructor(private readonly invoicesService: InvoicesService) {}

  @Get()
  @RequireAnyPermission(Permissions.BILLING_VIEW_FINANCIALS, Permissions.BILLING_RECORD_PAYMENT)
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: any
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = InvoiceListQuerySchema.parse(query);
    const invoices = await this.invoicesService.getInvoices(
      user.activeTenantId,
      validated,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: invoices,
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
    const invoice = await this.invoicesService.getInvoice(
      user.activeTenantId,
      id,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: invoice,
      timestamp: new Date().toISOString(),
    };
  }

  @Get(':id/pdf')
  @RequireAnyPermission(Permissions.BILLING_VIEW_FINANCIALS, Permissions.BILLING_RECORD_PAYMENT)
  async downloadPdf(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Res() reply: FastifyReply) {
    if (!user.activeTenantId) throw new BadRequestException('No active organization context selected');
    const { invoice, pdf } = await this.invoicesService.getInvoicePdf(user.activeTenantId, id, extractUserBranchScope(user));
    const filename = `invoice-${invoice.invoiceNumber.replace(/[^A-Za-z0-9._-]/g, '-')}.pdf`;
    return reply.header('Content-Type', 'application/pdf')
      .header('Content-Disposition', `attachment; filename="${filename}"`)
      .header('Cache-Control', 'private, no-store')
      .send(Buffer.from(pdf));
  }

  @Post()
  @RequirePermission(Permissions.BILLING_RECORD_PAYMENT)
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: CreateInvoiceRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = CreateInvoiceSchema.parse(body);
    const invoice = await this.invoicesService.createInvoice(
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

  @Post(':id/void')
  @RequirePermission(Permissions.BILLING_ISSUE_REFUND)
  async void(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body('reason') reason: string
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    if (typeof reason !== 'string' || reason.trim().length < 3) {
      throw new BadRequestException('A reason of at least 3 characters is required to void an invoice');
    }
    if (reason.trim().length > 500) {
      throw new BadRequestException('Void reason must be at most 500 characters');
    }
    const invoice = await this.invoicesService.voidInvoice(
      user.activeTenantId,
      id,
      reason.trim(),
      user.id,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: invoice,
      timestamp: new Date().toISOString(),
    };
  }
}
