import { addDays, localDay, paidUntilFrom, storedDay } from '../classes/batch-fees.service.js';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { prisma } from '@yogaos/database';
import type {
  CreateReminderInput,
  ReminderDueSummary,
  ReminderItem,
  ReminderStatus,
  ReminderTemplateItem,
  UpdateReminderInput,
} from '@yogaos/contracts';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';

const ACTIVE_STATUSES = ['SCHEDULED', 'DUE', 'SNOOZED', 'ACKNOWLEDGED'];

@Injectable()
export class RemindersService {
  private mapReminder(r: any): ReminderItem {
    const now = Date.now();
    const targetTime = r.snoozedUntil ? new Date(r.snoozedUntil).getTime() : new Date(r.dueAt).getTime();
    let effectiveStatus: ReminderItem['effectiveStatus'] = r.status as ReminderStatus;
    if (ACTIVE_STATUSES.includes(r.status) && r.status !== 'ACKNOWLEDGED' && targetTime < now) {
      effectiveStatus = 'OVERDUE';
    }
    return {
      id: r.id,
      tenantId: r.tenantId,
      title: r.title,
      description: r.description,
      category: r.category,
      priority: r.priority,
      status: r.status,
      effectiveStatus,
      visibility: r.visibility,
      createdByActorType: r.createdByActorType,
      createdByActorId: r.createdByActorId,
      recipientActorType: r.recipientActorType,
      recipientActorId: r.recipientActorId,
      recipientName: r.recipientName,
      dueAt: new Date(r.dueAt).toISOString(),
      snoozedUntil: r.snoozedUntil ? new Date(r.snoozedUntil).toISOString() : null,
      advanceMinutes: Array.isArray(r.advanceMinutes) ? r.advanceMinutes : [15],
      recurrenceRule: r.recurrenceRule,
      sourceModule: r.sourceModule,
      sourceEntityId: r.sourceEntityId,
      acknowledgedAt: r.acknowledgedAt ? new Date(r.acknowledgedAt).toISOString() : null,
      completedAt: r.completedAt ? new Date(r.completedAt).toISOString() : null,
      createdAt: new Date(r.createdAt).toISOString(),
      updatedAt: new Date(r.updatedAt).toISOString(),
      ...(Array.isArray(r.logs)
        ? {
            logs: r.logs.map((l: any) => ({
              id: l.id,
              eventType: l.eventType,
              channel: l.channel,
              status: l.status,
              note: l.note,
              createdAt: new Date(l.createdAt).toISOString(),
            })),
          }
        : {}),
    };
  }

  private visibleWhere(user: AuthenticatedUser, tenantId: string) {
    if (user.activeRole === 'OWNER') {
      return { tenantId };
    }
    return {
      tenantId,
      OR: [
        { recipientActorType: 'STAFF', recipientActorId: user.id },
        { createdByActorType: 'STAFF', createdByActorId: user.id },
        { visibility: 'TEAM' },
      ],
    };
  }

  async list(user: AuthenticatedUser, filter = 'all'): Promise<ReminderItem[]> {
    const tenantId = user.activeTenantId;
    if (!tenantId) throw new BadRequestException('Organization context required.');

    const base = this.visibleWhere(user, tenantId);
    const now = new Date();
    const where: any = { ...base };

    if (filter === 'upcoming') {
      where.status = { in: ACTIVE_STATUSES };
      where.dueAt = { gte: now };
    } else if (filter === 'due') {
      where.status = { in: ACTIVE_STATUSES };
      where.dueAt = { lte: new Date(now.getTime() + 60 * 60 * 1000) };
    } else if (filter === 'completed') {
      where.status = { in: ['COMPLETED', 'CANCELLED'] };
    } else if (filter === 'team') {
      where.visibility = 'TEAM';
    }

    const rows = await prisma.reminder.findMany({
      where,
      include: { logs: { orderBy: { createdAt: 'desc' }, take: 5 } },
      orderBy: filter === 'completed' ? { updatedAt: 'desc' } : { dueAt: 'asc' },
      take: 150,
    });
    return rows.map((r) => this.mapReminder(r));
  }

