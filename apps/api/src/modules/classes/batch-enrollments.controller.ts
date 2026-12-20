import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  BatchEnrollmentListQuerySchema,
  CreateBatchEnrollmentRequest,
  CreateBatchEnrollmentSchema,
  TransitionBatchEnrollmentRequest,
  TransitionBatchEnrollmentSchema,
  UpdateBatchEnrollmentRequest,
  UpdateBatchEnrollmentSchema,
} from '@yogaos/contracts';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { BranchScopeGuard } from '../../common/guards/branch-scope.guard.js';
import { RequireRoles } from '../../common/decorators/roles.decorator.js';
import { AuthenticatedUser, CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { extractUserBranchScope } from '../../common/utils/branch-scope.util.js';
import { BatchEnrollmentsService } from './batch-enrollments.service.js';

@Controller('classes')
@UseGuards(AuthGuard, RolesGuard, BranchScopeGuard)
export class BatchEnrollmentsController {
  constructor(private readonly enrollmentsService: BatchEnrollmentsService) {}

  @Get('batches/:batchId/enrollments')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST', 'RECEPTIONIST')
  async listBatchEnrollments(
    @CurrentUser() user: AuthenticatedUser,
    @Param('batchId') batchId: string,
    @Query() query: any
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = BatchEnrollmentListQuerySchema.parse(query);
    return {
      success: true,
      data: await this.enrollmentsService.listBatchEnrollments(
        user.activeTenantId,
        batchId,
        validated,
        extractUserBranchScope(user)
      ),
      timestamp: new Date().toISOString(),
    };
  }

  @Post('batches/:batchId/enrollments')
  @HttpCode(HttpStatus.CREATED)
  @RequireRoles('OWNER', 'MANAGER')
  async enrollStudent(
    @CurrentUser() user: AuthenticatedUser,
    @Param('batchId') batchId: string,
    @Body() body: CreateBatchEnrollmentRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = CreateBatchEnrollmentSchema.parse(body);
    return {
      success: true,
      data: await this.enrollmentsService.enrollStudent(
        user.activeTenantId,
        batchId,
        validated,
        user.id,
        extractUserBranchScope(user)
      ),
      timestamp: new Date().toISOString(),
    };
  }

  @Get('enrollments/:id')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST', 'RECEPTIONIST')
  async getEnrollment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    return {
      success: true,
      data: await this.enrollmentsService.getEnrollment(
        user.activeTenantId,
        id,
        extractUserBranchScope(user)
      ),
      timestamp: new Date().toISOString(),
    };
  }

  @Patch('enrollments/:id')
  @RequireRoles('OWNER', 'MANAGER')
  async updateEnrollment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: UpdateBatchEnrollmentRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = UpdateBatchEnrollmentSchema.parse(body);
    return {
      success: true,
      data: await this.enrollmentsService.updateEnrollment(
        user.activeTenantId,
        id,
        validated,
        user.id,
        extractUserBranchScope(user)
      ),
      timestamp: new Date().toISOString(),
    };
  }

  @Post('enrollments/:id/transition')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('OWNER', 'MANAGER')
  async transitionEnrollment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: TransitionBatchEnrollmentRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = TransitionBatchEnrollmentSchema.parse(body);
    return {
      success: true,
      data: await this.enrollmentsService.transitionEnrollment(
        user.activeTenantId,
        id,
        validated,
        user.id,
        extractUserBranchScope(user)
      ),
      timestamp: new Date().toISOString(),
    };
  }

  @Get('students/:studentId/enrollments')
  @RequireRoles('OWNER', 'MANAGER', 'INSTRUCTOR', 'THERAPIST', 'RECEPTIONIST')
  async getStudentEnrollments(
    @CurrentUser() user: AuthenticatedUser,
    @Param('studentId') studentId: string
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    return {
      success: true,
      data: await this.enrollmentsService.getStudentEnrollments(
        user.activeTenantId,
        studentId,
        extractUserBranchScope(user)
      ),
      timestamp: new Date().toISOString(),
    };
  }
}
