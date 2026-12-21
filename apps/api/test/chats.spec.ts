import { describe, expect, it, vi, beforeEach } from 'vitest';

const {
  roomFindUnique,
  participantFindFirst,
  messageFindFirst,
  messageUpdate,
  attachmentCount,
} = vi.hoisted(() => ({
  roomFindUnique: vi.fn(),
  participantFindFirst: vi.fn(),
  messageFindFirst: vi.fn(),
  messageUpdate: vi.fn(),
  attachmentCount: vi.fn(),
}));

vi.mock('@yogaos/database', () => ({
  prisma: {
    chatRoom: { findUnique: roomFindUnique },
    chatParticipant: { findFirst: participantFindFirst },
    chatMessage: { findFirst: messageFindFirst, update: messageUpdate },
    chatAttachment: { count: attachmentCount },
  },
}));

import { ChatsService, CHAT_EDIT_WINDOW_MS } from '../src/modules/chats/chats.service.js';

describe('YogaOS Chat V2 Security & Lifecycle', () => {
  const service = new ChatsService({ hashToken: (t: string) => t } as any);

  const studentActor = {
    tenantId: 'tenant-1',
    actorType: 'STUDENT' as const,
    actorId: 'stu-1',
    displayName: 'Ananya',
    roleLabel: 'Student',
  };

  const teacherActor = {
    tenantId: 'tenant-1',
    actorType: 'STAFF' as const,
    actorId: 'usr-teacher',
    displayName: 'Acharya Varsha',
    roleLabel: 'Teacher',
    staffRole: 'INSTRUCTOR',
  };

  const ownerActor = {
    tenantId: 'tenant-1',
    actorType: 'STAFF' as const,
    actorId: 'usr-owner',
    displayName: 'Sachin',
    roleLabel: 'Owner',
    staffRole: 'OWNER',
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('prevents Student-to-Student direct messaging', async () => {
    await expect(
      service.createOrGetDirectRoom(studentActor, {
        targetActorType: 'STUDENT',
        targetActorId: 'stu-2',
      })
    ).rejects.toThrow('Students can message studio owners, teachers, and staff');
  });

  it('blocks non-participants / cross-tenant actors from reading room messages', async () => {
    participantFindFirst.mockResolvedValue(null);
    await expect(service.listMessages(teacherActor, 'room-other-tenant')).rejects.toThrow(
      'not a participant'
    );
  });

  it('enforces 10-minute edit window on own messages', async () => {
    participantFindFirst.mockResolvedValue({
      id: 'p1',
      isAdmin: false,
      room: { tenantId: 'tenant-1', kind: 'DIRECT' },
    });
    messageFindFirst.mockResolvedValue({
      id: 'msg-old',
      tenantId: 'tenant-1',
      roomId: 'room-1',
      senderType: 'STAFF',
      senderId: 'usr-teacher',
      deletedAt: null,
      createdAt: new Date(Date.now() - CHAT_EDIT_WINDOW_MS - 10_000),
    });

    await expect(
      service.editMessage(teacherActor, 'room-1', 'msg-old', { body: 'Edited too late' })
    ).rejects.toThrow('10 minutes');
  });

  it('forbids non-author non-admin from deleting another user message, but allows Owner', async () => {
    participantFindFirst.mockResolvedValue({
      id: 'p1',
      isAdmin: false,
      room: { tenantId: 'tenant-1', kind: 'GROUP' },
    });
    messageFindFirst.mockResolvedValue({
      id: 'msg-1',
      tenantId: 'tenant-1',
      roomId: 'room-1',
      senderType: 'STAFF',
      senderId: 'usr-other',
      deletedAt: null,
      createdAt: new Date(),
    });

    await expect(service.deleteMessage(teacherActor, 'room-1', 'msg-1')).rejects.toThrow(
      'only delete your own messages'
    );

    messageUpdate.mockResolvedValue({
      id: 'msg-1',
      roomId: 'room-1',
      senderType: 'STAFF',
      senderId: 'usr-other',
      senderName: 'Other',
      kind: 'TEXT',
      body: 'hi',
      attachments: [],
      mentions: [],
      reactions: {},
      replyToId: null,
      replyTo: null,
      poll: null,
      editedAt: null,
      deletedAt: new Date(),
      createdAt: new Date(),
    });

    const deleted = await service.deleteMessage(ownerActor, 'room-1', 'msg-1');
    expect(deleted.body).toBe('This message was deleted');
  });

  it('rejects unsupported attachment mime types and attachments from another room', async () => {
    participantFindFirst.mockResolvedValue({
      id: 'p1',
      isAdmin: true,
      room: { tenantId: 'tenant-1', kind: 'DIRECT' },
    });

    await expect(
      service.uploadAttachment(teacherActor, 'room-1', {
        fileName: 'payload.exe',
        mimeType: 'application/x-msdownload',
        contentBase64: Buffer.from('abc').toString('base64'),
      })
    ).rejects.toThrow('Unsupported attachment type');

    attachmentCount.mockResolvedValue(0);
    await expect(
      service.sendMessage(teacherActor, 'room-1', {
        kind: 'TEXT',
        body: 'hi',
        attachments: [
          {
            id: '00000000-0000-0000-0000-000000000001',
            fileName: 'doc.pdf',
            mimeType: 'application/pdf',
            sizeBytes: 100,
            kind: 'DOCUMENT',
          },
        ],
      })
    ).rejects.toThrow('do not belong to this chat');
  });

  it('rejects scheduling messages in the past', async () => {
    participantFindFirst.mockResolvedValue({
      id: 'p1',
      isAdmin: true,
      room: { tenantId: 'tenant-1', kind: 'DIRECT' },
    });

    await expect(
      service.scheduleMessage(teacherActor, 'room-1', 'Namaste', '2020-01-01T10:00:00.000Z')
    ).rejects.toThrow('valid future date');
  });
});
