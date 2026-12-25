import { Body, Controller, Get, Headers, Param, Post, Res, UseGuards } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { AuthenticatedUser, CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RateLimit, RateLimitGuard } from '../../common/guards/rate-limit.guard.js';
import { sendBill } from '../billing/send-bill.js';
import { ShopService } from './shop.service.js';

const ok = (data: unknown) => ({ success: true, data, timestamp: new Date().toISOString() });

/** Shop orders, counter sales and YTTC kit for studio staff. */
@Controller('institute/shop')
@UseGuards(AuthGuard)
export class ShopController {
  constructor(private readonly shop: ShopService) {}
  @Get('orders') async orders(@CurrentUser() u: AuthenticatedUser) { return ok(await this.shop.orders(u)); }
  @Get('orders/:id/invoice') async invoice(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string, @Res() reply: FastifyReply) { return sendBill(reply, await this.shop.invoice(u, id)); }
  @Post('orders/:id/confirm') async confirm(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string, @Body() body: unknown) { return ok(await this.shop.confirm(u, id, body)); }
  @Post('orders/:id/hand-over') async handOver(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string, @Body() body: unknown) { return ok(await this.shop.handOver(u, id, body)); }
  @Post('orders/:id/reopen') async reopen(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string) { return ok(await this.shop.reopen(u, id)); }
  @Post('orders/:id/cancel') async cancel(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string, @Body() body: unknown) { return ok(await this.shop.cancel(u, id, body)); }
  @Post('refunds/:id/approve') async approveRefund(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string, @Body() body: unknown) { return ok(await this.shop.approveRefund(u, id, body)); }
  @Post('refunds/:id/reject') async rejectRefund(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string, @Body() body: unknown) { return ok(await this.shop.rejectRefund(u, id, body)); }
  @Get('refunds/:id/photos/:index') async refundPhoto(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string, @Param('index') index: string) { return ok(await this.shop.staffRefundPhoto(u, id, index)); }
  @Post('counter-sales') async counterSale(@CurrentUser() u: AuthenticatedUser, @Body() body: unknown) { return ok(await this.shop.counterSale(u, body)); }
  @Get('kit') async kit(@CurrentUser() u: AuthenticatedUser) { return ok(await this.shop.kit(u)); }
  @Post('kit') async giveKit(@CurrentUser() u: AuthenticatedUser, @Body() body: unknown) { return ok(await this.shop.giveKit(u, body)); }
  @Post('kit/:id/return') async returnKit(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string) { return ok(await this.shop.returnKit(u, id)); }
}

/** The shop on the student dashboard (regular students and YTTC trainees). */
@Controller('public/shop')
@UseGuards(RateLimitGuard)
@RateLimit(60, 60)
export class StudentShopController {
  constructor(private readonly shop: ShopService) {}
  @Get('student') async list(@Headers('authorization') auth?: string) { return ok(await this.shop.studentShop(auth)); }
  @Post('student/orders') async order(@Headers('authorization') auth: string | undefined, @Body() body: unknown) { return ok(await this.shop.order(auth, body)); }
  @Post('student/orders/:id/pay-test') async pay(@Headers('authorization') auth: string | undefined, @Param('id') id: string) { return ok(await this.shop.payOnlineTest(auth, id)); }
  @Post('student/orders/:id/refund') async askRefund(@Headers('authorization') auth: string | undefined, @Param('id') id: string, @Body() body: unknown) { return ok(await this.shop.askRefund(auth, id, body)); }
  @Post('student/orders/:id/cancel') async cancel(@Headers('authorization') auth: string | undefined, @Param('id') id: string) { return ok(await this.shop.cancelByStudent(auth, id)); }
}
