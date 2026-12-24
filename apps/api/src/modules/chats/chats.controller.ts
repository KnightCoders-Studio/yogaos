import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { prisma } from '@yogaos/database';
import {
  AddGroupMemberSchema,
  ChatMessageToReminderSchema,
  CreateChatPollSchema,
  CreateDirectChatSchema,
  CreateGroupChatSchema,
  CreateStickerSchema,
  EditChatMessageSchema,
  ReactChatMessageSchema,
  ScheduleChatMessageSchema,
  SendChatMessageSchema,
  UpdateGroupRoomSchema,
  UploadChatAttachmentSchema,
  VoteChatPollSchema,
} from '@yogaos/contracts';
import { ChatsService, isAllowedChatMime } from './chats.service.js';
import { RateLimit, RateLimitGuard } from '../../common/guards/rate-limit.guard.js';

// The chat page asks for news every few seconds, and a whole studio can share one internet address.
@Controller('chats')
@UseGuards(RateLimitGuard)
@RateLimit(600, 60)
export class ChatsController {
  constructor(private readonly chats: ChatsService) {}

  private parse<T>(
    schema: { safeParse: (v: unknown) => { success: boolean; data?: T; error?: any } },
    body: unknown
  ): T {
    const res = schema.safeParse(body);
    if (!res.success) {
      throw new BadRequestException(res.error?.issues?.[0]?.message || 'Invalid chat payload.');
    }
    return res.data as T;
  }

  @Get('me')
  async me(@Headers('authorization') auth?: string, @Headers('x-tenant-id') tenantId?: string) {
    const actor = await this.chats.resolveActor(auth, tenantId);
    return this.chats.me(actor);
  }

  @Post('ticket')
  async ticket(@Headers('authorization') auth?: string, @Headers('x-tenant-id') tenantId?: string) {
    return this.chats.linkTicket(await this.chats.resolveActor(auth, tenantId));
  }

  @Get('unread-count')
  async unreadCount(
    @Headers('authorization') auth?: string,
    @Headers('x-tenant-id') tenantId?: string
  ) {
    const actor = await this.chats.resolveActor(auth, tenantId);
    return this.chats.unreadCount(actor);
  }

  @Get('events')
  async events(
    @Headers('origin') origin: string | undefined,
    @Headers('authorization') auth: string | undefined,
    @Headers('x-tenant-id') tenantHeader: string | undefined,
    @Query('ticket') ticket: string | undefined,
    @Res() reply: FastifyReply
  ) {
    const actor = await this.chats.resolveActor(auth, tenantHeader, ticket);
    reply.hijack();
    const raw = reply.raw;
    const headers: Record<string, string> = {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    };
    if (origin) {
      headers['Access-Control-Allow-Origin'] = origin;
      headers['Vary'] = 'Origin';
    }
    raw.writeHead(200, headers);
    raw.write(`event: ready\ndata: ${JSON.stringify({ actorKey: `${actor.actorType}:${actor.actorId}` })}\n\n`);

    const unsub = this.chats.subscribe((ev) => {
      if (ev.tenantId !== actor.tenantId) return;
      void prisma.chatParticipant
        .count({
          where: {
            roomId: ev.roomId,
            tenantId: actor.tenantId,
            actorType: actor.actorType,
            actorId: actor.actorId,
          },
        })
        .then((n) => {
          if (n > 0 && !raw.writableEnded) {
            raw.write(`event: chat\ndata: ${JSON.stringify(ev)}\n\n`);
          }
        })
        .catch(() => {});
    });

    const heartbeat = setInterval(() => {
      if (!raw.writableEnded) raw.write(': ping\n\n');
    }, 20_000);

    raw.on('close', () => {
      clearInterval(heartbeat);
      unsub();
    });
  }

  @Get('contacts')
  async contacts(@Headers('authorization') auth?: string, @Headers('x-tenant-id') tenantId?: string) {
    const actor = await this.chats.resolveActor(auth, tenantId);
    return this.chats.listContacts(actor);
  }

  @Get('stickers')
  async stickers(@Headers('authorization') auth?: string, @Headers('x-tenant-id') tenantId?: string) {
    const actor = await this.chats.resolveActor(auth, tenantId);
    return this.chats.listStickers(actor);
  }

  @Post('stickers')
  async createSticker(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-tenant-id') tenantId: string | undefined,
    @Body() body: unknown
  ) {
    const actor = await this.chats.resolveActor(auth, tenantId);
    const input = this.parse(CreateStickerSchema, body);
    return this.chats.createSticker(actor, input.name, input.emoji);
  }

