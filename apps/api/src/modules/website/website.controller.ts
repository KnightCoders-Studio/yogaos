import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { RequireRoles } from '../../common/decorators/roles.decorator.js';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
import { WebsiteService } from './website.service.js';

@Controller('website')
@UseGuards(AuthGuard, RolesGuard)
@RequireRoles('OWNER')
export class WebsiteController {
  constructor(private readonly websiteService: WebsiteService) {}

  @Get()
  async getState(@CurrentUser() user: AuthenticatedUser) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const data = await this.websiteService.getOwnerState(user.activeTenantId);
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }

  @Get('preview')
  async getPreview(@CurrentUser() user: AuthenticatedUser) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const data = await this.websiteService.getOwnerPreview(user.activeTenantId);
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }

  @Put('draft')
  async saveDraft(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const data = await this.websiteService.saveDraft(user.activeTenantId, user.id, body);
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }

  @Post('publish')
  async publish(@CurrentUser() user: AuthenticatedUser) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const data = await this.websiteService.publish(user.activeTenantId, user.id);
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }

  @Post('restore-draft')
  async restoreDraft(@CurrentUser() user: AuthenticatedUser) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const data = await this.websiteService.restoreDraftFromPublished(
      user.activeTenantId,
      user.id
    );
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }
}
