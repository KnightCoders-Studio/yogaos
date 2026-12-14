import {RazorpayService} from './razorpay.service.js';
import {
  Controller,
  Post,
  Req,
  Headers,
  BadRequestException,
} from '@nestjs/common';
import { PaymentGatewayProvider } from '@yogaos/database';
import { GatewaysService } from './gateways.service.js';

@Controller('billing/webhooks')
export class WebhooksController {
  constructor(private readonly gatewaysService: GatewaysService, private readonly razorpay: RazorpayService) {}

  @Post('razorpay')
  async handleRazorpayWebhook(
    @Req() req: any,
    @Headers('x-razorpay-signature') signature: string
  ) {
    if (!signature) {
      throw new BadRequestException('Missing X-Razorpay-Signature header');
    }

    const rawBody =
      Buffer.isBuffer(req.rawBody) ? req.rawBody.toString('utf8') : typeof req.rawBody === 'string' ? req.rawBody : undefined;

    if(rawBody===undefined)throw new BadRequestException('Raw webhook body required');
    return this.razorpay.webhook(Buffer.isBuffer(req.rawBody)?req.rawBody:Buffer.from(rawBody),signature);
  }

  @Post('stripe')
  async handleStripeWebhook(
    @Req() req: any,
    @Headers('stripe-signature') signature: string,
    @Headers('x-tenant-id') tenantIdHeader?: string
  ) {
    if (!signature) {
      throw new BadRequestException('Missing Stripe-Signature header');
    }

    const rawBody =
      Buffer.isBuffer(req.rawBody) ? req.rawBody.toString('utf8') : typeof req.rawBody === 'string' ? req.rawBody : undefined;

    if(rawBody===undefined)throw new BadRequestException('Raw webhook body required');
    return this.gatewaysService.processWebhook(
      PaymentGatewayProvider.STRIPE,
      rawBody,
      signature,
      tenantIdHeader
    );
  }
}