  @Get('rooms')
  async rooms(@Headers('authorization') auth?: string, @Headers('x-tenant-id') tenantId?: string) {
    const actor = await this.chats.resolveActor(auth, tenantId);
    return this.chats.listRooms(actor);
  }

  @Post('sync-batches')
  async syncBatches(@Headers('authorization') auth?: string, @Headers('x-tenant-id') tenantId?: string) {
    const actor = await this.chats.resolveActor(auth, tenantId);
    return this.chats.syncBatchGroups(actor);
  }

  @Post('rooms/direct')
  async createDirect(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-tenant-id') tenantId: string | undefined,
    @Body() body: unknown
  ) {
    const actor = await this.chats.resolveActor(auth, tenantId);
    const input = this.parse(CreateDirectChatSchema, body);
    return this.chats.createOrGetDirectRoom(actor, input);
  }

  @Post('rooms/group')
  async createGroup(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-tenant-id') tenantId: string | undefined,
    @Body() body: unknown
  ) {
    const actor = await this.chats.resolveActor(auth, tenantId);
    const input = this.parse(CreateGroupChatSchema, body);
    return this.chats.createGroupRoom(actor, input);
  }

  @Patch('rooms/:roomId')
  async updateGroup(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-tenant-id') tenantId: string | undefined,
    @Param('roomId') roomId: string,
    @Body() body: unknown
  ) {
    const actor = await this.chats.resolveActor(auth, tenantId);
    const input = this.parse(UpdateGroupRoomSchema, body);
    return this.chats.updateGroupRoom(actor, roomId, input);
  }

  @Post('rooms/:roomId/participants')
  async addMember(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-tenant-id') tenantId: string | undefined,
    @Param('roomId') roomId: string,
    @Body() body: unknown
  ) {
    const actor = await this.chats.resolveActor(auth, tenantId);
    const input = this.parse(AddGroupMemberSchema, body);
    return this.chats.addGroupMember(actor, roomId, input);
  }

  @Delete('rooms/:roomId/participants/:participantId')
  async removeMember(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-tenant-id') tenantId: string | undefined,
    @Param('roomId') roomId: string,
    @Param('participantId') participantId: string
  ) {
    const actor = await this.chats.resolveActor(auth, tenantId);
    return this.chats.removeGroupMember(actor, roomId, participantId);
  }

  @Patch('rooms/:roomId/participants/:participantId/admin')
  async toggleAdmin(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-tenant-id') tenantId: string | undefined,
    @Param('roomId') roomId: string,
    @Param('participantId') participantId: string
  ) {
    const actor = await this.chats.resolveActor(auth, tenantId);
    return this.chats.toggleGroupAdmin(actor, roomId, participantId);
  }

