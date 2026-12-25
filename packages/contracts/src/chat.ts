import { z } from 'zod';

export const ChatActorTypeSchema = z.enum(['STAFF', 'STUDENT']);
export type ChatActorType = z.infer<typeof ChatActorTypeSchema>;

export const ChatRoomKindSchema = z.enum(['DIRECT', 'GROUP']);
export type ChatRoomKind = z.infer<typeof ChatRoomKindSchema>;

export type ChatMessageKind = 'TEXT' | 'VOICE' | 'POLL' | 'STICKER';
export type ChatAttachmentKind = 'IMAGE' | 'AUDIO' | 'VIDEO' | 'DOCUMENT';

export interface ChatAttachmentMeta {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  kind: ChatAttachmentKind;
}

export interface ChatPollOptionView {
  id: string;
  text: string;
  votes: Array<{ actorKey: string; actorName: string }>;
  voteCount: number;
  votedByMe: boolean;
}

export interface ChatPollView {
  id: string;
  question: string;
  allowMultiple: boolean;
  totalVotes: number;
  options: ChatPollOptionView[];
}

export interface ChatContact {
  actorType: ChatActorType;
  actorId: string;
  displayName: string;
  roleLabel: string;
  subtitle?: string | null;
}

export interface ChatParticipantSummary {
  id: string;
  actorType: ChatActorType;
  actorId: string;
  displayName: string;
  roleLabel: string;
  isAdmin: boolean;
  /** In a batch group because of the batch, not added by hand. */
  auto: boolean;
  lastReadAt: string;
  lastSeenAt: string | null;
  online: boolean;
}

export interface ChatMessageReplyPreview {
  id: string;
  senderName: string;
  body: string;
  deleted: boolean;
}

export interface ChatMessageItem {
  id: string;
  roomId: string;
  senderType: ChatActorType;
  senderId: string;
  senderName: string;
  kind: ChatMessageKind;
  body: string;
  attachments: ChatAttachmentMeta[];
  mentions: string[];
  stickerId: string | null;
  poll: ChatPollView | null;
  replyToId: string | null;
  replyTo: ChatMessageReplyPreview | null;
  reactions: Record<string, string[]>;
  editedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
  isMine: boolean;
}

export interface ChatMessagesPage {
  messages: ChatMessageItem[];
  hasMore: boolean;
  nextBefore: string | null;
}

export interface ChatRoomSummary {
  id: string;
  kind: ChatRoomKind;
  batchId: string | null;
  name: string;
  description: string | null;
  unreadCount: number;
  lastMessageAt: string | null;
  lastMessage: {
    id: string;
    senderName: string;
    body: string;
    deleted: boolean;
    createdAt: string;
  } | null;
  participants: ChatParticipantSummary[];
  peer: ChatParticipantSummary | null;
}

export interface ScheduledChatMessageItem {
  id: string;
  roomId: string;
  senderName: string;
  body: string;
  scheduledFor: string;
  status: string;
  createdAt: string;
}

export interface ChatStickerItem {
  id: string;
  name: string;
  emoji: string;
  builtin?: boolean;
}

export interface ChatMeIdentity {
  actorType: ChatActorType;
  actorId: string;
  actorKey: string;
  displayName: string;
  roleLabel: string;
}

export const CreateDirectChatSchema = z.object({
  targetActorType: ChatActorTypeSchema,
  targetActorId: z.string().uuid(),
});
export type CreateDirectChatInput = z.infer<typeof CreateDirectChatSchema>;

export const CreateGroupChatSchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(300).optional().nullable(),
  members: z
    .array(
      z.object({
        actorType: ChatActorTypeSchema,
        actorId: z.string().uuid(),
      })
    )
    .min(1)
    .max(100),
});
export type CreateGroupChatInput = z.infer<typeof CreateGroupChatSchema>;

export const UpdateGroupRoomSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  description: z.string().trim().max(300).optional().nullable(),
});
export type UpdateGroupRoomInput = z.infer<typeof UpdateGroupRoomSchema>;

export const AddGroupMemberSchema = z.object({
  actorType: ChatActorTypeSchema,
  actorId: z.string().uuid(),
});

export const ChatAttachmentRefSchema = z.object({
  id: z.string().uuid(),
  fileName: z.string().min(1).max(200),
  mimeType: z.string().min(1).max(120),
  sizeBytes: z.number().int().min(1),
  kind: z.enum(['IMAGE', 'AUDIO', 'VIDEO', 'DOCUMENT']),
});

export const SendChatMessageSchema = z.object({
  kind: z.enum(['TEXT', 'VOICE', 'STICKER']).default('TEXT'),
  body: z.string().trim().max(4000).default(''),
  attachments: z.array(ChatAttachmentRefSchema).max(5).default([]),
  mentions: z.array(z.string().max(120)).max(20).default([]),
  stickerId: z.string().max(100).optional().nullable(),
  replyToId: z.string().uuid().optional().nullable(),
});
export type SendChatMessageInput = z.input<typeof SendChatMessageSchema>;

export const EditChatMessageSchema = z.object({
  body: z.string().trim().min(1).max(4000),
});
export type EditChatMessageInput = z.infer<typeof EditChatMessageSchema>;

export const ReactChatMessageSchema = z.object({
  emoji: z.string().trim().min(1).max(16),
});

export const CreateChatPollSchema = z.object({
  question: z.string().trim().min(2).max(300),
  options: z.array(z.string().trim().min(1).max(120)).min(2).max(8),
  allowMultiple: z.boolean().default(false),
});
export type CreateChatPollInput = z.input<typeof CreateChatPollSchema>;

export const VoteChatPollSchema = z.object({
  optionId: z.string().min(1).max(60),
});

export const ScheduleChatMessageSchema = z.object({
  body: z.string().trim().min(1).max(4000),
  scheduledFor: z.string().min(1),
});

export const UploadChatAttachmentSchema = z.object({
  fileName: z.string().trim().min(1).max(200),
  mimeType: z.string().trim().min(1).max(120),
  contentBase64: z.string().min(1),
});

export const CreateStickerSchema = z.object({
  name: z.string().trim().min(1).max(40),
  emoji: z.string().trim().min(1).max(16),
});

export const ChatMessageToReminderSchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  dueAt: z.string().optional(),
});
