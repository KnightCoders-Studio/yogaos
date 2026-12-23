import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  reminderFindFirst,
  reminderCreate,
  reminderUpdate,
  reminderDelete,
  reminderFindMany,
  deliveryLogCreate,
  orgMemberFindFirst,
} = vi.hoisted(() => ({
  reminderFindFirst: vi.fn(),
  reminderCreate: vi.fn(),
  reminderUpdate: vi.fn(),
  reminderDelete: vi.fn(),
  reminderFindMany: vi.fn(),
  deliveryLogCreate: vi.fn(),
  orgMemberFindFirst: vi.fn(),
}));

vi.mock('@yogaos/database', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@yogaos/database')>()),
  prisma: {
    reminder: {
      findFirst: reminderFindFirst,
      create: reminderCreate,
      update: reminderUpdate,
      delete: reminderDelete,
      findMany: reminderFindMany,
    },
    reminderDeliveryLog: { create: deliveryLogCreate },
    organizationMember: { findFirst: orgMemberFindFirst },
  },
}));

import { RemindersService } from '../src/modules/reminders/reminders.service.js';
import { ReminderChannelsService } from '../src/modules/reminders/reminder-channels.service.js';

describe('YogaOS Reminders Stages 1-3', () => {
  const service = new RemindersService();
  const channels = new ReminderChannelsService();

  const staffActor = {
    id: 'usr-teacher',
    activeTenantId: 'tenant-1',
    activeRole: 'INSTRUCTOR',
    fullName: 'Varsha',
    email: 'varsha@studio.test',
  } as any;

  const ownerActor = {
    id: 'usr-owner',
    activeTenantId: 'tenant-1',
    activeRole: 'OWNER',
    fullName: 'Sachin',
    email: 'owner@studio.test',
  } as any;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects editing or acting on private reminders belonging to another user', async () => {
    reminderFindFirst.mockResolvedValue({
      id: 'rem-1',
      tenantId: 'tenant-1',
      visibility: 'PRIVATE',
      createdByActorType: 'STAFF',
      createdByActorId: 'usr-other',
      recipientActorType: 'STAFF',
      recipientActorId: 'usr-other',
    });

    await expect(service.performAction(staffActor, 'rem-1', 'COMPLETE')).rejects.toThrow(
      'cannot update this reminder'
    );
  });

  it('creates next weekly occurrence when completing a WEEKLY recurring reminder', async () => {
    const due = new Date('2027-01-10T07:00:00.000Z');
    reminderFindFirst.mockResolvedValue({
      id: 'rem-rec',
      tenantId: 'tenant-1',
      title: 'Morning Prana',
      description: null,
      category: 'CLASS',
      priority: 'HIGH',
      status: 'SCHEDULED',
      visibility: 'PRIVATE',
      createdByActorType: 'STAFF',
      createdByActorId: 'usr-owner',
      recipientActorType: 'STAFF',
      recipientActorId: 'usr-owner',
      recipientName: 'Sachin',
      dueAt: due,
      advanceMinutes: [15],
      recurrenceRule: 'WEEKLY',
    });
    reminderUpdate.mockResolvedValue({
      id: 'rem-rec',
      tenantId: 'tenant-1',
      title: 'Morning Prana',
      description: null,
      category: 'CLASS',
      priority: 'HIGH',
      status: 'COMPLETED',
      visibility: 'PRIVATE',
      createdByActorType: 'STAFF',
      createdByActorId: 'usr-owner',
      recipientActorType: 'STAFF',
      recipientActorId: 'usr-owner',
      recipientName: 'Sachin',
      dueAt: due,
      snoozedUntil: null,
      advanceMinutes: [15],
      recurrenceRule: 'WEEKLY',
      sourceModule: null,
      sourceEntityId: null,
      acknowledgedAt: null,
      completedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
      logs: [],
    });
    reminderCreate.mockResolvedValue({ id: 'rem-next' });

    const completed = await service.performAction(ownerActor, 'rem-rec', 'COMPLETE');
    expect(completed.status).toBe('COMPLETED');
    expect(reminderCreate).toHaveBeenCalledTimes(1);
    const nextDue: Date = reminderCreate.mock.calls[0]![0].data.dueAt;
    expect(nextDue.toISOString().slice(0, 10)).toBe('2027-01-17');
  });

  it('never fabricates external WhatsApp delivery when env credentials are missing', async () => {
    const prevToken = process.env.WHATSAPP_CLOUD_TOKEN;
    const prevPhone = process.env.WHATSAPP_PHONE_NUMBER_ID;
    delete process.env.WHATSAPP_CLOUD_TOKEN;
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;

    try {
      reminderFindFirst.mockResolvedValue({
        id: 'rem-wa',
        tenantId: 'tenant-1',
        title: 'Fee Follow Up',
        description: 'Invoice #101',
        visibility: 'PRIVATE',
        createdByActorType: 'STAFF',
        createdByActorId: 'usr-owner',
        recipientActorType: 'STAFF',
        recipientActorId: 'usr-owner',
        dueAt: new Date(),
      });
      deliveryLogCreate.mockResolvedValue({ id: 'log-1' });

      const result = await channels.dispatch(ownerActor, 'rem-wa', 'WHATSAPP', '+919876543210');
      expect(result.sent).toBe(false);
      expect(result.configured).toBe(false);
      expect(result.status).toBe('FAILED');
      expect(deliveryLogCreate).toHaveBeenCalledTimes(1);
    } finally {
      if (prevToken !== undefined) process.env.WHATSAPP_CLOUD_TOKEN = prevToken;
      if (prevPhone !== undefined) process.env.WHATSAPP_PHONE_NUMBER_ID = prevPhone;
    }
  });
});
