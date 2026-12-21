-- Stage 1: Core In-App Reminders (YogaOS, ready for Leo AI & future external channels)
CREATE TABLE "Reminder" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "category" TEXT NOT NULL DEFAULT 'GENERAL',
    "priority" TEXT NOT NULL DEFAULT 'MEDIUM',
    "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
    "visibility" TEXT NOT NULL DEFAULT 'PRIVATE',
    "createdByActorType" TEXT NOT NULL DEFAULT 'STAFF',
    "createdByActorId" TEXT NOT NULL,
    "recipientActorType" TEXT NOT NULL DEFAULT 'STAFF',
    "recipientActorId" TEXT NOT NULL,
    "recipientName" TEXT,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "snoozedUntil" TIMESTAMP(3),
    "advanceMinutes" INTEGER[] DEFAULT ARRAY[15]::INTEGER[],
    "recurrenceRule" TEXT,
    "sourceModule" TEXT,
    "sourceEntityId" TEXT,
    "acknowledgedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Reminder_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ReminderDeliveryLog" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "reminderId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'IN_APP',
    "status" TEXT NOT NULL DEFAULT 'RECORDED',
    "note" TEXT,
    "actorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReminderDeliveryLog_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ReminderTemplate" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "category" TEXT NOT NULL DEFAULT 'GENERAL',
    "priority" TEXT NOT NULL DEFAULT 'MEDIUM',
    "advanceMinutes" INTEGER[] DEFAULT ARRAY[15]::INTEGER[],
    "recurrenceRule" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReminderTemplate_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Reminder_tenantId_recipientActorType_recipientActorId_statu_idx" ON "Reminder"("tenantId", "recipientActorType", "recipientActorId", "status", "dueAt");
CREATE INDEX "Reminder_tenantId_dueAt_idx" ON "Reminder"("tenantId", "dueAt");
CREATE INDEX "ReminderDeliveryLog_tenantId_reminderId_createdAt_idx" ON "ReminderDeliveryLog"("tenantId", "reminderId", "createdAt");
CREATE INDEX "ReminderTemplate_tenantId_category_idx" ON "ReminderTemplate"("tenantId", "category");

ALTER TABLE "ReminderDeliveryLog" ADD CONSTRAINT "ReminderDeliveryLog_reminderId_fkey" FOREIGN KEY ("reminderId") REFERENCES "Reminder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
