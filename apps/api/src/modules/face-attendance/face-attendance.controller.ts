import { BadRequestException, Body, Controller, Delete, Get, Param, Post, UseGuards } from '@nestjs/common';
import { AuthenticatedUser, CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequireRoles } from '../../common/decorators/roles.decorator.js';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { BranchScopeGuard } from '../../common/guards/branch-scope.guard.js';
import { RateLimit, RateLimitGuard } from '../../common/guards/rate-limit.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { FaceAttendanceService } from './face-attendance.service.js';

const ok = (data: unknown) => ({ success: true, data, timestamp: new Date().toISOString() });
const inStudio = (u: AuthenticatedUser) => { if (!u.activeTenantId) throw new BadRequestException('No active organization context selected'); return u; };

@Controller('face-attendance')
@UseGuards(AuthGuard, RolesGuard, BranchScopeGuard, RateLimitGuard)
export class FaceAttendanceController {
  constructor(private readonly service: FaceAttendanceService) {}

  @Get() @RequireRoles('OWNER', 'MANAGER', 'RECEPTIONIST', 'INSTRUCTOR', 'THERAPIST')
  async overview(@CurrentUser() u: AuthenticatedUser) { return ok(await this.service.overview(inStudio(u))); }

  @Post('scan') @RateLimit(120, 60) @RequireRoles('OWNER', 'MANAGER', 'RECEPTIONIST', 'INSTRUCTOR', 'THERAPIST')
  async scan(@CurrentUser() u: AuthenticatedUser, @Body() body: unknown) { return ok(await this.service.scan(inStudio(u), body)); }

  @Post('staff/:id') @RateLimit(30, 60) @RequireRoles('OWNER', 'MANAGER')
  async registerStaff(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string, @Body() body: unknown) { return ok(await this.service.registerStaff(inStudio(u), id, body)); }

  @Delete('staff/:id') @RequireRoles('OWNER', 'MANAGER')
  async removeStaff(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string) { return ok(await this.service.removeStaff(inStudio(u), id)); }

  @Post('students/:id') @RateLimit(30, 60) @RequireRoles('OWNER', 'MANAGER', 'RECEPTIONIST')
  async register(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string, @Body() body: unknown) { return ok(await this.service.register(inStudio(u), id, body)); }

  @Delete('students/:id') @RequireRoles('OWNER', 'MANAGER', 'RECEPTIONIST')
  async remove(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string) { return ok(await this.service.remove(inStudio(u), id)); }
}
