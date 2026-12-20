import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { FinanceQuerySchema, RecordOfflinePaymentSchema } from '@yogaos/contracts';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { RequireRoles } from '../../common/decorators/roles.decorator.js';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
import { FinanceService } from './finance.service.js';

@Controller('finance')
@UseGuards(AuthGuard, RolesGuard)
@RequireRoles('OWNER', 'ACCOUNTANT')
export class FinanceController {
  constructor(private readonly finance: FinanceService) {}

  @Get('dashboard')
  async getDashboard(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: Record<string, any>
  ) {
    if (!user.activeTenantId) throw new BadRequestException('No active organization context');
    const validated = FinanceQuerySchema.parse(query);
    const data = await this.finance.getDashboard(user.activeTenantId, validated);
    return { success: true, data, timestamp: new Date().toISOString() };
  }

  @Post('offline-payments')
  @RequireRoles('OWNER', 'ACCOUNTANT')
  async recordOfflinePayment(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: unknown
  ) {
    if (!user.activeTenantId) throw new BadRequestException('No active organization context');
    const dto = RecordOfflinePaymentSchema.parse(body);
    const data = await this.finance.recordOfflinePayment(user.activeTenantId, user.id, dto);
    return { success: true, data, timestamp: new Date().toISOString() };
  }

  @Get('exports/transactions.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="yogaos-transactions.csv"')
  async exportTransactionsCsv(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: Record<string, any>
  ) {
    if (!user.activeTenantId) throw new BadRequestException('No active organization context');
    const validated = FinanceQuerySchema.parse(query);
    return this.finance.exportTransactionsCsv(user.activeTenantId, validated);
  }

  @Get('exports/dues.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="yogaos-student-dues.csv"')
  async exportDuesCsv(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: Record<string, any>
  ) {
    if (!user.activeTenantId) throw new BadRequestException('No active organization context');
    const validated = FinanceQuerySchema.parse(query);
    return this.finance.exportDuesCsv(user.activeTenantId, validated);
  }
}
