import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  CreatePublicRegistrationSchema,
  SandboxPaymentActionSchema,
} from '@yogaos/contracts';
import { RateLimit, RateLimitGuard } from '../../common/guards/rate-limit.guard.js';
import { PublicRegistrationService } from './public-registration.service.js';

@Controller('public/website/:slug')
@UseGuards(RateLimitGuard)
@RateLimit(40, 60)
export class PublicRegistrationController {
  constructor(private readonly registrationService: PublicRegistrationService) {}

  @Post('batches/:batchId/register')
  @HttpCode(HttpStatus.CREATED)
  @RateLimit(15, 60)
  async register(
    @Param('slug') slug: string,
    @Param('batchId') batchId: string,
    @Body() body: unknown
  ) {
    const dto = CreatePublicRegistrationSchema.parse(body);
    const data = await this.registrationService.createRegistration(slug, batchId, dto);
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }

  @Get('registrations/:reference')
  async getStatus(
    @Param('slug') slug: string,
    @Param('reference') reference: string
  ) {
    const data = await this.registrationService.getPublicStatus(slug, reference);
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }

  @Get('registrations/:reference/receipt')
  async getReceipt(
    @Param('slug') slug: string,
    @Param('reference') reference: string
  ) {
    const data = await this.registrationService.getPublicReceipt(slug, reference);
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }

  @Post('registrations/:reference/sandbox-checkout')
  @RateLimit(15, 60)
  async sandboxCheckout(
    @Param('slug') slug: string,
    @Param('reference') reference: string,
    @Body() body: unknown
  ) {
    const dto = SandboxPaymentActionSchema.parse(body);
    const data = await this.registrationService.submitSandboxCheckoutOutcome(
      slug,
      reference,
      dto
    );
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }

  @Post('registrations/:reference/webhooks/sandbox')
  async sandboxWebhook(
    @Param('slug') slug: string,
    @Param('reference') reference: string,
    @Req() req: any,
    @Headers('x-yogaos-sandbox-signature') signature: string
  ) {
    if (!signature) {
      throw new BadRequestException('Missing X-YogaOS-Sandbox-Signature header.');
    }
    const rawBody = Buffer.isBuffer(req.rawBody)
      ? req.rawBody.toString('utf8')
      : typeof req.rawBody === 'string'
      ? req.rawBody
      : JSON.stringify(req.body ?? {});

    const data = await this.registrationService.verifyAndProcessSandboxWebhook(
      slug,
      reference,
      rawBody,
      signature
    );
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }
}
