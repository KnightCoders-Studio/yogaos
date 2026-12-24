import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { EventEmitter } from 'node:events';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import { prisma } from '@yogaos/database';
import type {
  ChatActorType,
  ChatAttachmentKind,
  ChatAttachmentMeta,
  ChatContact,
  ChatMeIdentity,
  ChatMessageItem,
  ChatMessagesPage,
  ChatPollView,
  ChatRoomSummary,
  ChatStickerItem,
  CreateChatPollInput,
  CreateDirectChatInput,
  CreateGroupChatInput,
  EditChatMessageInput,
  ScheduledChatMessageItem,
  SendChatMessageInput,
  UpdateGroupRoomInput,
} from '@yogaos/contracts';
import { CryptoService } from '../../common/services/crypto.service.js';
import { createLinkTicket, readLinkTicket } from '../../common/security/link-ticket.js';
import { assertStudentSessionOrigin } from '../../common/security/student-session-policy.js';

export const CHAT_EDIT_WINDOW_MS = 10 * 60 * 1000;
const ONLINE_WINDOW_MS = 60 * 1000;
const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;
const ALLOWED_MIME_PREFIXES = ['audio/', 'video/'];
// Images are listed one by one: an SVG is a page that can run scripts.
const ALLOWED_EXACT_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/avif',
  'image/bmp',
  'image/heic',
  'image/heif',
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

const MIME_SHAPE = /^[a-z]+\/[a-z0-9.+-]+(;\s*codecs=[\w.,\s"-]+)?$/;

export function isAllowedChatMime(mime: string): boolean {
  return MIME_SHAPE.test(mime) && (ALLOWED_MIME_PREFIXES.some((p) => mime.startsWith(p)) || ALLOWED_EXACT_MIMES.has(mime));
}

const BUILTIN_STICKERS: ChatStickerItem[] = [
  { id: 'builtin-namaste', name: 'Namaste', emoji: '🙏', builtin: true },
  { id: 'builtin-lotus', name: 'Lotus Peace', emoji: '🪷', builtin: true },
  { id: 'builtin-meditate', name: 'Dhyana', emoji: '🧘', builtin: true },
  { id: 'builtin-om', name: 'Om', emoji: '🕉️', builtin: true },
  { id: 'builtin-sun', name: 'Surya', emoji: '☀️', builtin: true },
  { id: 'builtin-sparkle', name: 'Great Flow', emoji: '✨', builtin: true },
  { id: 'builtin-heart', name: 'Gratitude', emoji: '💚', builtin: true },
  { id: 'builtin-breath', name: 'Prana', emoji: '🌿', builtin: true },
];

export interface ChatActor {
  tenantId: string;
  actorType: ChatActorType;
  actorId: string;
  displayName: string;
  roleLabel: string;
  staffRole?: string | null;
  /** The login behind this request, used to issue link tickets. */
  sessionId?: string;
}

export interface ChatRealtimeEvent {
  type:
    | 'message.created'
    | 'message.updated'
    | 'message.deleted'
    | 'message.reacted'
    | 'poll.voted'
    | 'typing'
    | 'room.updated'
    | 'room.read';
  tenantId: string;
  roomId: string;
  payload?: any;
}

function actorKey(actorType: ChatActorType, actorId: string): string {
  return `${actorType}:${actorId}`;
}

function makeDmKey(
  tenantId: string,
  a: { actorType: ChatActorType; actorId: string },
  b: { actorType: ChatActorType; actorId: string }
): string {
  const pair = [actorKey(a.actorType, a.actorId), actorKey(b.actorType, b.actorId)].sort();
  return `${tenantId}:${pair[0]}:${pair[1]}`;
}

function normalizeReactions(raw: unknown): Record<string, string[]> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string[]> = {};
  for (const [emoji, list] of Object.entries(raw as Record<string, unknown>)) {
    if (Array.isArray(list)) {
      const cleaned = list.filter((x): x is string => typeof x === 'string' && x.length > 0);
      if (cleaned.length > 0) out[emoji] = cleaned;
    }
  }
  return out;
}

function classifyAttachment(mime: string): ChatAttachmentKind {
  if (mime.startsWith('image/')) return 'IMAGE';
  if (mime.startsWith('audio/')) return 'AUDIO';
  if (mime.startsWith('video/')) return 'VIDEO';
  return 'DOCUMENT';
}

function safeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'attachment';
}

@Injectable()
export class ChatsService implements OnModuleInit, OnModuleDestroy {
  private readonly emitter = new EventEmitter();
  private flushTimer: NodeJS.Timeout | null = null;
  private readonly storageRoot = path.resolve(process.cwd(), 'uploads', 'chat-attachments');

  constructor(private readonly crypto: CryptoService) {
    this.emitter.setMaxListeners(200);
  }

  onModuleInit() {
    this.flushTimer = setInterval(() => {
      void this.flushDueScheduledMessages().catch(() => {});
    }, 15_000);
    this.flushTimer.unref?.();
  }

  onModuleDestroy() {
    if (this.flushTimer) clearInterval(this.flushTimer);
  }

  subscribe(listener: (ev: ChatRealtimeEvent) => void): () => void {
    this.emitter.on('chat', listener);
    return () => {
      this.emitter.off('chat', listener);
    };
  }

  private emit(ev: ChatRealtimeEvent) {
    this.emitter.emit('chat', ev);
  }

  async resolveActor(
    authHeader?: string,
    tenantHeader?: string,
    linkTicket?: string
  ): Promise<ChatActor> {
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const ticket = token ? null : readLinkTicket(linkTicket);
    if (!token && !ticket) {
      throw new UnauthorizedException('Sign in required to access chats.');
    }

    if (ticket ? ticket.kind === 'STUDENT' : token.startsWith('st_')) {
      const session = await prisma.studentPortalSession.findUnique({
        where: ticket ? { id: ticket.sessionId } : { tokenHash: this.crypto.hashToken(token) },
        include: { student: true, organization: true },
      });
      if (
        !session ||
        session.revokedAt ||
        session.expiresAt < new Date() ||
        session.student.deletedAt ||
        session.student.status !== 'ACTIVE' ||
        session.organization.deletedAt ||
        session.student.tenantId !== session.tenantId
      ) {
        throw new UnauthorizedException('Student session expired or inactive.');
      }
      await assertStudentSessionOrigin(session);
      const actor: ChatActor = {
        tenantId: session.tenantId,
        actorType: 'STUDENT',
        actorId: session.student.id,
        displayName: session.student.fullName,
        roleLabel: 'Student',
        sessionId: session.id,
      };
      // An owner looking at the student's chats must not make the student appear online.
      if (!session.viewerSessionId) void this.touchPresence(actor);
      return actor;
    }

    const session = await prisma.session.findUnique({
      where: ticket ? { id: ticket.sessionId } : { tokenHash: this.crypto.hashToken(token) },
      include: { user: true },
    });
    if (
      !session ||
      // An Academy login of the same person must not open the staff side.
      session.portal !== 'MANAGEMENT' ||
      session.revokedAt ||
      session.expiresAt < new Date() ||
      !session.user ||
      session.user.deletedAt
    ) {
      throw new UnauthorizedException('Invalid or expired session token.');
    }
    const requestedTenant = ticket?.tenantId ?? (tenantHeader?.trim() || undefined);
    const membership = await prisma.organizationMember.findFirst({
      where: {
        ...(requestedTenant ? { tenantId: requestedTenant } : {}),
        userId: session.user.id,
        status: 'ACTIVE',
        organization: { deletedAt: null },
      },
      include: { customRole: { select: { name: true } } },
    });
    if (!membership) {
      throw new ForbiddenException('You do not have active access to this studio.');
    }
    const actor = this.toStaffActor(membership, session.user, session.id);
    void this.touchPresence(actor);
    return actor;
  }

