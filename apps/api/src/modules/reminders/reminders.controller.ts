import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  CreateReminderSchema,
  CreateReminderTemplateSchema,
  ReminderActionRequestSchema,
  UpdateReminderSchema,
} from '@yogaos/contracts';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RateLimit, RateLimitGuard } from '../../common/guards/rate-limit.guard.js';
import { AuthenticatedUser, CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RemindersService } from './reminders.service.js';
import { ReminderChannelsService, type ReminderChannelKey } from './reminder-channels.service.js';

@Controller('reminders')
@UseGuards(AuthGuard)
export class RemindersController {
  constructor(
    private readonly reminders: RemindersService,
    private readonly channels: ReminderChannelsService
  ) {}

  private parse<T>(
    schema: { safeParse: (v: unknown) => { success: boolean; data?: T; error?: any } },
    body: unknown
  ): T {
    const res = schema.safeParse(body);
    if (!res.success) {
      throw new BadRequestException(res.error?.issues?.[0]?.message || 'Invalid reminder payload.');
    }
    return res.data as T;
  }

  @Get()
  list(@CurrentUser() user: AuthenticatedUser, @Query('filter') filter?: string) {
    return this.reminders.list(user, filter || 'all');
  }

  @Get('due-summary')
  dueSummary(@CurrentUser() user: AuthenticatedUser) {
    return this.reminders.dueSummary(user);
  }

  @Post('sync')
  sync(@CurrentUser() user: AuthenticatedUser) {
    return this.reminders.syncAutoReminders(user);
  }

  @Get('channels')
  getChannels() {
    return this.channels.getStatuses();
  }

  // Sends real messages in the studio's name.
  @Post(':id/dispatch')
  @UseGuards(RateLimitGuard)
  @RateLimit(20, 60)
  dispatch(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: { channel?: ReminderChannelKey; target?: string | null }
  ) {
    const channel = (body?.channel || 'IN_APP') as ReminderChannelKey;
    if (!['IN_APP', 'EMAIL', 'WHATSAPP', 'TELEGRAM'].includes(channel)) {
      throw new BadRequestException('Invalid channel.');
    }
    return this.channels.dispatch(user, id, channel, body?.target);
  }

  @Get('templates')
  listTemplates(@CurrentUser() user: AuthenticatedUser) {
    return this.reminders.listTemplates(user);
  }

  @Post('templates')
  createTemplate(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    const input = this.parse(CreateReminderTemplateSchema, body);
    return this.reminders.createTemplate(user, input);
  }

  @Post()
  create(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    const input = this.parse(CreateReminderSchema, body);
    return this.reminders.create(user, input);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: unknown
  ) {
    const input = this.parse(UpdateReminderSchema, body);
    return this.reminders.update(user, id, input);
  }

  @Post(':id/action')
  action(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: unknown
  ) {
    const input = this.parse(ReminderActionRequestSchema, body);
    return this.reminders.performAction(user, id, input.action, input.snoozeMinutes, input.note);
  }

  @Delete(':id')
  remove(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.reminders.remove(user, id);
  }
}
