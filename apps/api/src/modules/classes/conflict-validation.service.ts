import { Injectable, ConflictException } from '@nestjs/common';
import { prisma, type Prisma } from '@yogaos/database';
import { getUtcSessionDate, parseLocalTimeToUtc, studioCalendarDate } from './timezone.util.js';

type RecurringTeacherSlot = {
  id?: string;
  instructorId: string;
  name: string;
  daysOfWeek: number[];
  startTime: string;
  endTime: string;
  startDate: Date;
  endDate: Date | null;
  timezone: string;
};

export type WeeklySlotConflictInput = {
  slotId?: string;
  batchId: string;
  instructorId: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  startDate: Date;
  endDate: Date | null;
  timezone: string;
};

function daySession(day: Date, slot: RecurringTeacherSlot) {
  const weekday = day.getUTCDay();
  if (
    day < getUtcSessionDate(slot.startDate.toISOString()) ||
    (slot.endDate && day > getUtcSessionDate(slot.endDate.toISOString())) ||
    !slot.daysOfWeek.includes(weekday)
  ) {
    return null;
  }
  return {
    start: parseLocalTimeToUtc(
      day.getUTCFullYear(),
      day.getUTCMonth() + 1,
      day.getUTCDate(),
      slot.startTime,
      slot.timezone
    ),
    end: parseLocalTimeToUtc(
      day.getUTCFullYear(),
      day.getUTCMonth() + 1,
      day.getUTCDate(),
      slot.endTime,
      slot.timezone
    ),
  };
}

@Injectable()
export class ConflictValidationService {
  async validateRecurringTeacherSlot(
    slot: RecurringTeacherSlot,
    now = new Date(),
    db: Prisma.TransactionClient = prisma
  ): Promise<void> {
    const otherBatches = await db.classBatch.findMany({
      where: {
        instructorId: slot.instructorId,
        status: { in: ['ACTIVE', 'PUBLISHED'] },
        deletedAt: null,
        ...(slot.id ? { id: { not: slot.id } } : {}),
        organization: { deletedAt: null },
        branch: { isActive: true, deletedAt: null },
        ...(slot.endDate ? { startDate: { lte: slot.endDate } } : {}),
      },
      include: { organization: { select: { timezone: true } } },
    });
    for (const other of otherBatches) {
      if (!other.startTime || !other.endTime || other.daysOfWeek.length === 0) continue;
      const otherSlot: RecurringTeacherSlot = {
        id: other.id,
        instructorId: other.instructorId!,
        name: other.name,
        daysOfWeek: other.daysOfWeek,
        startTime: other.startTime,
        endTime: other.endTime,
        startDate: other.startDate,
        endDate: other.endDate,
        timezone: other.organization.timezone,
      };
      const firstDay = new Date(
        Math.max(
          studioCalendarDate(now, slot.timezone).getTime(),
          getUtcSessionDate(slot.startDate.toISOString()).getTime(),
          getUtcSessionDate(other.startDate.toISOString()).getTime() - 86400000
        )
      );
      for (let offset = 0; offset < 10; offset++) {
        const day = new Date(firstDay.getTime() + offset * 86400000);
        const proposed = daySession(day, slot);
        if (!proposed || proposed.end <= now) continue;
        for (const delta of [-1, 0, 1]) {
          const otherLocalDay = studioCalendarDate(
            new Date(proposed.start.getTime() + delta * 86400000),
            otherSlot.timezone
          );
          const existing = daySession(otherLocalDay, otherSlot);
          if (existing && proposed.start < existing.end && proposed.end > existing.start) {
            throw new ConflictException(
              'Teacher is already assigned to another batch at the same time. Choose another teacher or time.'
            );
          }
        }
      }
    }

    // One-off / V2 sessions can also occupy this teacher
    const firstDay = new Date(
      Math.max(
        studioCalendarDate(now, slot.timezone).getTime(),
        getUtcSessionDate(slot.startDate.toISOString()).getTime()
      )
    );
    const proposedSessions: Array<{ start: Date; end: Date }> = [];
    for (let offset = 0; offset < 90; offset++) {
      const day = new Date(firstDay.getTime() + offset * 86400000);
      const session = daySession(day, slot);
      if (session && session.end > now) proposedSessions.push(session);
    }
    if (proposedSessions.length === 0) return;
    const existingSessions = await db.classSessionInstance.findMany({
      where: {
        instructorId: slot.instructorId,
        status: { in: ['SCHEDULED', 'IN_PROGRESS'] },
        startTimestamp: { lt: proposedSessions[proposedSessions.length - 1].end },
        endTimestamp: { gt: proposedSessions[0].start },
        ...(slot.id ? { OR: [{ batchId: null }, { batchId: { not: slot.id } }] } : {}),
      },
      select: { startTimestamp: true, endTimestamp: true },
    });
    for (const proposed of proposedSessions) {
      if (
        existingSessions.some(
          (existing) => proposed.start < existing.endTimestamp && proposed.end > existing.startTimestamp
        )
      ) {
        throw new ConflictException(
          'Teacher already has a scheduled class at the same time. Choose another teacher or time.'
        );
      }
    }
  }

