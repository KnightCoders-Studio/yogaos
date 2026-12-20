import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { BranchScopeGuard } from '../../common/guards/branch-scope.guard.js';
import { RequireRoles } from '../../common/decorators/roles.decorator.js';
import { AuthenticatedUser, CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { extractUserBranchScope } from '../../common/utils/branch-scope.util.js';
import { ConductorV2Service } from './conductor-v2.service.js';

@Controller('conductor-v2')
@UseGuards(AuthGuard, RolesGuard, BranchScopeGuard)
export class ConductorV2Controller {
  constructor(private readonly s: ConductorV2Service) {}

  @Post('sessions')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST')
  create(@CurrentUser() u: AuthenticatedUser, @Body() b: any) {
    if (!u.activeTenantId) throw new BadRequestException('Organization context required');
    return this.s.create(
      u.activeTenantId,
      u.id,
      z.object({ sequenceVersionId: z.string().uuid() }).parse(b).sequenceVersionId
    );
  }

  @Post('sessions/for-class/:classSessionId')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST')
  launchForClass(
    @CurrentUser() u: AuthenticatedUser,
    @Param('classSessionId') classSessionId: string
  ) {
    if (!u.activeTenantId) throw new BadRequestException('Organization context required');
    return this.s.launchForClassSession(
      u.activeTenantId,
      classSessionId,
      u.id,
      u.activeRole ?? undefined,
      extractUserBranchScope(u)
    );
  }

  @Get('sessions/:id/display')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST', 'RECEPTIONIST')
  display(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string) {
    if (!u.activeTenantId) throw new BadRequestException('Organization context required');
    return this.s.get(u.activeTenantId, id, {
      userId: u.id,
      role: u.activeRole ?? undefined,
      branchScope: extractUserBranchScope(u),
    });
  }

  @Get('sessions/:id')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST')
  get(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string) {
    if (!u.activeTenantId) throw new BadRequestException('Organization context required');
    return this.s.get(u.activeTenantId, id, {
      userId: u.id,
      role: u.activeRole ?? undefined,
      branchScope: extractUserBranchScope(u),
    });
  }

  @Patch('sessions/:id')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST')
  act(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string, @Body() b: any) {
    if (!u.activeTenantId) throw new BadRequestException('Organization context required');
    return this.s.act(
      u.activeTenantId,
      id,
      z
        .object({
          action: z.enum([
            'START',
            'PAUSE',
            'RESUME',
            'SEEK',
            'COMPLETE',
            'NEXT_ACTIVITY',
            'PREVIOUS_ACTIVITY',
            'SKIP',
            'REPEAT_ACTIVITY',
            'RESTART_ACTIVITY',
            'EXTEND',
          ]),
          positionMs: z.number().int().min(0).optional(),
          deltaMs: z.number().int().optional(),
        })
        .parse(b),
      {
        userId: u.id,
        role: u.activeRole ?? undefined,
        branchScope: extractUserBranchScope(u),
      }
    );
  }
}
