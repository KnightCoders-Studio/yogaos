import {
  Controller,
  Get,
  Query,
  UseGuards,
  BadRequestException,
} from '@nestjs/common';
import { DashboardAnalyticsQuerySchema, DashboardOperationsQuerySchema } from '@yogaos/contracts';
import { DashboardAnalyticsService } from './dashboard-analytics.service.js';
import { DashboardService } from './dashboard.service.js';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { BranchScopeGuard } from '../../common/guards/branch-scope.guard.js';
import { RequireRoles } from '../../common/decorators/roles.decorator.js';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';

@Controller('dashboard')
@UseGuards(AuthGuard, RolesGuard, BranchScopeGuard)
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService, private readonly analytics: DashboardAnalyticsService) {}

  @Get('analytics')
  @RequireRoles('OWNER', 'MANAGER', 'RECEPTIONIST')
  async getAnalytics(@CurrentUser() user: AuthenticatedUser, @Query() query: unknown) {
    if (!user.activeTenantId) throw new BadRequestException('No active organization context selected');
    const parsed = DashboardAnalyticsQuerySchema.safeParse(query);
    if (!parsed.success) throw new BadRequestException('Choose a valid period and branch');
    return { success: true, data: await this.analytics.get(user.activeTenantId, parsed.data, user), timestamp: new Date().toISOString() };
  }

  @Get('operations')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'RECEPTIONIST')
  async getOperations(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: any
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }

    const validatedQuery = DashboardOperationsQuerySchema.parse(query);
    const data = await this.dashboardService.getOperationsData(
      user.activeTenantId,
      validatedQuery,
      user
    );

    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }
}
