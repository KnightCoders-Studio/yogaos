import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Param,
  Query,
  Body,
  UseGuards,
  HttpCode,
  HttpStatus,
  BadRequestException,
} from '@nestjs/common';
import {
  CreateBatchRequest,
  CreateBatchRequestSchema,
  UpdateBatchRequest,
  UpdateBatchSchema,
  CreateBatchPricingPackageRequest,
  BatchPricingPackageInputSchema,
  UpdateBatchPricingPackageRequest,
  UpdateBatchPricingPackageSchema,
  BatchWeeklySlotInputSchema,
  CreateBatchWeeklySlotRequest,
  UpdateBatchWeeklySlotSchema,
  UpdateBatchWeeklySlotRequest,
  BulkSaveWeeklySlotsSchema,
  BulkSaveWeeklySlotsRequest,
  BatchListQuerySchema,
  GenerateSessionsRequest,
  GenerateSessionsSchema,
} from '@yogaos/contracts';
import { BatchesService } from './batches.service.js';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { BranchScopeGuard } from '../../common/guards/branch-scope.guard.js';
import { RequireRoles, RequireAnyPermission } from '../../common/decorators/roles.decorator.js';
import { Permissions } from '@yogaos/permissions';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
import { extractUserBranchScope } from '../../common/utils/branch-scope.util.js';

@Controller('classes/batches')
@UseGuards(AuthGuard, RolesGuard, BranchScopeGuard)
export class BatchesController {
  constructor(private readonly batchesService: BatchesService) {}

