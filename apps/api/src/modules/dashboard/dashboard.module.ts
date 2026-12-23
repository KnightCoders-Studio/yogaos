import { Module } from '@nestjs/common';
import { DashboardController } from './dashboard.controller.js';
import { DashboardAnalyticsService } from './dashboard-analytics.service.js';
import { DashboardService } from './dashboard.service.js';

@Module({
  controllers: [DashboardController],
  providers: [DashboardService, DashboardAnalyticsService],
  exports: [DashboardService],
})
export class DashboardModule {}
