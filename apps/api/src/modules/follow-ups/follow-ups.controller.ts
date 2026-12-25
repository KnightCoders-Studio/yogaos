import { BadRequestException, Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { prisma } from '@yogaos/database';
import { ABSENCE_REASONS, LogAbsenceCallSchema } from '@yogaos/contracts';
import { RequireRoles } from '../../common/decorators/roles.decorator.js';
import { AuthenticatedUser, CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { BranchScopeGuard } from '../../common/guards/branch-scope.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { AuditService } from '../../common/services/audit.service.js';
import { extractUserBranchScope } from '../../common/utils/branch-scope.util.js';
import { ABSENCE_CALL, absenceFollowUps } from './absent-students.js';

/** Students who stopped coming, and what they said when somebody called. */
@Controller('follow-ups')
@UseGuards(AuthGuard, RolesGuard, BranchScopeGuard)
@RequireRoles('OWNER', 'MANAGER', 'RECEPTIONIST', 'INSTRUCTOR', 'THERAPIST')
export class FollowUpsController {
  constructor(private readonly audit: AuditService) {}

  @Get('absent')
  async list(@CurrentUser() user: AuthenticatedUser) {
    return { success: true, data: await absenceFollowUps(this.tenant(user), extractUserBranchScope(user)) };
  }

  @Post('absent/:studentId')
  async log(@CurrentUser() user: AuthenticatedUser, @Param('studentId', ParseUUIDPipe) studentId: string, @Body() body: unknown) {
    const tenantId = this.tenant(user), scope = extractUserBranchScope(user), parsed = LogAbsenceCallSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.issues[0]!.message);
    const { reason, callAgainOn } = parsed.data, note = parsed.data.note || null;
    if (reason === 'OTHER' && !note) throw new BadRequestException('Write the reason in the note');
    const { today, students } = await absenceFollowUps(tenantId, scope), row = students.find((s) => s.studentId === studentId);
    if (!row) throw new NotFoundException('This student is not on your follow-up list any more');
    if (callAgainOn && callAgainOn <= today) throw new BadRequestException('Choose a day after today to call again');
    const { id } = await prisma.studentActivity.create({
      data: {
        tenantId, studentId, activityType: ABSENCE_CALL, title: `Called after ${row.missed} missed classes`, description: [ABSENCE_REASONS[reason], note].filter(Boolean).join(': '),
        performedByUserId: user.id, metadata: { reason, note, callAgainOn: callAgainOn ?? null, missed: row.missed },
      },
    });
    await this.audit.log({ tenantId, userId: user.id, action: 'ABSENT_STUDENT_CALLED', resourceType: 'Student', resourceId: studentId, details: { activityId: id, reason } });
    return { success: true, data: await absenceFollowUps(tenantId, scope) };
  }

  private tenant(user: AuthenticatedUser) {
    if (!user.activeTenantId) throw new BadRequestException('No active organization context selected');
    return user.activeTenantId;
  }
}