  async dueSummary(user: AuthenticatedUser): Promise<ReminderDueSummary> {
    const tenantId = user.activeTenantId;
    if (!tenantId) return { dueCount: 0, overdueCount: 0, upcomingTodayCount: 0, items: [] };

    const now = new Date();
    const endOfDay = new Date(now);
    endOfDay.setHours(23, 59, 59, 999);

    const rows = await prisma.reminder.findMany({
      where: {
        tenantId,
        recipientActorType: 'STAFF',
        recipientActorId: user.id,
        status: { in: ACTIVE_STATUSES },
        dueAt: { lte: endOfDay },
      },
      orderBy: { dueAt: 'asc' },
      take: 50,
    });

    const mapped = rows.map((r) => this.mapReminder(r));
    const overdueCount = mapped.filter((r) => r.effectiveStatus === 'OVERDUE').length;
    const dueCount = mapped.filter((r) => {
      const target = r.snoozedUntil ? new Date(r.snoozedUntil).getTime() : new Date(r.dueAt).getTime();
      return target <= now.getTime() + 15 * 60 * 1000 && r.status !== 'ACKNOWLEDGED';
    }).length;

    return {
      dueCount,
      overdueCount,
      upcomingTodayCount: mapped.length,
      items: mapped.slice(0, 8),
    };
  }

  async create(user: AuthenticatedUser, input: CreateReminderInput): Promise<ReminderItem> {
    const tenantId = user.activeTenantId;
    if (!tenantId) throw new BadRequestException('Organization context required.');

    const dueAt = new Date(input.dueAt);
    if (Number.isNaN(dueAt.getTime())) {
      throw new BadRequestException('Invalid due date/time.');
    }

    const recipientActorType = input.recipientActorType ?? 'STAFF';
    const recipientActorId = input.recipientActorId ?? user.id;
    // The name always comes from this studio's own records, so a recipient of another studio is refused.
    let recipientName: string | null;

    if (recipientActorId === user.id && recipientActorType === 'STAFF') {
      recipientName = user.fullName || user.email || null;
    } else if (recipientActorType === 'STAFF') {
      const m = await prisma.organizationMember.findFirst({
        where: { tenantId, userId: recipientActorId, status: 'ACTIVE' },
        include: { user: { select: { fullName: true, email: true } } },
      });
      if (!m) throw new NotFoundException('Recipient staff member not found in this studio.');
      recipientName = m.user.fullName || m.user.email;
    } else {
      const s = await prisma.student.findFirst({
        where: { tenantId, id: recipientActorId, deletedAt: null },
        select: { fullName: true },
      });
      if (!s) throw new NotFoundException('Recipient student not found in this studio.');
      recipientName = s.fullName;
    }

    const created = await prisma.reminder.create({
      data: {
        tenantId,
        title: input.title.trim(),
        description: input.description?.trim() || null,
        category: input.category ?? 'GENERAL',
        priority: input.priority ?? 'MEDIUM',
        status: 'SCHEDULED',
        visibility: input.visibility ?? 'PRIVATE',
        createdByActorType: 'STAFF',
        createdByActorId: user.id,
        recipientActorType,
        recipientActorId,
        recipientName,
        dueAt,
        advanceMinutes: input.advanceMinutes ?? [15],
        recurrenceRule: input.recurrenceRule && input.recurrenceRule !== 'NONE' ? input.recurrenceRule : null,
        sourceModule: input.sourceModule ?? null,
        sourceEntityId: input.sourceEntityId ?? null,
        logs: {
          create: {
            tenantId,
            eventType: 'CREATED',
            channel: 'IN_APP',
            status: 'RECORDED',
            actorId: user.id,
            note: `Scheduled for ${dueAt.toISOString()}`,
          },
        },
      },
      include: { logs: { orderBy: { createdAt: 'desc' }, take: 5 } },
    });

    return this.mapReminder(created);
  }

