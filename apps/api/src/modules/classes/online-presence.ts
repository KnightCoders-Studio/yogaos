import { prisma } from '@yogaos/database';
import { ONLINE_LATE_AFTER_MS } from '../../common/security/class-pass-policy.js';

/** Identities in the video room. */
export const studentIdentity = (studentId: string) => `enrolled-student-${studentId}`;
export const STAFF_PREFIX = 'staff-';
export const staffIdentity = (userId: string) => STAFF_PREFIX + userId;

export type Presence = { identity: string; joinedAt: Date; lastSeenAt: Date; activeMs: number; joins: number };
type ClassTimes = { status: string; startTimestamp: Date; endTimestamp: Date };

/**
 * Adds the time since the last look for everyone connected right now. Leaving and coming back only stops and
 * restarts the count. `connected` comes from the video server, so a closed or refreshed page cannot change it.
 */
export async function recordPresence(session: { id: string; tenantId: string; endTimestamp: Date }, connected: { identity: string; joinedAt: Date }[], now: Date) {
  if (!connected.length) return;
  const known = new Map((await prisma.onlinePresence.findMany({ where: { sessionInstanceId: session.id } })).map((row) => [row.identity, row]));
  const until = Math.min(now.getTime(), session.endTimestamp.getTime());
  await Promise.all(connected.map(async ({ identity, joinedAt }) => {
    const joined = Math.min(joinedAt.getTime(), until), row = known.get(identity);
    if (!row) {
      return prisma.onlinePresence.createMany({
        data: [{ tenantId: session.tenantId, sessionInstanceId: session.id, identity, joinedAt: new Date(joined), lastSeenAt: new Date(until), activeMs: until - joined }],
        skipDuplicates: true,
      });
    }
    const seen = row.lastSeenAt.getTime(), again = joined > seen;
    return prisma.onlinePresence.updateMany({
      where: { id: row.id, lastSeenAt: row.lastSeenAt },
      data: { lastSeenAt: new Date(Math.max(seen, until)), activeMs: { increment: Math.max(0, until - Math.max(seen, joined)) }, ...(again ? { joins: { increment: 1 } } : {}) },
    });
  }));
}

const staffOf = (rows: Presence[]) => rows.filter((row) => row.identity.startsWith(STAFF_PREFIX));
export const plannedMs = (session: ClassTimes) => Math.max(0, session.endTimestamp.getTime() - session.startTimestamp.getTime());

/** How long the class really ran: its planned length, or less when the teacher came later or finished early. */
export function classLengthMs(session: ClassTimes, rows: Presence[]) {
  const staff = staffOf(rows), planned = plannedMs(session);
  if (!staff.length) return planned;
  const from = Math.min(...staff.map((row) => row.joinedAt.getTime()));
  const to = session.status === 'COMPLETED' ? Math.max(...staff.map((row) => row.lastSeenAt.getTime())) : session.endTimestamp.getTime();
  return Math.min(planned, Math.max(0, to - from));
}

/** Late is counted from the start, or from when the teacher came if that was later. */
export function joinStatus(session: ClassTimes, rows: Presence[], joinedAt: Date): 'PRESENT' | 'LATE' {
  const staff = staffOf(rows);
  const teacherAt = staff.length ? Math.min(...staff.map((row) => row.joinedAt.getTime())) : session.startTimestamp.getTime();
  return joinedAt.getTime() - Math.max(teacherAt, session.startTimestamp.getTime()) > ONLINE_LATE_AFTER_MS ? 'LATE' : 'PRESENT';
}

/** Less than a quarter of the class is an absence. */
export const tooShort = (row: Presence, classMs: number) => row.activeMs < classMs / 4;

/** What a person sees about their own time in the class. */
export const presenceView = (row: Presence | undefined, classMs: number) => row ? {
  joinedAt: row.joinedAt.toISOString(), lastSeenAt: row.lastSeenAt.toISOString(), seconds: Math.round(row.activeMs / 1000), joins: row.joins, classSeconds: Math.round(classMs / 1000),
} : null;
