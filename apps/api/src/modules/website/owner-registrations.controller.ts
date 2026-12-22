import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  OwnerRefundRegistrationSchema,
  OwnerReviewRegistrationSchema,
} from '@yogaos/contracts';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { RequireRoles } from '../../common/decorators/roles.decorator.js';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
import { PublicRegistrationService } from './public-registration.service.js';

@Controller('website/registrations')
@UseGuards(AuthGuard, RolesGuard)
@RequireRoles('OWNER')
export class OwnerRegistrationsController {
  constructor(private readonly registrationService: PublicRegistrationService) {}

  @Get()
  async list(@CurrentUser() user: AuthenticatedUser) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const data = await this.registrationService.listOwnerRegistrations(user.activeTenantId);
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }

  @Post(':id/review')
  async review(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: unknown
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const dto = OwnerReviewRegistrationSchema.parse(body);
    const data = await this.registrationService.reviewOwnerRegistration(
      user.activeTenantId,
      id,
      user.id,
      dto.decision,
      dto.reviewNote || undefined,
      { paymentMode: dto.paymentMode, utrReference: dto.utrReference || undefined }
    );
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }

  @Post(':id/refund')
  async refund(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: unknown
  ) {
    if (!user.activeTenantId) {
      throw new BadRequestException('No active organization context selected');
    }
    const dto = OwnerRefundRegistrationSchema.parse(body);
    const data = await this.registrationService.refundOwnerRegistration(
      user.activeTenantId,
      id,
      user.id,
      dto.reason,
      dto.amount
    );
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }
}
