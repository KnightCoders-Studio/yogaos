import { BadRequestException, Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { Permissions } from '@yogaos/permissions';
import { AuthenticatedUser, CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePermission } from '../../common/decorators/roles.decorator.js';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { BranchScopeGuard } from '../../common/guards/branch-scope.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { TeacherAttendanceService } from './teacher-attendance.service.js';

const ok = (data: unknown) => ({ success: true, data, timestamp: new Date().toISOString() });
const inStudio = (u: AuthenticatedUser) => { if (!u.activeTenantId) throw new BadRequestException('No active organization context selected'); return u; };

/** It changes pay, so it follows the payroll permissions. */
@Controller('payroll/attendance')
@UseGuards(AuthGuard, RolesGuard, BranchScopeGuard)
export class TeacherAttendanceController {
  constructor(private readonly service: TeacherAttendanceService) {}

  @Get() @RequirePermission(Permissions.PAYROLL_VIEW)
  async report(@CurrentUser() u: AuthenticatedUser, @Query('from') from?: string, @Query('to') to?: string) { return ok(await this.service.report(inStudio(u), from, to)); }

  @Post() @RequirePermission(Permissions.PAYROLL_MANAGE)
  async setStatus(@CurrentUser() u: AuthenticatedUser, @Body() body: unknown) { return ok(await this.service.setStatus(inStudio(u), body)); }
}