  private toStaffActor(
    membership: { tenantId: string; role: ChatActor['staffRole']; customRole: { name: string } | null },
    user: { id: string; fullName: string | null; email: string },
    sessionId?: string
  ): ChatActor {
    const role = String(membership.role);
    const roleLabel =
      role === 'OWNER'
        ? 'Owner'
        : membership.customRole?.name ||
          (role === 'INSTRUCTOR' ? 'Teacher' : role === 'THERAPIST' ? 'Therapist' : role.charAt(0) + role.slice(1).toLowerCase());
    return {
      tenantId: membership.tenantId,
      actorType: 'STAFF',
      actorId: user.id,
      displayName: user.fullName || user.email,
      roleLabel,
      staffRole: membership.role,
      sessionId,
    };
  }

  /** A staff member the API has already signed in (Assistant Leo): the same person as on the Chats page. */
  async staffActor(tenantId: string, userId: string): Promise<ChatActor> {
    const membership = await prisma.organizationMember.findFirst({
      where: { tenantId, userId, status: 'ACTIVE', organization: { deletedAt: null }, user: { deletedAt: null } },
      include: { customRole: { select: { name: true } }, user: { select: { id: true, fullName: true, email: true } } },
    });
    if (!membership) throw new ForbiddenException('You do not have active access to this studio.');
    return this.toStaffActor(membership, membership.user);
  }

  /** For chat files and live events, which the browser opens without a login header. */
  linkTicket(actor: ChatActor): { ticket: string } {
    if (!actor.sessionId) throw new UnauthorizedException('Sign in required to access chats.');
    return { ticket: createLinkTicket({ kind: actor.actorType === 'STUDENT' ? 'STUDENT' : 'STAFF', sessionId: actor.sessionId, tenantId: actor.tenantId }) };
  }

  private async touchPresence(actor: ChatActor) {
    try {
      await prisma.chatParticipant.updateMany({
        where: {
          tenantId: actor.tenantId,
          actorType: actor.actorType,
          actorId: actor.actorId,
        },
        data: { lastSeenAt: new Date() },
      });
    } catch {
      // presence touch is best-effort
    }
  }

  me(actor: ChatActor): ChatMeIdentity {
    return {
      actorType: actor.actorType,
      actorId: actor.actorId,
      actorKey: actorKey(actor.actorType, actor.actorId),
      displayName: actor.displayName,
      roleLabel: actor.roleLabel,
    };
  }

  async unreadCount(actor: ChatActor): Promise<{ totalUnread: number }> {
    const memberships = await prisma.chatParticipant.findMany({
      where: {
        tenantId: actor.tenantId,
        actorType: actor.actorType,
        actorId: actor.actorId,
      },
      select: { roomId: true, lastReadAt: true },
    });
    if (memberships.length === 0) return { totalUnread: 0 };
    const counts = await Promise.all(
      memberships.map((m) =>
        prisma.chatMessage.count({
          where: {
            tenantId: actor.tenantId,
            roomId: m.roomId,
            deletedAt: null,
            createdAt: { gt: m.lastReadAt },
            NOT: { AND: [{ senderType: actor.actorType }, { senderId: actor.actorId }] },
          },
        })
      )
    );
    return { totalUnread: counts.reduce((a, b) => a + b, 0) };
  }

  async listContacts(actor: ChatActor): Promise<ChatContact[]> {
    const [members, students] = await Promise.all([
      prisma.organizationMember.findMany({
        where: { tenantId: actor.tenantId, status: 'ACTIVE' },
        include: {
          user: { select: { id: true, fullName: true, email: true, deletedAt: true } },
          customRole: { select: { name: true } },
        },
        take: 200,
      }),
      actor.actorType === 'STAFF'
        ? prisma.student.findMany({
            where: { tenantId: actor.tenantId, deletedAt: null, status: { in: ['ACTIVE', 'TRIAL'] } },
            select: { id: true, fullName: true, mobilePhone: true, email: true },
            orderBy: { fullName: 'asc' },
            take: 300,
          })
        : Promise.resolve([]),
    ]);

    const contacts: ChatContact[] = [];
    for (const m of members) {
      if (m.user.deletedAt) continue;
      if (actor.actorType === 'STAFF' && m.user.id === actor.actorId) continue;
      contacts.push({
        actorType: 'STAFF',
        actorId: m.user.id,
        displayName: m.user.fullName || m.user.email,
        roleLabel:
          m.role === 'OWNER'
            ? 'Owner'
            : m.customRole?.name ||
              (m.role === 'INSTRUCTOR'
                ? 'Teacher'
                : m.role === 'THERAPIST'
                ? 'Therapist'
                : m.role.charAt(0) + m.role.slice(1).toLowerCase()),
        subtitle: actor.actorType === 'STAFF' ? m.user.email : null,
      });
    }
    for (const s of students) {
      contacts.push({
        actorType: 'STUDENT',
        actorId: s.id,
        displayName: s.fullName,
        roleLabel: 'Student',
        subtitle: s.email || s.mobilePhone,
      });
    }
    return contacts;
  }