  async update(user: AuthenticatedUser, id: string, input: UpdateReminderInput): Promise<ReminderItem> {
    const tenantId = user.activeTenantId;
    if (!tenantId) throw new BadRequestException('Organization context required.');

    const existing = await prisma.reminder.findFirst({ where: { id, tenantId } });
    if (!existing) throw new NotFoundException('Reminder not found.');

    const canEdit =
      user.activeRole === 'OWNER' ||
      (existing.createdByActorType === 'STAFF' && existing.createdByActorId === user.id) ||
      (existing.recipientActorType === 'STAFF' && existing.recipientActorId === user.id);
    if (!canEdit) throw new ForbiddenException('You do not have permission to edit this reminder.');

    const nextDue = input.dueAt ? new Date(input.dueAt) : undefined;
    if (nextDue && Number.isNaN(nextDue.getTime())) {
      throw new BadRequestException('Invalid due date/time.');
    }

    const updated = await prisma.reminder.update({
      where: { id: existing.id },
      data: {
        ...(input.title !== undefined ? { title: input.title.trim() } : {}),
        ...(input.description !== undefined ? { description: input.description?.trim() || null } : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.priority !== undefined ? { priority: input.priority } : {}),
        ...(input.visibility !== undefined ? { visibility: input.visibility } : {}),
        ...(nextDue ? { dueAt: nextDue, snoozedUntil: null } : {}),
        ...(input.advanceMinutes !== undefined ? { advanceMinutes: input.advanceMinutes } : {}),
        ...(input.recurrenceRule !== undefined
          ? { recurrenceRule: input.recurrenceRule === 'NONE' ? null : input.recurrenceRule }
          : {}),
        logs: {
          create: {
            tenantId,
            eventType: 'UPDATED',
            channel: 'IN_APP',
            status: 'RECORDED',
            actorId: user.id,
          },
        },
      },
      include: { logs: { orderBy: { createdAt: 'desc' }, take: 5 } },
    });

    return this.mapReminder(updated);
  }

  async performAction(
    user: AuthenticatedUser,
    id: string,
    action: 'ACKNOWLEDGE' | 'SNOOZE' | 'COMPLETE' | 'CANCEL',
    snoozeMinutes = 15,
    note?: string | null
  ): Promise<ReminderItem> {
    const tenantId = user.activeTenantId;
    if (!tenantId) throw new BadRequestException('Organization context required.');

    const existing = await prisma.reminder.findFirst({ where: { id, tenantId } });
    if (!existing) throw new NotFoundException('Reminder not found.');

    const canAct =
      user.activeRole === 'OWNER' ||
      existing.visibility === 'TEAM' ||
      (existing.createdByActorType === 'STAFF' && existing.createdByActorId === user.id) ||
      (existing.recipientActorType === 'STAFF' && existing.recipientActorId === user.id);
    if (!canAct) throw new ForbiddenException('You cannot update this reminder.');

    const now = new Date();
    let data: any = {};
    let eventType = action;
    if (action === 'ACKNOWLEDGE') {
      data = { status: 'ACKNOWLEDGED', acknowledgedAt: now };
      eventType = 'ACKNOWLEDGED' as any;
    } else if (action === 'SNOOZE') {
      const next = new Date(now.getTime() + snoozeMinutes * 60 * 1000);
      data = { status: 'SNOOZED', snoozedUntil: next };
      eventType = 'SNOOZED' as any;
    } else if (action === 'COMPLETE') {
      data = { status: 'COMPLETED', completedAt: now };
      eventType = 'COMPLETED' as any;
    } else if (action === 'CANCEL') {
      data = { status: 'CANCELLED' };
      eventType = 'CANCELLED' as any;
    }

    const updated = await prisma.reminder.update({
      where: { id: existing.id },
      data: {
        ...data,
        logs: {
          create: {
            tenantId,
            eventType,
            channel: 'IN_APP',
            status: 'RECORDED',
            actorId: user.id,
            note: note?.trim() || (action === 'SNOOZE' ? `Snoozed ${snoozeMinutes} min` : null),
          },
        },
      },
      include: { logs: { orderBy: { createdAt: 'desc' }, take: 5 } },
    });

    if (
      action === 'COMPLETE' &&
      existing.status !== 'COMPLETED' &&
      existing.recurrenceRule &&
      ['DAILY', 'WEEKLY', 'MONTHLY'].includes(existing.recurrenceRule)
    ) {
      const nextDue = new Date(existing.dueAt);
      if (existing.recurrenceRule === 'DAILY') nextDue.setDate(nextDue.getDate() + 1);
      else if (existing.recurrenceRule === 'WEEKLY') nextDue.setDate(nextDue.getDate() + 7);
      else if (existing.recurrenceRule === 'MONTHLY') nextDue.setMonth(nextDue.getMonth() + 1);

      await prisma.reminder.create({
        data: {
          tenantId,
          title: existing.title,
          description: existing.description,
          category: existing.category,
          priority: existing.priority,
          status: 'SCHEDULED',
          visibility: existing.visibility,
          createdByActorType: existing.createdByActorType,
          createdByActorId: existing.createdByActorId,
          recipientActorType: existing.recipientActorType,
          recipientActorId: existing.recipientActorId,
          recipientName: existing.recipientName,
          dueAt: nextDue,
          advanceMinutes: existing.advanceMinutes,
          recurrenceRule: existing.recurrenceRule,
          logs: {
            create: {
              tenantId,
              eventType: 'CREATED',
              channel: 'IN_APP',
              status: 'RECORDED',
              actorId: user.id,
              note: `Next ${existing.recurrenceRule.toLowerCase()} occurrence scheduled`,
            },
          },
        },
      });
    }

    return this.mapReminder(updated);
  }

