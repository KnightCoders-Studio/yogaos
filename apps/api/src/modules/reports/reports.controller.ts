import {
  BadRequestException,
  Controller,
  Get,
  Header,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ReportsQuerySchema } from '@yogaos/contracts';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { RequireRoles } from '../../common/decorators/roles.decorator.js';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
import { ReportsService } from './reports.service.js';

@Controller('reports')
@UseGuards(AuthGuard, RolesGuard)
@RequireRoles('OWNER', 'MANAGER', 'ACCOUNTANT')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('overview')
  async getOverview(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: Record<string, any>
  ) {
    if (!user.activeTenantId) throw new BadRequestException('No active organization context');
    const validated = ReportsQuerySchema.parse(query);
    const data = await this.reports.getOverview(user.activeTenantId, validated);
    return { success: true, data, timestamp: new Date().toISOString() };
  }

  @Get('export/overview.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="yogaos-reports-overview.csv"')
  async exportOverviewCsv(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: Record<string, any>
  ) {
    if (!user.activeTenantId) throw new BadRequestException('No active organization context');
    const validated = ReportsQuerySchema.parse(query);
    return this.reports.exportOverviewCsv(user.activeTenantId, validated);
  }
}