  private async resolveParticipantRecord(
    tenantId: string,
    actorType: ChatActorType,
    actorId: string
  ): Promise<{ displayName: string; roleLabel: string }> {
    if (actorType === 'STAFF') {
      const m = await prisma.organizationMember.findFirst({
        where: { tenantId, userId: actorId, status: 'ACTIVE' },
        include: {
          user: { select: { fullName: true, email: true, deletedAt: true } },
          customRole: { select: { name: true } },
        },
      });
      if (!m || m.user.deletedAt) {
        throw new NotFoundException('Staff member not found in this studio.');
      }
      return {
        displayName: m.user.fullName || m.user.email,
        roleLabel:
          m.role === 'OWNER'
            ? 'Owner'
            : m.customRole?.name ||
              (m.role === 'INSTRUCTOR'
                ? 'Teacher'
                : m.role === 'THERAPIST'
                ? 'Therapist'
                : m.role.charAt(0) + m.role.slice(1).toLowerCase()),
      };
    }

    const s = await prisma.student.findFirst({
      where: { tenantId, id: actorId, deletedAt: null },
      select: { fullName: true },
    });
    if (!s) throw new NotFoundException('Student not found in this studio.');
    return { displayName: s.fullName, roleLabel: 'Student' };
  }

  async assertParticipant(actor: ChatActor, roomId: string) {
    const participant = await prisma.chatParticipant.findFirst({
      where: {
        tenantId: actor.tenantId,
        roomId,
        actorType: actor.actorType,
        actorId: actor.actorId,
      },
      include: { room: true },
    });
    if (!participant || participant.room.tenantId !== actor.tenantId) {
      throw new ForbiddenException('You are not a participant in this chat.');
    }
    return participant;
  }

