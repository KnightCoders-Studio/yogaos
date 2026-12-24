import { BadRequestException, Body, Controller, Get, Headers, HttpCode, Post, UseGuards } from '@nestjs/common';
import { PushDeviceSchema } from '@yogaos/contracts';
import { RateLimit, RateLimitGuard } from '../../common/guards/rate-limit.guard.js';
import { ChatsService } from '../chats/chats.service.js';
import { NotificationsService } from './notifications.service.js';

/** The signed-in person's own alerts. Works with a student login and with a staff login. */
@Controller('notifications')
@UseGuards(RateLimitGuard)
@RateLimit(300, 60)
export class NotificationsController {
  constructor(private readonly people: ChatsService, private readonly notifications: NotificationsService) {}

  @Get()
  async feed(@Headers('authorization') auth?: string, @Headers('x-tenant-id') tenantId?: string) {
    return { success: true, data: await this.notifications.feed(await this.people.resolveActor(auth, tenantId)) };
  }

  @Post('read')
  @HttpCode(200)
  async read(@Headers('authorization') auth?: string, @Headers('x-tenant-id') tenantId?: string) {
    await this.notifications.markRead(await this.people.resolveActor(auth, tenantId));
    return { success: true };
  }

  @Post('devices')
  @HttpCode(200)
  async addDevice(@Body() body: unknown, @Headers('authorization') auth?: string, @Headers('x-tenant-id') tenantId?: string) {
    const actor = await this.people.resolveActor(auth, tenantId), device = PushDeviceSchema.safeParse(body);
    if (!device.success) throw new BadRequestException(device.error.issues[0]?.message ?? 'This browser cannot receive alerts');
    await this.notifications.addDevice(actor, device.data);
    return { success: true };
  }

  /** Sends a trial alert to this one device of the signed-in person. */
  @Post('devices/test')
  @HttpCode(200)
  @RateLimit(10, 60)
  async testDevice(@Body() body: unknown, @Headers('authorization') auth?: string, @Headers('x-tenant-id') tenantId?: string) {
    const actor = await this.people.resolveActor(auth, tenantId), endpoint = PushDeviceSchema.shape.endpoint.safeParse((body as { endpoint?: unknown } | null)?.endpoint);
    if (!endpoint.success) throw new BadRequestException('This browser cannot receive alerts');
    return { success: true, data: { sent: await this.notifications.testDevice(actor, endpoint.data) } };
  }
}
