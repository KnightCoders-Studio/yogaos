import { Injectable, ConflictException, BadRequestException } from '@nestjs/common';
import { prisma, type Prisma } from '@yogaos/database';
import { getUtcSessionDate, parseLocalTimeToUtc, studioCalendarDate } from './timezone.util.js';

type RecurringTeacherSlot = {
  id?: string; instructorId: string; name: string; daysOfWeek: number[];
  startTime: string; endTime: string; startDate: Date; endDate: Date | null;
  timezone: string;
};

function daySession(day: Date, slot: RecurringTeacherSlot) {
  const date = day.toISOString().slice(0, 10);
  const weekday = day.getUTCDay();
  if (day < getUtcSessionDate(slot.startDate.toISOString()) ||
      (slot.endDate && day > getUtcSessionDate(slot.endDate.toISOString())) ||
      !slot.daysOfWeek.includes(weekday)) return null;
  return {
    start: parseLocalTimeToUtc(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), slot.startTime, slot.timezone),
    end: parseLocalTimeToUtc(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), slot.endTime, slot.timezone),
  };
}

@Injectable()
export class ConflictValidationService {
  async validateRecurringTeacherSlot(
    slot: RecurringTeacherSlot,
    now = new Date(),
    db: Prisma.TransactionClient = prisma,
  ): Promise<void> {
    const otherBatches = await db.classBatch.findMany({
      where: { instructorId: slot.instructorId, status: 'ACTIVE', deletedAt: null,
        ...(slot.id ? { id: { not: slot.id } } : {}),
        organization: { deletedAt: null }, branch: { isActive: true, deletedAt: null },
        ...(slot.endDate ? { startDate: { lte: slot.endDate } } : {}),
      },
      include: { organization: { select: { timezone: true } } },
    });
    for (const other of otherBatches) {
      const otherSlot: RecurringTeacherSlot = { ...other, timezone: other.organization.timezone };
      const firstDay = new Date(Math.max(
        studioCalendarDate(now, slot.timezone).getTime(),
        getUtcSessionDate(slot.startDate.toISOString()).getTime(),
        getUtcSessionDate(other.startDate.toISOString()).getTime() - 86400000,
      ));
      for (let offset = 0; offset < 10; offset++) {
        const day = new Date(firstDay.getTime() + offset * 86400000);
        const proposed = daySession(day, slot);
        if (!proposed || proposed.end <= now) continue;
        for (const delta of [-1, 0, 1]) {
          const otherLocalDay = studioCalendarDate(new Date(proposed.start.getTime() + delta * 86400000), otherSlot.timezone);
          const existing = daySession(otherLocalDay, otherSlot);
          if (existing && proposed.start < existing.end && proposed.end > existing.start) {
            throw new ConflictException('Teacher is already assigned to another batch at the same time. Choose another teacher or time.');
          }
        }
      }
    }

    // One-off sessions can also occupy this teacher even when no other recurring batch does.
    const firstDay = new Date(Math.max(
      studioCalendarDate(now, slot.timezone).getTime(),
      getUtcSessionDate(slot.startDate.toISOString()).getTime(),
    ));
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
      if (existingSessions.some((existing) => proposed.start < existing.endTimestamp && proposed.end > existing.startTimestamp)) {
        throw new ConflictException('Teacher already has a scheduled class at the same time. Choose another teacher or time.');
      }
    }
  }
  /**
   * Validates that the specified room is not already booked for an overlapping session.
   */
  async validateRoomAvailability(
    roomId: string,
    startTimestamp: Date,
    endTimestamp: Date,
    excludeSessionId?: string,
    db: Prisma.TransactionClient = prisma
  ): Promise<void> {
    const overlapping = await db.classSessionInstance.findFirst({
      where: {
        roomId,
        status: { in: ['SCHEDULED', 'IN_PROGRESS'] },
        id: excludeSessionId ? { not: excludeSessionId } : undefined,
        // Overlap condition: start < otherEnd AND end > otherStart
        startTimestamp: { lt: endTimestamp },
        endTimestamp: { gt: startTimestamp },
      },
      include: {
        classType: { select: { name: true } },
      },
    });

    if (overlapping) {
      throw new ConflictException(
        `Room conflict: This room is already booked for "${overlapping.classType.name}" during the requested time slot.`
      );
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
        `Instructor conflict: The assigned instructor already has an active class session scheduled during this time slot.`
      );
    }
  }

  /**
   * Validates that batch or session capacity does not exceed the room's maximum mat capacity.
   */
  async validateRoomCapacity(capacity: number, roomId: string): Promise<void> {
    const room = await prisma.room.findUnique({
      where: { id: roomId },
    });

    if (!room) {
      throw new BadRequestException('Selected room was not found.');
    }

    if (capacity > room.maxMatCapacity) {
      throw new BadRequestException(
        `Capacity validation failed: Requested capacity (${capacity}) exceeds maximum room capacity (${room.maxMatCapacity} mats) for "${room.name}".`
      );
    }
  }
}