  @Get()
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: any
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = BatchListQuerySchema.parse(query);
    const teaching = user.activeRole === 'INSTRUCTOR' || user.activeRole === 'THERAPIST';
    const result = await this.batchesService.getBatches(
      user.activeTenantId,
      teaching ? { ...validated, instructorId: user.id } : validated,
      extractUserBranchScope(user),
    );
    return {
      success: true,
      data: result,
      timestamp: new Date().toISOString(),
    };
  }

  @Get('my-sequences')
  @RequireRoles('INSTRUCTOR', 'THERAPIST')
  async mySequences(@CurrentUser() user: AuthenticatedUser) {
    if (!user.activeTenantId) throw new BadRequestException('No active organization context selected');
    return {
      success: true,
      data: await this.batchesService.getMyAssignedSequences(
        user.activeTenantId,
        user.id,
        extractUserBranchScope(user),
      ),
    };
  }

  @Get(':id')
  async get(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const batch = await this.batchesService.getBatch(
      user.activeTenantId,
      id,
      extractUserBranchScope(user),
      user.activeRole === 'INSTRUCTOR' || user.activeRole === 'THERAPIST' ? user.id : undefined,
    );
    return {
      success: true,
      data: batch,
      timestamp: new Date().toISOString(),
    };
  }

  @Get(':id/students')
  @RequireAnyPermission(
    Permissions.STUDENT_CREATE,
    Permissions.STUDENT_EDIT_PROFILE,
    Permissions.STUDENT_VIEW_BILLING_ONLY,
    Permissions.STUDENT_HEALTH_VIEW
  )
  async students(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    if (!user.activeTenantId) throw new BadRequestException('No active organization context selected');
    return {
      success: true,
      data: await this.batchesService.getBatchStudents(
        user.activeTenantId,
        id,
        extractUserBranchScope(user),
        user.activeRole === 'INSTRUCTOR' || user.activeRole === 'THERAPIST' ? user.id : undefined,
      ),
    };
  }

  @Patch(':id/default-sequence')
  @RequireRoles('OWNER', 'MANAGER')
  async assignDefaultSequence(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() body: { sequenceVersionId: string }) {
    if (!user.activeTenantId) throw new BadRequestException('No active organization context selected');
    if (typeof body?.sequenceVersionId !== 'string' || !body.sequenceVersionId.trim()) throw new BadRequestException('A published sequence version is required');
    return { success: true, data: await this.batchesService.assignDefaultSequence(user.activeTenantId, id, body.sequenceVersionId, extractUserBranchScope(user)) };
  }

  @Delete(':id/default-sequence')
  @RequireRoles('OWNER', 'MANAGER')
  async removeDefaultSequence(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    if (!user.activeTenantId) throw new BadRequestException('No active organization context selected');
    return { success: true, data: await this.batchesService.assignDefaultSequence(user.activeTenantId, id, null, extractUserBranchScope(user)) };
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequireRoles('OWNER', 'MANAGER')
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: CreateBatchRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = CreateBatchRequestSchema.parse(body);
    const created = await this.batchesService.createBatch(
      user.activeTenantId,
      validated,
      user.id,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: created,
      timestamp: new Date().toISOString(),
    };
  }

  @Patch(':id')
  @RequireRoles('OWNER', 'MANAGER')
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: UpdateBatchRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = UpdateBatchSchema.parse(body);
    const updated = await this.batchesService.updateBatch(
      user.activeTenantId,
      id,
      validated,
      user.id,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: updated,
      timestamp: new Date().toISOString(),
    };
  }

  @Post(':id/pricing')
  @HttpCode(HttpStatus.CREATED)
  @RequireRoles('OWNER', 'MANAGER')
  async addPricingPackage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: CreateBatchPricingPackageRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = BatchPricingPackageInputSchema.parse(body);
    const created = await this.batchesService.addPricingPackage(
      user.activeTenantId,
      id,
      validated,
      user.id,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: created,
      timestamp: new Date().toISOString(),
    };
  }

  @Patch(':id/pricing/:packageId')
  @RequireRoles('OWNER', 'MANAGER')
  async updatePricingPackage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('packageId') packageId: string,
    @Body() body: UpdateBatchPricingPackageRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = UpdateBatchPricingPackageSchema.parse(body);
    const updated = await this.batchesService.updatePricingPackage(
      user.activeTenantId,
      id,
      packageId,
      validated,
      user.id,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: updated,
      timestamp: new Date().toISOString(),
    };
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequireRoles('OWNER', 'MANAGER')
  async archive(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    await this.batchesService.archiveBatch(
      user.activeTenantId,
      id,
      user.id,
      extractUserBranchScope(user)
    );
  }

  @Post(':id/generate-sessions')
  @RequireRoles('OWNER', 'MANAGER')
  async generateSessions(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: GenerateSessionsRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = GenerateSessionsSchema.parse({ ...body, batchId: id });
    const result = await this.batchesService.generateSessions(
      user.activeTenantId,
      id,
      validated.upToDate,
      user.id,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: result,
      timestamp: new Date().toISOString(),
    };
  }

  @Get(':id/schedule')
  async getSchedule(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const slots = await this.batchesService.getWeeklySchedule(
      user.activeTenantId,
      id,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: slots,
      timestamp: new Date().toISOString(),
    };
  }

  @Post(':id/schedule/slots')
  @HttpCode(HttpStatus.CREATED)
  @RequireRoles('OWNER', 'MANAGER')
  async createScheduleSlot(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: CreateBatchWeeklySlotRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = BatchWeeklySlotInputSchema.parse(body);
    const created = await this.batchesService.createWeeklySlot(
      user.activeTenantId,
      id,
      validated,
      user.id,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: created,
      timestamp: new Date().toISOString(),
    };
  }

  @Patch(':id/schedule/slots/:slotId')
  @RequireRoles('OWNER', 'MANAGER')
  async updateScheduleSlot(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('slotId') slotId: string,
    @Body() body: UpdateBatchWeeklySlotRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = UpdateBatchWeeklySlotSchema.parse(body);
    const updated = await this.batchesService.updateWeeklySlot(
      user.activeTenantId,
      id,
      slotId,
      validated,
      user.id,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: updated,
      timestamp: new Date().toISOString(),
    };
  }

  @Delete(':id/schedule/slots/:slotId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequireRoles('OWNER', 'MANAGER')
  async removeScheduleSlot(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('slotId') slotId: string,
    @Query('mode') mode?: string
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const normalizedMode = mode === 'DELETE' ? 'DELETE' : 'DEACTIVATE';
    await this.batchesService.removeWeeklySlot(
      user.activeTenantId,
      id,
      slotId,
      normalizedMode,
      user.id,
      extractUserBranchScope(user)
    );
  }

  @Put(':id/schedule')
  @RequireRoles('OWNER', 'MANAGER')
  async saveSchedule(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: BulkSaveWeeklySlotsRequest
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const validated = BulkSaveWeeklySlotsSchema.parse(body);
    const slots = await this.batchesService.saveWeeklySchedule(
      user.activeTenantId,
      id,
      validated,
      user.id,
      extractUserBranchScope(user)
    );
    return {
      success: true,
      data: slots,
      timestamp: new Date().toISOString(),
    };
  }
}