  async remove(user: AuthenticatedUser, id: string): Promise<{ deleted: true }> {
    const tenantId = user.activeTenantId;
    if (!tenantId) throw new BadRequestException('Organization context required.');

    const existing = await prisma.reminder.findFirst({ where: { id, tenantId } });
    if (!existing) throw new NotFoundException('Reminder not found.');
    const canDelete =
      user.activeRole === 'OWNER' ||
      (existing.createdByActorType === 'STAFF' && existing.createdByActorId === user.id);
    if (!canDelete) throw new ForbiddenException('Only the creator or Owner can delete a reminder.');

    await prisma.reminder.delete({ where: { id: existing.id } });
    return { deleted: true };
  }

  async listTemplates(user: AuthenticatedUser): Promise<ReminderTemplateItem[]> {
    const tenantId = user.activeTenantId;
    if (!tenantId) return [];
    const rows = await prisma.reminderTemplate.findMany({
      where: { tenantId },
      orderBy: { name: 'asc' },
      take: 100,
    });
    return rows.map((t) => ({
      id: t.id,
      name: t.name,
      title: t.title,
      description: t.description,
      category: t.category as any,
      priority: t.priority as any,
      advanceMinutes: t.advanceMinutes,
      recurrenceRule: t.recurrenceRule,
    }));
  }

  async createTemplate(user: AuthenticatedUser, input: any): Promise<ReminderTemplateItem> {
    const tenantId = user.activeTenantId;
    if (!tenantId) throw new BadRequestException('Organization context required.');
    const t = await prisma.reminderTemplate.create({
      data: {
        tenantId,
        name: input.name.trim(),
        title: input.title.trim(),
        description: input.description?.trim() || null,
        category: input.category ?? 'GENERAL',
        priority: input.priority ?? 'MEDIUM',
        advanceMinutes: input.advanceMinutes ?? [15],
        recurrenceRule: input.recurrenceRule && input.recurrenceRule !== 'NONE' ? input.recurrenceRule : null,
        createdById: user.id,
      },
    });
    return {
      id: t.id,
      name: t.name,
      title: t.title,
      description: t.description,
      category: t.category as any,
      priority: t.priority as any,
      advanceMinutes: t.advanceMinutes,
      recurrenceRule: t.recurrenceRule,
    };
  }