  @Get('rooms/:roomId/messages')
  async listMessages(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-tenant-id') tenantId: string | undefined,
    @Param('roomId') roomId: string,
    @Query('q') q?: string,
    @Query('before') before?: string,
    @Query('limit') limit?: string
  ) {
    const actor = await this.chats.resolveActor(auth, tenantId);
    return this.chats.listMessages(actor, roomId, {
      q,
      before,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Post('rooms/:roomId/attachments')
  @RateLimit(60, 60)
  async uploadAttachment(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-tenant-id') tenantId: string | undefined,
    @Param('roomId') roomId: string,
    @Body() body: unknown
  ) {
    const actor = await this.chats.resolveActor(auth, tenantId);
    const input = this.parse(UploadChatAttachmentSchema, body);
    return this.chats.uploadAttachment(actor, roomId, input);
  }

  @Get('attachments/:attachmentId')
  async serveAttachment(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-tenant-id') tenantHeader: string | undefined,
    @Query('ticket') ticket: string | undefined,
    @Param('attachmentId') attachmentId: string,
    @Res() reply: FastifyReply
  ) {
    const actor = await this.chats.resolveActor(auth, tenantHeader, ticket);
    const { record, buffer } = await this.chats.getAttachmentFile(actor, attachmentId);
    const safe = isAllowedChatMime(record.mimeType);
    reply
      .header('Content-Type', safe ? record.mimeType : 'application/octet-stream')
      .header('Content-Disposition', `${safe ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(record.fileName.replace(/\p{Cs}/gu, ''))}`)
      .header('X-Content-Type-Options', 'nosniff')
      // A file someone sent must never run as a page. (A sandboxed PDF does not open in Chrome.)
      .header('Content-Security-Policy', record.mimeType === 'application/pdf' ? "script-src 'none'" : "sandbox; script-src 'none'")
      .header('Cache-Control', 'private, max-age=3600')
      .send(buffer);
  }

  @Post('rooms/:roomId/messages')
  async sendMessage(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-tenant-id') tenantId: string | undefined,
    @Param('roomId') roomId: string,
    @Body() body: unknown
  ) {
    const actor = await this.chats.resolveActor(auth, tenantId);
    const input = this.parse(SendChatMessageSchema, body);
    return this.chats.sendMessage(actor, roomId, input);
  }

  @Post('rooms/:roomId/polls')
  async createPoll(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-tenant-id') tenantId: string | undefined,
    @Param('roomId') roomId: string,
    @Body() body: unknown
  ) {
    const actor = await this.chats.resolveActor(auth, tenantId);
    const input = this.parse(CreateChatPollSchema, body);
    return this.chats.createPoll(actor, roomId, input);
  }

  @Post('rooms/:roomId/polls/:pollId/vote')
  async votePoll(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-tenant-id') tenantId: string | undefined,
    @Param('roomId') roomId: string,
    @Param('pollId') pollId: string,
    @Body() body: unknown
  ) {
    const actor = await this.chats.resolveActor(auth, tenantId);
    const input = this.parse(VoteChatPollSchema, body);
    return this.chats.votePoll(actor, roomId, pollId, input.optionId);
  }

  @Get('rooms/:roomId/scheduled')
  async listScheduled(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-tenant-id') tenantId: string | undefined,
    @Param('roomId') roomId: string
  ) {
    const actor = await this.chats.resolveActor(auth, tenantId);
    return this.chats.listScheduled(actor, roomId);
  }

  @Post('rooms/:roomId/scheduled')
  async scheduleMessage(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-tenant-id') tenantId: string | undefined,
    @Param('roomId') roomId: string,
    @Body() body: unknown
  ) {
    const actor = await this.chats.resolveActor(auth, tenantId);
    const input = this.parse(ScheduleChatMessageSchema, body);
    return this.chats.scheduleMessage(actor, roomId, input.body, input.scheduledFor);
  }

  @Delete('rooms/:roomId/scheduled/:scheduledId')
  async cancelScheduled(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-tenant-id') tenantId: string | undefined,
    @Param('roomId') roomId: string,
    @Param('scheduledId') scheduledId: string
  ) {
    const actor = await this.chats.resolveActor(auth, tenantId);
    return this.chats.cancelScheduled(actor, roomId, scheduledId);
  }

  @Post('rooms/:roomId/messages/:messageId/reminder')
  async createReminder(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-tenant-id') tenantId: string | undefined,
    @Param('roomId') roomId: string,
    @Param('messageId') messageId: string,
    @Body() body: unknown
  ) {
    const actor = await this.chats.resolveActor(auth, tenantId);
    const input = this.parse(ChatMessageToReminderSchema, body ?? {});
    return this.chats.createReminderFromMessage(actor, roomId, messageId, input);
  }

  @Post('rooms/:roomId/typing')
  async typing(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-tenant-id') tenantId: string | undefined,
    @Param('roomId') roomId: string
  ) {
    const actor = await this.chats.resolveActor(auth, tenantId);
    return this.chats.setTyping(actor, roomId);
  }

  @Patch('rooms/:roomId/messages/:messageId')
  async editMessage(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-tenant-id') tenantId: string | undefined,
    @Param('roomId') roomId: string,
    @Param('messageId') messageId: string,
    @Body() body: unknown
  ) {
    const actor = await this.chats.resolveActor(auth, tenantId);
    const input = this.parse(EditChatMessageSchema, body);
    return this.chats.editMessage(actor, roomId, messageId, input);
  }

  @Delete('rooms/:roomId/messages/:messageId')
  async deleteMessage(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-tenant-id') tenantId: string | undefined,
    @Param('roomId') roomId: string,
    @Param('messageId') messageId: string
  ) {
    const actor = await this.chats.resolveActor(auth, tenantId);
    return this.chats.deleteMessage(actor, roomId, messageId);
  }

  @Post('rooms/:roomId/messages/:messageId/react')
  async reactMessage(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-tenant-id') tenantId: string | undefined,
    @Param('roomId') roomId: string,
    @Param('messageId') messageId: string,
    @Body() body: unknown
  ) {
    const actor = await this.chats.resolveActor(auth, tenantId);
    const input = this.parse(ReactChatMessageSchema, body);
    return this.chats.toggleReaction(actor, roomId, messageId, input.emoji);
  }

  @Post('rooms/:roomId/read')
  async markRead(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-tenant-id') tenantId: string | undefined,
    @Param('roomId') roomId: string
  ) {
    const actor = await this.chats.resolveActor(auth, tenantId);
    return this.chats.markRead(actor, roomId);
  }
}
