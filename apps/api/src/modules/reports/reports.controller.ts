import { BadRequestException, Controller, Get, Header, NotFoundException, Param, Query, UseGuards } from '@nestjs/common';
import { REPORT_KEYS, ReportsQuerySchema, type ReportKey } from '@yogaos/contracts';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { RequireRoles } from '../../common/decorators/roles.decorator.js';
import { CurrentUser, type AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
import { ReportsService } from './reports.service.js';

const parse = (query: unknown) => {
  const result = ReportsQuerySchema.safeParse(query);
  if (!result.success) throw new BadRequestException(result.error.issues[0]?.message ?? 'Check the dates');
  return result.data;
};

@Controller('reports')
@UseGuards(AuthGuard, RolesGuard)
@RequireRoles('OWNER', 'MANAGER', 'ACCOUNTANT')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('overview')
  async overview(@CurrentUser() user: AuthenticatedUser, @Query() query: unknown) {
    if (!user.activeTenantId) throw new BadRequestException('No active organization context');
    return { success: true, data: await this.reports.overview(user, parse(query)), timestamp: new Date().toISOString() };
  }

  /** One report as a CSV file, or every report the user may see in one file with `all`. */
  @Get('export/:key')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="report.csv"')
  @Header('Cache-Control', 'no-store')
  async export(@CurrentUser() user: AuthenticatedUser, @Param('key') key: string, @Query() query: unknown) {
    if (!user.activeTenantId) throw new BadRequestException('No active organization context');
    if (key === 'all') return this.reports.exportAll(user, parse(query));
    if (!REPORT_KEYS.includes(key as ReportKey)) throw new NotFoundException('Report not found');
    return this.reports.export(user, key as ReportKey, parse(query));
  }
}