  /**
   * Validates V2 weekly slots against:
   * 1) each other within the same save/publish set,
   * 2) active weekly slots on other PUBLISHED batches (across studios/branches),
   * 3) existing SCHEDULED/IN_PROGRESS sessions (excluding untouched sessions of the edited slots that will be re-synced).
   */
  async validateV2WeeklySlots(
    slots: WeeklySlotConflictInput[],
    options: {
      now?: Date;
      db?: Prisma.TransactionClient;
      excludeSlotIdsFromSessionCheck?: string[];
    } = {}
  ): Promise<void> {
    if (slots.length === 0) return;
    const now = options.now ?? new Date();
    const db = options.db ?? prisma;
    const excludeSlotIds = new Set(options.excludeSlotIdsFromSessionCheck ?? []);

    // 1. Check intra-payload overlaps for same teacher
    for (let i = 0; i < slots.length; i++) {
      for (let j = i + 1; j < slots.length; j++) {
        const a = slots[i];
        const b = slots[j];
        if (a.instructorId !== b.instructorId || a.dayOfWeek !== b.dayOfWeek) continue;
        if (a.startTime < b.endTime && a.endTime > b.startTime) {
          throw new ConflictException(
            'Teacher has overlapping weekly slots on the same day. Choose another time or teacher.'
          );
        }
      }
    }

    // 2. Check against active slots of other PUBLISHED/ACTIVE batches
    const instructorIds = Array.from(new Set(slots.map((s) => s.instructorId)));
    const batchIds = Array.from(new Set(slots.map((s) => s.batchId)));
    const otherActiveSlots = await db.batchWeeklySlot.findMany({
      where: {
        isActive: true,
        batchId: { notIn: batchIds },
        batch: {
          status: { in: ['PUBLISHED', 'ACTIVE'] },
          deletedAt: null,
          organization: { deletedAt: null },
          branch: { isActive: true, deletedAt: null },
        },
        OR: [
          { instructorId: { in: instructorIds } },
          { instructorId: null, batch: { instructorId: { in: instructorIds } } },
        ],
      },
      include: {
        batch: {
          select: {
            id: true,
            instructorId: true,
            startDate: true,
            endDate: true,
            organization: { select: { timezone: true } },
          },
        },
      },
    });

    for (const slot of slots) {
      const asRecurring: RecurringTeacherSlot = {
        id: slot.batchId,
        instructorId: slot.instructorId,
        name: 'Slot',
        daysOfWeek: [slot.dayOfWeek],
        startTime: slot.startTime,
        endTime: slot.endTime,
        startDate: slot.startDate,
        endDate: slot.endDate,
        timezone: slot.timezone,
      };

      for (const other of otherActiveSlots) {
        const otherInstructor = other.instructorId ?? other.batch.instructorId;
        if (!otherInstructor || otherInstructor !== slot.instructorId) continue;

        const otherRecurring: RecurringTeacherSlot = {
          id: other.batch.id,
          instructorId: otherInstructor,
          name: 'Existing Slot',
          daysOfWeek: [other.dayOfWeek],
          startTime: other.startTime,
          endTime: other.endTime,
          startDate: other.batch.startDate,
          endDate: other.batch.endDate,
          timezone: other.batch.organization.timezone,
        };

        const firstDay = new Date(
          Math.max(
            studioCalendarDate(now, slot.timezone).getTime(),
            getUtcSessionDate(slot.startDate.toISOString()).getTime(),
            getUtcSessionDate(other.batch.startDate.toISOString()).getTime() - 86400000
          )
        );
        for (let offset = 0; offset < 14; offset++) {
          const day = new Date(firstDay.getTime() + offset * 86400000);
          const proposed = daySession(day, asRecurring);
          if (!proposed || proposed.end <= now) continue;
          for (const delta of [-1, 0, 1]) {
            const otherLocalDay = studioCalendarDate(
              new Date(proposed.start.getTime() + delta * 86400000),
              otherRecurring.timezone
            );
            const existing = daySession(otherLocalDay, otherRecurring);
            if (existing && proposed.start < existing.end && proposed.end > existing.start) {
              throw new ConflictException(
                'Teacher is already assigned to another published batch at the same time. Choose another teacher or time.'
              );
            }
          }
        }
      }

      // 3. Check 30-day rolling occurrences against existing scheduled/in-progress sessions
      const firstDay = new Date(
        Math.max(
          studioCalendarDate(now, slot.timezone).getTime(),
          getUtcSessionDate(slot.startDate.toISOString()).getTime()
        )
      );
      const proposedOccurrences: Array<{ start: Date; end: Date }> = [];
      for (let offset = 0; offset <= 30; offset++) {
        const day = new Date(firstDay.getTime() + offset * 86400000);
        const occ = daySession(day, asRecurring);
        if (occ && occ.start >= now && occ.end > occ.start) {
          proposedOccurrences.push(occ);
        }
      }
      if (proposedOccurrences.length === 0) continue;

      const existingSessions = await db.classSessionInstance.findMany({
        where: {
          instructorId: slot.instructorId,
          status: { in: ['SCHEDULED', 'IN_PROGRESS'] },
          startTimestamp: { lt: proposedOccurrences[proposedOccurrences.length - 1].end },
          endTimestamp: { gt: proposedOccurrences[0].start },
        },
        select: {
          id: true,
          sourceWeeklySlotId: true,
          isManualOverride: true,
          startTimestamp: true,
          endTimestamp: true,
        },
      });

      const blockingSessions = existingSessions.filter((s) => {
        // Untouched future sessions owned by the slot being edited will be synced in place
        if (
          s.sourceWeeklySlotId &&
          !s.isManualOverride &&
          excludeSlotIds.has(s.sourceWeeklySlotId)
        ) {
          return false;
        }
        // Same unchanged slot occurrence on exact timestamp won't conflict with itself on re-publish
        if (slot.slotId && s.sourceWeeklySlotId === slot.slotId && !s.isManualOverride) {
          return false;
        }
        return true;
      });

      for (const occ of proposedOccurrences) {
        if (
          blockingSessions.some(
            (existing) => occ.start < existing.endTimestamp && occ.end > existing.startTimestamp
          )
        ) {
          throw new ConflictException(
            'Teacher already has a scheduled class overlapping this time slot. Choose another teacher or time.'
          );
        }
      }
    }
  }

  /**
   * Validates that an instructor does NOT have an overlapping session across ANY studio organization.
   * Privacy-safe: Returns clear conflict error without exposing external studio details.
   */
  async validateInstructorAvailability(
    instructorUserId: string,
    startTimestamp: Date,
    endTimestamp: Date,
    excludeSessionId?: string,
    db: Prisma.TransactionClient = prisma
  ): Promise<void> {
    const overlapping = await db.classSessionInstance.findFirst({
      where: {
        instructorId: instructorUserId,
        status: { in: ['SCHEDULED', 'IN_PROGRESS'] },
        id: excludeSessionId ? { not: excludeSessionId } : undefined,
        startTimestamp: { lt: endTimestamp },
        endTimestamp: { gt: startTimestamp },
      },
    });

    if (overlapping) {
      throw new ConflictException(
        'Selected instructor has an overlapping class session at this time across scheduled sessions.'
      );
    }
  }
}