  private async buildRoomSummary(actor: ChatActor, roomId: string): Promise<ChatRoomSummary> {
    const room = await prisma.chatRoom.findFirst({
      where: { id: roomId, tenantId: actor.tenantId },
      include: {
        participants: { orderBy: { joinedAt: 'asc' } },
        messages: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });
    if (!room) throw new NotFoundException('Chat room not found.');

    const mine = room.participants.find(
      (p) => p.actorType === actor.actorType && p.actorId === actor.actorId
    );
    const unreadCount = mine
      ? await prisma.chatMessage.count({
          where: {
            tenantId: actor.tenantId,
            roomId: room.id,
            deletedAt: null,
            createdAt: { gt: mine.lastReadAt },
            NOT: { AND: [{ senderType: actor.actorType }, { senderId: actor.actorId }] },
          },
        })
      : 0;

    const now = Date.now();
    const participants = room.participants.map((p) => ({
      id: p.id,
      actorType: p.actorType as ChatActorType,
      actorId: p.actorId,
      displayName: p.displayName,
      roleLabel: p.roleLabel,
      isAdmin: p.isAdmin,
      lastReadAt: p.lastReadAt.toISOString(),
      lastSeenAt: p.lastSeenAt ? p.lastSeenAt.toISOString() : null,
      online: Boolean(p.lastSeenAt && now - p.lastSeenAt.getTime() <= ONLINE_WINDOW_MS),
    }));
    const peer =
      room.kind === 'DIRECT'
        ? participants.find(
            (p) => !(p.actorType === actor.actorType && p.actorId === actor.actorId)
          ) ?? participants[0] ?? null
        : null;
    const last = room.messages[0] ?? null;

    return {
      id: room.id,
      kind: room.kind as 'DIRECT' | 'GROUP',
      batchId: room.batchId ?? null,
      name: room.kind === 'DIRECT' ? peer?.displayName || 'Direct Chat' : room.name || 'Group Chat',
      description: room.description,
      unreadCount,
      lastMessageAt: room.lastMessageAt ? room.lastMessageAt.toISOString() : null,
      lastMessage: last
        ? {
            id: last.id,
            senderName: last.senderName,
            body: last.deletedAt
              ? 'This message was deleted'
              : last.body || (last.kind === 'VOICE' ? 'Voice note' : last.kind === 'POLL' ? 'Poll' : 'Attachment'),
            deleted: Boolean(last.deletedAt),
            createdAt: last.createdAt.toISOString(),
          }
        : null,
      participants,
      peer,
    };
  }

  async listRooms(actor: ChatActor): Promise<ChatRoomSummary[]> {
    await this.flushDueScheduledMessages(actor.tenantId);
    const memberships = await prisma.chatParticipant.findMany({
      where: {
        tenantId: actor.tenantId,
        actorType: actor.actorType,
        actorId: actor.actorId,
      },
      include: { room: { select: { id: true, lastMessageAt: true, updatedAt: true } } },
    });
    const orderedIds = memberships
      .sort((a, b) => {
        const at = (a.room.lastMessageAt ?? a.room.updatedAt).getTime();
        const bt = (b.room.lastMessageAt ?? b.room.updatedAt).getTime();
        return bt - at;
      })
      .map((m) => m.room.id);

    return Promise.all(orderedIds.map((id) => this.buildRoomSummary(actor, id)));
  }

  async createOrGetDirectRoom(
    actor: ChatActor,
    input: CreateDirectChatInput
  ): Promise<ChatRoomSummary> {
    if (input.targetActorType === actor.actorType && input.targetActorId === actor.actorId) {
      throw new BadRequestException('Cannot start a direct chat with yourself.');
    }
    if (actor.actorType === 'STUDENT' && input.targetActorType === 'STUDENT') {
      throw new ForbiddenException('Students can message studio owners, teachers, and staff.');
    }
    const targetInfo = await this.resolveParticipantRecord(
      actor.tenantId,
      input.targetActorType,
      input.targetActorId
    );
    const dmKey = makeDmKey(
      actor.tenantId,
      { actorType: actor.actorType, actorId: actor.actorId },
      { actorType: input.targetActorType, actorId: input.targetActorId }
    );

    const existing = await prisma.chatRoom.findUnique({ where: { dmKey } });
    if (existing) {
      if (existing.tenantId !== actor.tenantId) {
        throw new ForbiddenException('Cross-tenant chat access denied.');
      }
      return this.buildRoomSummary(actor, existing.id);
    }

    const room = await prisma.chatRoom.create({
      data: {
        tenantId: actor.tenantId,
        kind: 'DIRECT',
        dmKey,
        createdByActorType: actor.actorType,
        createdByActorId: actor.actorId,
        participants: {
          create: [
            {
              tenantId: actor.tenantId,
              actorType: actor.actorType,
              actorId: actor.actorId,
              displayName: actor.displayName,
              roleLabel: actor.roleLabel,
              isAdmin: true,
              lastSeenAt: new Date(),
            },
            {
              tenantId: actor.tenantId,
              actorType: input.targetActorType,
              actorId: input.targetActorId,
              displayName: targetInfo.displayName,
              roleLabel: targetInfo.roleLabel,
              isAdmin: false,
            },
          ],
        },
      },
    });
    this.emit({ type: 'room.updated', tenantId: actor.tenantId, roomId: room.id });
    return this.buildRoomSummary(actor, room.id);
  }

  async createGroupRoom(actor: ChatActor, input: CreateGroupChatInput): Promise<ChatRoomSummary> {
    if (actor.actorType !== 'STAFF') {
      throw new ForbiddenException('Only studio staff, teachers, or owners can create group chats.');
    }
    const uniqueMap = new Map<string, { actorType: ChatActorType; actorId: string }>();
    for (const m of input.members) {
      if (m.actorType === actor.actorType && m.actorId === actor.actorId) continue;
      uniqueMap.set(actorKey(m.actorType, m.actorId), m);
    }
    if (uniqueMap.size === 0) {
      throw new BadRequestException('Select at least one other participant for the group.');
    }

    const resolvedMembers = await Promise.all(
      Array.from(uniqueMap.values()).map(async (m) => ({
        ...m,
        ...(await this.resolveParticipantRecord(actor.tenantId, m.actorType, m.actorId)),
      }))
    );

    const room = await prisma.chatRoom.create({
      data: {
        tenantId: actor.tenantId,
        kind: 'GROUP',
        name: input.name.trim(),
        description: input.description?.trim() || null,
        createdByActorType: actor.actorType,
        createdByActorId: actor.actorId,
        participants: {
          create: [
            {
              tenantId: actor.tenantId,
              actorType: actor.actorType,
              actorId: actor.actorId,
              displayName: actor.displayName,
              roleLabel: actor.roleLabel,
              isAdmin: true,
              lastSeenAt: new Date(),
            },
            ...resolvedMembers.map((m) => ({
              tenantId: actor.tenantId,
              actorType: m.actorType,
              actorId: m.actorId,
              displayName: m.displayName,
              roleLabel: m.roleLabel,
              isAdmin: false,
            })),
          ],
        },
      },
    });
    this.emit({ type: 'room.updated', tenantId: actor.tenantId, roomId: room.id });
    return this.buildRoomSummary(actor, room.id);
  }

  async updateGroupRoom(actor: ChatActor, roomId: string, input: UpdateGroupRoomInput): Promise<ChatRoomSummary> {
    const p = await this.assertParticipant(actor, roomId);
    if (p.room.kind !== 'GROUP') throw new BadRequestException('Only group chats can be edited.');
    if (!p.isAdmin && actor.staffRole !== 'OWNER') {
      throw new ForbiddenException('Only a group admin or studio Owner can edit group info.');
    }
    await prisma.chatRoom.update({
      where: { id: roomId },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.description !== undefined ? { description: input.description?.trim() || null } : {}),
      },
    });
    this.emit({ type: 'room.updated', tenantId: actor.tenantId, roomId });
    return this.buildRoomSummary(actor, roomId);
  }

  async addGroupMember(
    actor: ChatActor,
    roomId: string,
    target: { actorType: ChatActorType; actorId: string }
  ): Promise<ChatRoomSummary> {
    const p = await this.assertParticipant(actor, roomId);
    if (p.room.kind !== 'GROUP') throw new BadRequestException('Members can only be added to group chats.');
    if (!p.isAdmin && actor.staffRole !== 'OWNER') {
      throw new ForbiddenException('Only group admins or Owner can add members.');
    }
    const info = await this.resolveParticipantRecord(actor.tenantId, target.actorType, target.actorId);
    await prisma.chatParticipant.upsert({
      where: {
        roomId_actorType_actorId: {
          roomId,
          actorType: target.actorType,
          actorId: target.actorId,
        },
      },
      create: {
        tenantId: actor.tenantId,
        roomId,
        actorType: target.actorType,
        actorId: target.actorId,
        displayName: info.displayName,
        roleLabel: info.roleLabel,
        isAdmin: false,
      },
      update: { displayName: info.displayName, roleLabel: info.roleLabel },
    });
    this.emit({ type: 'room.updated', tenantId: actor.tenantId, roomId });
    return this.buildRoomSummary(actor, roomId);
  }

  async removeGroupMember(actor: ChatActor, roomId: string, participantId: string): Promise<{ left: boolean; room?: ChatRoomSummary }> {
    const p = await this.assertParticipant(actor, roomId);
    if (p.room.kind !== 'GROUP') throw new BadRequestException('Cannot remove participants from a direct chat.');
    const target = await prisma.chatParticipant.findFirst({
      where: { id: participantId, roomId, tenantId: actor.tenantId },
    });
    if (!target) throw new NotFoundException('Participant not found.');
    const isSelf = target.actorType === actor.actorType && target.actorId === actor.actorId;
    if (!isSelf && !p.isAdmin && actor.staffRole !== 'OWNER') {
      throw new ForbiddenException('Only group admins or Owner can remove other members.');
    }
    await prisma.chatParticipant.delete({ where: { id: target.id } });
    this.emit({ type: 'room.updated', tenantId: actor.tenantId, roomId });
    if (isSelf) return { left: true };
    return { left: false, room: await this.buildRoomSummary(actor, roomId) };
  }

  async toggleGroupAdmin(actor: ChatActor, roomId: string, participantId: string): Promise<ChatRoomSummary> {
    const p = await this.assertParticipant(actor, roomId);
    if (p.room.kind !== 'GROUP') throw new BadRequestException('Only groups have admins.');
    if (!p.isAdmin && actor.staffRole !== 'OWNER') {
      throw new ForbiddenException('Only group admins or Owner can change admin roles.');
    }
    const target = await prisma.chatParticipant.findFirst({
      where: { id: participantId, roomId, tenantId: actor.tenantId },
    });
    if (!target) throw new NotFoundException('Participant not found.');
    await prisma.chatParticipant.update({
      where: { id: target.id },
      data: { isAdmin: !target.isAdmin },
    });
    this.emit({ type: 'room.updated', tenantId: actor.tenantId, roomId });
    return this.buildRoomSummary(actor, roomId);
  }

  /** Auto-sync a group chat per active/published Batch (instructor + owner + active enrolled students). */
  async syncBatchGroups(actor: ChatActor): Promise<{ created: number; synced: number }> {
    if (actor.actorType !== 'STAFF') {
      throw new ForbiddenException('Only studio staff can sync batch groups.');
    }
    const batches = await prisma.classBatch.findMany({
      where: { tenantId: actor.tenantId, deletedAt: null, status: { in: ['ACTIVE', 'PUBLISHED'] } },
      include: {
        instructor: { select: { id: true, fullName: true, email: true } },
        enrollments: {
          where: { status: 'ACTIVE', student: { deletedAt: null } },
          include: { student: { select: { id: true, fullName: true } } },
        },
      },
      take: 100,
    });
    const owner = await prisma.organizationMember.findFirst({
      where: { tenantId: actor.tenantId, role: 'OWNER', status: 'ACTIVE' },
      include: { user: { select: { id: true, fullName: true, email: true } } },
    });

    let created = 0;
    let synced = 0;
    for (const b of batches) {
      let room = await prisma.chatRoom.findUnique({ where: { batchId: b.id } });
      if (!room) {
        room = await prisma.chatRoom.create({
          data: {
            tenantId: actor.tenantId,
            kind: 'GROUP',
            batchId: b.id,
            name: `${b.name} (Batch)`,
            description: 'Batch class group for teacher, studio & enrolled students',
            createdByActorType: 'STAFF',
            createdByActorId: actor.actorId,
          },
        });
        created += 1;
      } else {
        await prisma.chatRoom.update({
          where: { id: room.id },
          data: { name: `${b.name} (Batch)` },
        });
        synced += 1;
      }

      const desired: Array<{
        actorType: ChatActorType;
        actorId: string;
        displayName: string;
        roleLabel: string;
        isAdmin: boolean;
      }> = [];
      if (owner?.user) {
        desired.push({
          actorType: 'STAFF',
          actorId: owner.user.id,
          displayName: owner.user.fullName || owner.user.email,
          roleLabel: 'Owner',
          isAdmin: true,
        });
      }
      if (b.instructor) {
        desired.push({
          actorType: 'STAFF',
          actorId: b.instructor.id,
          displayName: b.instructor.fullName || b.instructor.email,
          roleLabel: 'Teacher',
          isAdmin: true,
        });
      }
      desired.push({
        actorType: 'STAFF',
        actorId: actor.actorId,
        displayName: actor.displayName,
        roleLabel: actor.roleLabel,
        isAdmin: true,
      });
      for (const e of b.enrollments) {
        desired.push({
          actorType: 'STUDENT',
          actorId: e.student.id,
          displayName: e.student.fullName,
          roleLabel: 'Student',
          isAdmin: false,
        });
      }

      const dedup = new Map<string, (typeof desired)[number]>();
      for (const d of desired) {
        const k = actorKey(d.actorType, d.actorId);
        const prev = dedup.get(k);
        if (!prev || d.isAdmin) dedup.set(k, d);
      }
      for (const d of dedup.values()) {
        await prisma.chatParticipant.upsert({
          where: {
            roomId_actorType_actorId: {
              roomId: room.id,
              actorType: d.actorType,
              actorId: d.actorId,
            },
          },
          create: {
            tenantId: actor.tenantId,
            roomId: room.id,
            actorType: d.actorType,
            actorId: d.actorId,
            displayName: d.displayName,
            roleLabel: d.roleLabel,
            isAdmin: d.isAdmin,
          },
          update: { displayName: d.displayName, roleLabel: d.roleLabel },
        });
      }
      this.emit({ type: 'room.updated', tenantId: actor.tenantId, roomId: room.id });
    }
    return { created, synced };
  }

  private mapPoll(poll: any, myActorKey: string): ChatPollView | null {
    if (!poll) return null;
    const rawOptions = Array.isArray(poll.options) ? (poll.options as Array<{ id: string; text: string }>) : [];
    const votes = Array.isArray(poll.votes) ? poll.votes : [];
    const voterSet = new Set<string>();
    const options = rawOptions.map((opt) => {
      const optVotes = votes
        .filter((v: any) => v.optionId === opt.id)
        .map((v: any) => {
          voterSet.add(v.actorKey);
          return { actorKey: v.actorKey, actorName: v.actorName };
        });
      return {
        id: opt.id,
        text: opt.text,
        votes: optVotes,
        voteCount: optVotes.length,
        votedByMe: optVotes.some((v: any) => v.actorKey === myActorKey),
      };
    });
    return {
      id: poll.id,
      question: poll.question,
      allowMultiple: Boolean(poll.allowMultiple),
      totalVotes: voterSet.size,
      options,
    };
  }

  private mapMessage(actor: ChatActor, m: any): ChatMessageItem {
    const myKey = actorKey(actor.actorType, actor.actorId);
    return {
      id: m.id,
      roomId: m.roomId,
      senderType: m.senderType as ChatActorType,
      senderId: m.senderId,
      senderName: m.senderName,
      kind: (m.kind || 'TEXT') as any,
      body: m.deletedAt ? 'This message was deleted' : m.body,
      attachments: m.deletedAt || !Array.isArray(m.attachments) ? [] : m.attachments,
      mentions: Array.isArray(m.mentions) ? m.mentions : [],
      stickerId: m.stickerId ?? null,
      poll: m.deletedAt ? null : this.mapPoll(m.poll, myKey),
      replyToId: m.replyToId,
      replyTo: m.replyTo
        ? {
            id: m.replyTo.id,
            senderName: m.replyTo.senderName,
            body: m.replyTo.deletedAt ? 'This message was deleted' : m.replyTo.body,
            deleted: Boolean(m.replyTo.deletedAt),
          }
        : null,
      reactions: normalizeReactions(m.reactions),
      editedAt: m.editedAt ? new Date(m.editedAt).toISOString() : null,
      deletedAt: m.deletedAt ? new Date(m.deletedAt).toISOString() : null,
      createdAt: new Date(m.createdAt).toISOString(),
      isMine: m.senderType === actor.actorType && m.senderId === actor.actorId,
    };
  }

  async listMessages(
    actor: ChatActor,
    roomId: string,
    opts?: { q?: string; before?: string; limit?: number }
  ): Promise<ChatMessagesPage> {
    await this.assertParticipant(actor, roomId);
    await this.flushDueScheduledMessages(actor.tenantId, roomId);

    const limit = Math.min(Math.max(Number(opts?.limit || 50), 10), 100);
    const searchQ = opts?.q?.trim();
    const beforeDate = opts?.before ? new Date(opts.before) : null;

    const rows = await prisma.chatMessage.findMany({
      where: {
        tenantId: actor.tenantId,
        roomId,
        ...(beforeDate && !Number.isNaN(beforeDate.getTime()) ? { createdAt: { lt: beforeDate } } : {}),
        ...(searchQ
          ? {
              deletedAt: null,
              OR: [
                { body: { contains: searchQ, mode: 'insensitive' } },
                { senderName: { contains: searchQ, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: {
        replyTo: { select: { id: true, senderName: true, body: true, deletedAt: true } },
        poll: { include: { votes: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: limit + 1,
    });

    const hasMore = rows.length > limit;
    const sliced = hasMore ? rows.slice(0, limit) : rows;
    const ordered = sliced.reverse();
    return {
      messages: ordered.map((m) => this.mapMessage(actor, m)),
      hasMore,
      nextBefore: hasMore && ordered[0] ? ordered[0].createdAt.toISOString() : null,
    };
  }

  async uploadAttachment(
    actor: ChatActor,
    roomId: string,
    input: { fileName: string; mimeType: string; contentBase64: string }
  ): Promise<ChatAttachmentMeta> {
    await this.assertParticipant(actor, roomId);

    const mime = input.mimeType.trim().toLowerCase();
    if (!isAllowedChatMime(mime)) {
      throw new BadRequestException(`Unsupported attachment type (${mime}).`);
    }

    const base64 = input.contentBase64.includes(',')
      ? input.contentBase64.split(',')[1]
      : input.contentBase64;
    const buf = Buffer.from(base64, 'base64');
    if (buf.length === 0 || buf.length > MAX_ATTACHMENT_BYTES) {
      throw new BadRequestException('Attachment must be between 1 byte and 15 MB.');
    }

    const id = crypto.randomUUID();
    const safe = safeFileName(input.fileName);
    const dir = path.join(this.storageRoot, actor.tenantId, roomId);
    await fs.mkdir(dir, { recursive: true });
    const fullPath = path.join(dir, `${id}_${safe}`);
    await fs.writeFile(fullPath, buf);

    const record = await prisma.chatAttachment.create({
      data: {
        id,
        tenantId: actor.tenantId,
        roomId,
        uploaderType: actor.actorType,
        uploaderId: actor.actorId,
        fileName: input.fileName.trim().slice(0, 200),
        mimeType: mime,
        sizeBytes: buf.length,
        storagePath: fullPath,
      },
    });

    return {
      id: record.id,
      fileName: record.fileName,
      mimeType: record.mimeType,
      sizeBytes: record.sizeBytes,
      kind: classifyAttachment(record.mimeType),
    };
  }

  async getAttachmentFile(actor: ChatActor, attachmentId: string) {
    const record = await prisma.chatAttachment.findFirst({
      where: { id: attachmentId, tenantId: actor.tenantId },
    });
    if (!record) throw new NotFoundException('Attachment not found.');
    await this.assertParticipant(actor, record.roomId);
    const buffer = await fs.readFile(record.storagePath).catch(() => null);
    if (!buffer) throw new NotFoundException('Attachment file unavailable on disk.');
    return { record, buffer };
  }

  async sendMessage(
    actor: ChatActor,
    roomId: string,
    input: SendChatMessageInput
  ): Promise<ChatMessageItem> {
    await this.assertParticipant(actor, roomId);
    const bodyText = (input.body || '').trim();
    const attachments = input.attachments ?? [];
    if (!bodyText && attachments.length === 0 && !input.stickerId) {
      throw new BadRequestException('Message text, attachment, or sticker is required.');
    }
    if (attachments.length > 0) {
      const ids = attachments.map((a) => a.id);
      const count = await prisma.chatAttachment.count({
        where: { id: { in: ids }, tenantId: actor.tenantId, roomId },
      });
      if (count !== ids.length) {
        throw new BadRequestException('One or more attachments do not belong to this chat.');
      }
    }
    if (input.replyToId) {
      const target = await prisma.chatMessage.findFirst({
        where: { id: input.replyToId, tenantId: actor.tenantId, roomId },
        select: { id: true },
      });
      if (!target) throw new BadRequestException('Replied message does not exist in this chat.');
    }

    const mentionedNames =
      input.mentions && input.mentions.length > 0
        ? input.mentions
        : Array.from(bodyText.matchAll(/@([A-Za-z0-9_.-]+)/g)).map((m) => m[1]);

    const now = new Date();
    const created = await prisma.$transaction(async (tx) => {
      const msg = await tx.chatMessage.create({
        data: {
          tenantId: actor.tenantId,
          roomId,
          senderType: actor.actorType,
          senderId: actor.actorId,
          senderName: actor.displayName,
          kind: input.kind || 'TEXT',
          body: bodyText || (input.kind === 'VOICE' ? 'Voice note' : ''),
          attachments: attachments as any,
          mentions: mentionedNames as any,
          stickerId: input.stickerId ?? null,
          replyToId: input.replyToId ?? null,
          reactions: {},
        },
        include: {
          replyTo: { select: { id: true, senderName: true, body: true, deletedAt: true } },
          poll: { include: { votes: true } },
        },
      });
      await tx.chatRoom.update({ where: { id: roomId }, data: { lastMessageAt: now } });
      await tx.chatParticipant.updateMany({
        where: { tenantId: actor.tenantId, roomId, actorType: actor.actorType, actorId: actor.actorId },
        data: { lastReadAt: now },
      });
      return msg;
    });
    const mapped = this.mapMessage(actor, created);
    this.emit({ type: 'message.created', tenantId: actor.tenantId, roomId, payload: { messageId: mapped.id } });
    return mapped;
  }

  async createPoll(
    actor: ChatActor,
    roomId: string,
    input: CreateChatPollInput
  ): Promise<ChatMessageItem> {
    await this.assertParticipant(actor, roomId);
    const options = input.options.map((text, idx) => ({
      id: `opt-${idx + 1}-${crypto.randomUUID().slice(0, 6)}`,
      text: text.trim(),
    }));
    const now = new Date();
    const created = await prisma.$transaction(async (tx) => {
      const msg = await tx.chatMessage.create({
        data: {
          tenantId: actor.tenantId,
          roomId,
          senderType: actor.actorType,
          senderId: actor.actorId,
          senderName: actor.displayName,
          kind: 'POLL',
          body: input.question.trim(),
          reactions: {},
        },
      });
      await tx.chatPoll.create({
        data: {
          tenantId: actor.tenantId,
          roomId,
          messageId: msg.id,
          question: input.question.trim(),
          options: options as any,
          allowMultiple: Boolean(input.allowMultiple),
        },
      });
      await tx.chatRoom.update({ where: { id: roomId }, data: { lastMessageAt: now } });
      await tx.chatParticipant.updateMany({
        where: { tenantId: actor.tenantId, roomId, actorType: actor.actorType, actorId: actor.actorId },
        data: { lastReadAt: now },
      });
      return tx.chatMessage.findUniqueOrThrow({
        where: { id: msg.id },
        include: {
          replyTo: { select: { id: true, senderName: true, body: true, deletedAt: true } },
          poll: { include: { votes: true } },
        },
      });
    });
    const mapped = this.mapMessage(actor, created);
    this.emit({ type: 'message.created', tenantId: actor.tenantId, roomId, payload: { messageId: mapped.id } });
    return mapped;
  }

  async votePoll(actor: ChatActor, roomId: string, pollId: string, optionId: string): Promise<ChatMessageItem> {
    await this.assertParticipant(actor, roomId);
    const poll = await prisma.chatPoll.findFirst({
      where: { id: pollId, tenantId: actor.tenantId, roomId },
    });
    if (!poll) throw new NotFoundException('Poll not found.');
    const opts = Array.isArray(poll.options) ? (poll.options as Array<{ id: string }>) : [];
    if (!opts.some((o) => o.id === optionId)) throw new BadRequestException('Invalid poll option.');

    const key = actorKey(actor.actorType, actor.actorId);
    const existing = await prisma.chatPollVote.findUnique({
      where: { pollId_actorKey_optionId: { pollId, actorKey: key, optionId } },
    });
    if (existing) {
      await prisma.chatPollVote.delete({ where: { id: existing.id } });
    } else {
      if (!poll.allowMultiple) {
        await prisma.chatPollVote.deleteMany({ where: { pollId, actorKey: key } });
      }
      await prisma.chatPollVote.create({
        data: { pollId, optionId, actorKey: key, actorName: actor.displayName },
      });
    }

    const msg = await prisma.chatMessage.findUniqueOrThrow({
      where: { id: poll.messageId },
      include: {
        replyTo: { select: { id: true, senderName: true, body: true, deletedAt: true } },
        poll: { include: { votes: true } },
      },
    });
    this.emit({ type: 'poll.voted', tenantId: actor.tenantId, roomId, payload: { messageId: msg.id } });
    return this.mapMessage(actor, msg);
  }

  async listScheduled(actor: ChatActor, roomId: string): Promise<ScheduledChatMessageItem[]> {
    await this.assertParticipant(actor, roomId);
    const rows = await prisma.scheduledChatMessage.findMany({
      where: {
        tenantId: actor.tenantId,
        roomId,
        senderType: actor.actorType,
        senderId: actor.actorId,
        status: 'PENDING',
      },
      orderBy: { scheduledFor: 'asc' },
      take: 50,
    });
    return rows.map((s) => ({
      id: s.id,
      roomId: s.roomId,
      senderName: s.senderName,
      body: s.body,
      scheduledFor: s.scheduledFor.toISOString(),
      status: s.status,
      createdAt: s.createdAt.toISOString(),
    }));
  }

  async scheduleMessage(
    actor: ChatActor,
    roomId: string,
    body: string,
    scheduledForRaw: string
  ): Promise<ScheduledChatMessageItem> {
    await this.assertParticipant(actor, roomId);
    const scheduledFor = new Date(scheduledForRaw);
    if (Number.isNaN(scheduledFor.getTime()) || scheduledFor.getTime() < Date.now() - 5000) {
      throw new BadRequestException('Choose a valid future date and time.');
    }
    const created = await prisma.scheduledChatMessage.create({
      data: {
        tenantId: actor.tenantId,
        roomId,
        senderType: actor.actorType,
        senderId: actor.actorId,
        senderName: actor.displayName,
        body: body.trim(),
        scheduledFor,
        status: 'PENDING',
      },
    });
    return {
      id: created.id,
      roomId: created.roomId,
      senderName: created.senderName,
      body: created.body,
      scheduledFor: created.scheduledFor.toISOString(),
      status: created.status,
      createdAt: created.createdAt.toISOString(),
    };
  }

  async cancelScheduled(actor: ChatActor, roomId: string, scheduledId: string): Promise<{ deleted: true }> {
    await this.assertParticipant(actor, roomId);
    const row = await prisma.scheduledChatMessage.findFirst({
      where: {
        id: scheduledId,
        tenantId: actor.tenantId,
        roomId,
        senderType: actor.actorType,
        senderId: actor.actorId,
      },
    });
    if (!row) throw new NotFoundException('Scheduled message not found.');
    await prisma.scheduledChatMessage.update({
      where: { id: row.id },
      data: { status: 'CANCELLED' },
    });
    return { deleted: true };
  }

  async flushDueScheduledMessages(tenantId?: string, roomId?: string) {
    const due = await prisma.scheduledChatMessage.findMany({
      where: {
        ...(tenantId ? { tenantId } : {}),
        ...(roomId ? { roomId } : {}),
        status: 'PENDING',
        scheduledFor: { lte: new Date() },
      },
      orderBy: { scheduledFor: 'asc' },
      take: 30,
    });
    for (const job of due) {
      try {
        const msg = await prisma.$transaction(async (tx) => {
          const updated = await tx.scheduledChatMessage.updateMany({
            where: { id: job.id, status: 'PENDING' },
            data: { status: 'SENT' },
          });
          if (updated.count === 0) return null;
          const m = await tx.chatMessage.create({
            data: {
              tenantId: job.tenantId,
              roomId: job.roomId,
              senderType: job.senderType,
              senderId: job.senderId,
              senderName: job.senderName,
              kind: 'TEXT',
              body: job.body,
              reactions: {},
            },
          });
          await tx.scheduledChatMessage.update({
            where: { id: job.id },
            data: { sentMessageId: m.id },
          });
          await tx.chatRoom.update({
            where: { id: job.roomId },
            data: { lastMessageAt: m.createdAt },
          });
          return m;
        });
        if (msg) {
          this.emit({
            type: 'message.created',
            tenantId: job.tenantId,
            roomId: job.roomId,
            payload: { messageId: msg.id },
          });
        }
      } catch (err: any) {
        await prisma.scheduledChatMessage
          .update({
            where: { id: job.id },
            data: { status: 'FAILED', errorNote: String(err?.message || 'Send failed').slice(0, 200) },
          })
          .catch(() => {});
      }
    }
  }

  async listStickers(actor: ChatActor): Promise<ChatStickerItem[]> {
    const custom = await prisma.chatSticker.findMany({
      where: { tenantId: actor.tenantId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return [
      ...BUILTIN_STICKERS,
      ...custom.map((s) => ({ id: s.id, name: s.name, emoji: s.emoji, builtin: false })),
    ];
  }

  async createSticker(actor: ChatActor, name: string, emoji: string): Promise<ChatStickerItem> {
    if (actor.actorType !== 'STAFF') {
      throw new ForbiddenException('Only studio staff can add custom stickers.');
    }
    const created = await prisma.chatSticker.create({
      data: {
        tenantId: actor.tenantId,
        name: name.trim(),
        emoji: emoji.trim(),
        createdByActorId: actor.actorId,
      },
    });
    return { id: created.id, name: created.name, emoji: created.emoji, builtin: false };
  }

  async createReminderFromMessage(
    actor: ChatActor,
    roomId: string,
    messageId: string,
    opts?: { title?: string; dueAt?: string }
  ) {
    if (actor.actorType !== 'STAFF') {
      throw new ForbiddenException('Reminders from chat are available for staff accounts.');
    }
    await this.assertParticipant(actor, roomId);
    const msg = await prisma.chatMessage.findFirst({
      where: { id: messageId, tenantId: actor.tenantId, roomId },
    });
    if (!msg) throw new NotFoundException('Message not found.');
    const dueAt = opts?.dueAt ? new Date(opts.dueAt) : new Date(Date.now() + 60 * 60 * 1000);
    if (Number.isNaN(dueAt.getTime())) throw new BadRequestException('Invalid reminder due date.');

    const reminder = await prisma.reminder.create({
      data: {
        tenantId: actor.tenantId,
        title: (opts?.title || `Chat follow-up: ${msg.senderName}`).slice(0, 160),
        description: msg.body.slice(0, 900),
        category: 'FOLLOW_UP',
        priority: 'MEDIUM',
        visibility: 'PRIVATE',
        createdByActorType: 'STAFF',
        createdByActorId: actor.actorId,
        recipientActorType: 'STAFF',
        recipientActorId: actor.actorId,
        recipientName: actor.displayName,
        dueAt,
        advanceMinutes: [15],
        sourceModule: 'CHAT',
        sourceEntityId: msg.id,
        logs: {
          create: {
            tenantId: actor.tenantId,
            eventType: 'CREATED',
            channel: 'IN_APP',
            status: 'RECORDED',
            actorId: actor.actorId,
            note: 'Created from chat message',
          },
        },
      },
    });
    return { id: reminder.id, title: reminder.title, dueAt: reminder.dueAt.toISOString() };
  }

  async setTyping(actor: ChatActor, roomId: string) {
    await this.assertParticipant(actor, roomId);
    this.emit({
      type: 'typing',
      tenantId: actor.tenantId,
      roomId,
      payload: {
        actorKey: actorKey(actor.actorType, actor.actorId),
        displayName: actor.displayName,
        at: Date.now(),
      },
    });
    return { ok: true };
  }

  async editMessage(
    actor: ChatActor,
    roomId: string,
    messageId: string,
    input: EditChatMessageInput
  ): Promise<ChatMessageItem> {
    await this.assertParticipant(actor, roomId);
    const existing = await prisma.chatMessage.findFirst({
      where: { id: messageId, tenantId: actor.tenantId, roomId },
    });
    if (!existing) throw new NotFoundException('Message not found.');
    if (existing.senderType !== actor.actorType || existing.senderId !== actor.actorId) {
      throw new ForbiddenException('You can only edit your own messages.');
    }
    if (existing.deletedAt) throw new BadRequestException('Deleted messages cannot be edited.');
    if (Date.now() - existing.createdAt.getTime() > CHAT_EDIT_WINDOW_MS) {
      throw new BadRequestException('Messages can only be edited within 10 minutes.');
    }

    const updated = await prisma.chatMessage.update({
      where: { id: existing.id },
      data: { body: input.body.trim(), editedAt: new Date() },
      include: {
        replyTo: { select: { id: true, senderName: true, body: true, deletedAt: true } },
        poll: { include: { votes: true } },
      },
    });
    this.emit({ type: 'message.updated', tenantId: actor.tenantId, roomId, payload: { messageId: updated.id } });
    return this.mapMessage(actor, updated);
  }

  async deleteMessage(actor: ChatActor, roomId: string, messageId: string): Promise<ChatMessageItem> {
    const participant = await this.assertParticipant(actor, roomId);
    const existing = await prisma.chatMessage.findFirst({
      where: { id: messageId, tenantId: actor.tenantId, roomId },
    });
    if (!existing) throw new NotFoundException('Message not found.');
    const isOwner = existing.senderType === actor.actorType && existing.senderId === actor.actorId;
    const isAdminOrStudioOwner = participant.isAdmin || actor.staffRole === 'OWNER';
    if (!isOwner && !isAdminOrStudioOwner) {
      throw new ForbiddenException('You can only delete your own messages.');
    }

    const updated = await prisma.chatMessage.update({
      where: { id: existing.id },
      data: { deletedAt: existing.deletedAt ?? new Date() },
      include: {
        replyTo: { select: { id: true, senderName: true, body: true, deletedAt: true } },
        poll: { include: { votes: true } },
      },
    });
    this.emit({ type: 'message.deleted', tenantId: actor.tenantId, roomId, payload: { messageId: updated.id } });
    return this.mapMessage(actor, updated);
  }

  async toggleReaction(
    actor: ChatActor,
    roomId: string,
    messageId: string,
    emoji: string
  ): Promise<ChatMessageItem> {
    await this.assertParticipant(actor, roomId);
    const existing = await prisma.chatMessage.findFirst({
      where: { id: messageId, tenantId: actor.tenantId, roomId },
    });
    if (!existing) throw new NotFoundException('Message not found.');
    if (existing.deletedAt) throw new BadRequestException('Cannot react to a deleted message.');

    const key = actorKey(actor.actorType, actor.actorId);
    const reactions = normalizeReactions(existing.reactions);
    const current = reactions[emoji] ?? [];
    if (current.includes(key)) {
      const next = current.filter((x) => x !== key);
      if (next.length === 0) delete reactions[emoji];
      else reactions[emoji] = next;
    } else {
      reactions[emoji] = [...current, key];
    }

    const updated = await prisma.chatMessage.update({
      where: { id: existing.id },
      data: { reactions },
      include: {
        replyTo: { select: { id: true, senderName: true, body: true, deletedAt: true } },
        poll: { include: { votes: true } },
      },
    });
    this.emit({ type: 'message.reacted', tenantId: actor.tenantId, roomId, payload: { messageId: updated.id } });
    return this.mapMessage(actor, updated);
  }

  async markRead(actor: ChatActor, roomId: string): Promise<{ ok: true }> {
    await this.assertParticipant(actor, roomId);
    const now = new Date();
    await prisma.chatParticipant.updateMany({
      where: {
        tenantId: actor.tenantId,
        roomId,
        actorType: actor.actorType,
        actorId: actor.actorId,
      },
      data: { lastReadAt: now },
    });
    this.emit({
      type: 'room.read',
      tenantId: actor.tenantId,
      roomId,
      payload: { actorKey: actorKey(actor.actorType, actor.actorId), lastReadAt: now.toISOString() },
    });
    return { ok: true };
  }
}
