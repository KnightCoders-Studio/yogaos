-- YogaOS Chat V2: attachments, voice notes, polls, scheduled messages, stickers, batch groups, presence
ALTER TABLE "ChatRoom" ADD COLUMN "batchId" TEXT;
CREATE UNIQUE INDEX "ChatRoom_batchId_key" ON "ChatRoom"("batchId");

ALTER TABLE "ChatParticipant" ADD COLUMN "lastSeenAt" TIMESTAMP(3);

ALTER TABLE "ChatMessage"
  ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'TEXT',
  ADD COLUMN "attachments" JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN "mentions" JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN "stickerId" TEXT;

CREATE TABLE "ChatAttachment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "uploaderType" TEXT NOT NULL,
    "uploaderId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "storagePath" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatAttachment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ChatPoll" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "options" JSONB NOT NULL,
    "allowMultiple" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatPoll_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ChatPollVote" (
    "id" TEXT NOT NULL,
    "pollId" TEXT NOT NULL,
    "optionId" TEXT NOT NULL,
    "actorKey" TEXT NOT NULL,
    "actorName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatPollVote_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ScheduledChatMessage" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "senderType" TEXT NOT NULL,
    "senderId" TEXT NOT NULL,
    "senderName" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "scheduledFor" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "errorNote" TEXT,
    "sentMessageId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ScheduledChatMessage_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ChatSticker" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "emoji" TEXT NOT NULL,
    "attachmentUrl" TEXT,
    "createdByActorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatSticker_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ChatAttachment_tenantId_roomId_createdAt_idx" ON "ChatAttachment"("tenantId", "roomId", "createdAt");
CREATE UNIQUE INDEX "ChatPoll_messageId_key" ON "ChatPoll"("messageId");
CREATE INDEX "ChatPoll_tenantId_roomId_idx" ON "ChatPoll"("tenantId", "roomId");
CREATE UNIQUE INDEX "ChatPollVote_pollId_actorKey_optionId_key" ON "ChatPollVote"("pollId", "actorKey", "optionId");
CREATE INDEX "ScheduledChatMessage_tenantId_roomId_status_scheduledFor_idx" ON "ScheduledChatMessage"("tenantId", "roomId", "status", "scheduledFor");
CREATE INDEX "ChatSticker_tenantId_idx" ON "ChatSticker"("tenantId");

ALTER TABLE "ChatAttachment" ADD CONSTRAINT "ChatAttachment_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "ChatRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChatPoll" ADD CONSTRAINT "ChatPoll_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "ChatMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChatPollVote" ADD CONSTRAINT "ChatPollVote_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "ChatPoll"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ScheduledChatMessage" ADD CONSTRAINT "ScheduledChatMessage_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "ChatRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;