  /**
   * Stage 2: Idempotently create in-app reminders from live studio records across:
   * - Classes (upcoming SCHEDULED sessions in next 24h)
   * - Leads / CRM (open leads with followUpDate overdue or in next 48h)
   * - Finance / Dues (ISSUED / PARTIALLY_PAID invoices with balanceDue > 0)
   * - Public Registrations (PENDING_APPROVAL awaiting Owner review)
   */
  async syncAutoReminders(user: AuthenticatedUser): Promise<{
    created: { classes: number; leads: number; finance: number; registrations: number; total: number };
    skippedExisting: number;
  }> {
    const tenantId = user.activeTenantId;
    if (!tenantId) throw new BadRequestException('Organization context required.');

    const org = await prisma.organization.findUnique({ where: { id: tenantId }, select: { timezone: true, currency: true } });
    const tz = org?.timezone || 'Asia/Kolkata';
    const money = (value: unknown, currency?: string | null) => Number(value).toLocaleString('en-IN', { style: 'currency', currency: currency || org?.currency || 'INR', maximumFractionDigits: Number.isInteger(Number(value)) ? 0 : 2 });
    const now = new Date();
    const next24h = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const next48h = new Date(now.getTime() + 48 * 60 * 60 * 1000);

    // Find Owner recipient for studio-level Finance / Leads / Registration alerts
    const ownerMember = await prisma.organizationMember.findFirst({
      where: { tenantId, role: 'OWNER', status: 'ACTIVE' },
      include: { user: { select: { id: true, fullName: true, email: true } } },
    });
    const defaultStaffId = ownerMember?.user.id ?? user.id;
    const defaultStaffName = ownerMember?.user.fullName || ownerMember?.user.email || user.fullName || null;

    // Fetch existing auto-reminder keys to guarantee idempotency
    const existing = await prisma.reminder.findMany({
      where: {
        tenantId,
        sourceModule: { in: ['CLASS_SESSION', 'LEAD', 'FINANCE', 'REGISTRATION'] },
        sourceEntityId: { not: null },
      },
      select: { sourceModule: true, sourceEntityId: true },
    });
    const existingKeys = new Set(existing.map((e) => `${e.sourceModule}:${e.sourceEntityId}`));

    let skippedExisting = 0;
    const created = { classes: 0, leads: 0, finance: 0, registrations: 0, total: 0 };

    const createOne = async (payload: {
      sourceModule: 'CLASS_SESSION' | 'LEAD' | 'FINANCE' | 'REGISTRATION';
      sourceEntityId: string;
      category: string;
      priority: string;
      visibility: 'PRIVATE' | 'TEAM';
      recipientActorId: string;
      recipientName: string | null;
      title: string;
      description: string | null;
      dueAt: Date;
    }) => {
      const key = `${payload.sourceModule}:${payload.sourceEntityId}`;
      if (existingKeys.has(key)) {
        skippedExisting += 1;
        return false;
      }
      await prisma.reminder.create({
        data: {
          tenantId,
          title: payload.title,
          description: payload.description,
          category: payload.category,
          priority: payload.priority,
          status: 'SCHEDULED',
          visibility: payload.visibility,
          createdByActorType: 'STAFF',
          createdByActorId: user.id,
          recipientActorType: 'STAFF',
          recipientActorId: payload.recipientActorId,
          recipientName: payload.recipientName,
          dueAt: payload.dueAt,
          advanceMinutes: [15],
          sourceModule: payload.sourceModule,
          sourceEntityId: payload.sourceEntityId,
          logs: {
            create: {
              tenantId,
              eventType: 'CREATED',
              channel: 'IN_APP',
              status: 'RECORDED',
              actorId: user.id,
              note: `Auto-synced from ${payload.sourceModule}`,
            },
          },
        },
      });
      existingKeys.add(key);
      return true;
    };

    // 1. Classes (upcoming SCHEDULED sessions in next 24h)
    const sessions = await prisma.classSessionInstance.findMany({
      where: {
        tenantId,
        status: 'SCHEDULED',
        startTimestamp: { gte: now, lte: next24h },
      },
      include: {
        batch: { select: { name: true } },
        instructor: { select: { id: true, fullName: true, email: true } },
      },
      take: 50,
    });
    for (const s of sessions) {
      const className = s.batch?.name || s.title || 'Yoga Class';
      const dueAt = new Date(Math.max(now.getTime(), s.startTimestamp.getTime() - 30 * 60 * 1000));
      const added = await createOne({
        sourceModule: 'CLASS_SESSION',
        sourceEntityId: s.id,
        category: 'CLASS',
        priority: 'HIGH',
        visibility: 'PRIVATE',
        recipientActorId: s.instructorId || defaultStaffId,
        recipientName: s.instructor?.fullName || s.instructor?.email || defaultStaffName,
        title: `Class: ${className}`,
        description: `Starts at ${new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(s.startTimestamp)}.`,
        dueAt,
      });
      if (added) created.classes += 1;
    }

    // 2. Leads / CRM (followUpDate overdue or next 48h)
    const leads = await prisma.lead.findMany({
      where: {
        tenantId,
        status: { notIn: ['CONVERTED', 'LOST'] },
        followUpDate: { not: null, lte: next48h },
      },
      take: 50,
    });
    for (const l of leads) {
      const dueAt = l.followUpDate!;
      const isOverdue = dueAt.getTime() < now.getTime();
      const added = await createOne({
        sourceModule: 'LEAD',
        sourceEntityId: l.id,
        category: 'LEAD',
        priority: isOverdue ? 'HIGH' : 'MEDIUM',
        visibility: 'TEAM',
        recipientActorId: defaultStaffId,
        recipientName: defaultStaffName,
        title: `Call ${l.fullName} about their enquiry`,
        description: `Phone: ${l.phone}${l.interestedProgram ? ` · Wants: ${l.interestedProgram}` : ''}`,
        dueAt,
      });
      if (added) created.leads += 1;
    }

    // 3. Finance / Dues (open invoices with balanceDue > 0)
    const invoices = await prisma.taxInvoice.findMany({
      where: {
        tenantId,
        status: { in: ['ISSUED', 'PARTIALLY_PAID'] },
        balanceDue: { gt: 0 },
      },
      select: { id: true, invoiceNumber: true, customerName: true, balanceDue: true, currency: true, dueDate: true },
      take: 50,
    });
    for (const inv of invoices) {
      const dueAt = inv.dueDate || now;
      const isOverdue = dueAt.getTime() < now.getTime();
      const added = await createOne({
        sourceModule: 'FINANCE',
        sourceEntityId: inv.id,
        category: 'FEE',
        priority: isOverdue ? 'HIGH' : 'MEDIUM',
        visibility: 'PRIVATE',
        recipientActorId: defaultStaffId,
        recipientName: defaultStaffName,
        title: `Fee due: ${inv.customerName} (${money(inv.balanceDue, inv.currency)})`,
        description: `Invoice ${inv.invoiceNumber} is not fully paid.`,
        dueAt,
      });
      if (added) created.finance += 1;
    }

    // 4. Public Registrations (PENDING_APPROVAL)
    const regs = await prisma.publicBatchRegistration.findMany({
      where: {
        tenantId,
        registrationStatus: 'PENDING_APPROVAL',
      },
      select: { id: true, registrationReference: true, expectedAmount: true, currency: true, createdAt: true },
      take: 50,
    });
    for (const reg of regs) {
      const added = await createOne({
        sourceModule: 'REGISTRATION',
        sourceEntityId: reg.id,
        category: 'REGISTRATION',
        priority: 'URGENT',
        visibility: 'PRIVATE',
        recipientActorId: defaultStaffId,
        recipientName: defaultStaffName,
        title: `Join request to check: ${reg.registrationReference}`,
        description: `Someone wants to join from the website (${money(reg.expectedAmount, reg.currency)}).`,
        dueAt: reg.createdAt,
      });
      if (added) created.registrations += 1;
    }

    // 5. Class fees (regular monthly / fixed batches): "paid until" ends within 3 days or has passed.
    const todayLocal = localDay(now, tz);
    const feeEnrollments = await prisma.batchEnrollment.findMany({
      where: {
        tenantId,
        status: 'ACTIVE',
        batch: { deletedAt: null, status: { not: 'ARCHIVED' } },
        payments: { some: { status: 'COMPLETED', periodEnd: { not: null } } },
      },
      select: {
        id: true,
        payments: { where: { status: 'COMPLETED' }, select: { periodEnd: true } },
        student: { select: { fullName: true, mobilePhone: true } },
        batch: { select: { name: true, endDate: true } },
        pricingPackage: { select: { name: true, effectivePrice: true, currency: true } },
      },
      take: 1000,
    });
    const remindBy = addDays(todayLocal, 3);
    for (const e of feeEnrollments) {
      const paidUntil = paidUntilFrom(e.payments);
      if (!paidUntil || paidUntil > remindBy) continue;
      const batchEnd = storedDay(e.batch.endDate);
      if (batchEnd && paidUntil >= batchEnd) continue; // fixed batch fully paid
      const overdue = paidUntil < todayLocal;
      const fee = e.pricingPackage ? ` (${money(e.pricingPackage.effectivePrice, e.pricingPackage.currency)})` : '';
      const added = await createOne({
        sourceModule: 'FINANCE',
        // One reminder per fee period: a renewal moves paidUntil and creates a fresh key.
        sourceEntityId: `fee:${e.id}:${paidUntil}`,
        category: 'FEE',
        priority: overdue ? 'HIGH' : 'MEDIUM',
        visibility: 'TEAM',
        recipientActorId: defaultStaffId,
        recipientName: defaultStaffName,
        title: `${overdue ? 'Fee overdue' : 'Fee due'}: ${e.student.fullName} · ${e.batch.name}${fee}`,
        description: `Paid until ${new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' }).format(new Date(`${paidUntil}T00:00:00Z`))}. Phone: ${e.student.mobilePhone}.`,
        dueAt: overdue ? now : new Date(`${addDays(paidUntil, 1)}T04:30:00Z`),
      });
      if (added) created.finance += 1;
    }

    created.total = created.classes + created.leads + created.finance + created.registrations;
    return { created, skippedExisting };
  }
}
