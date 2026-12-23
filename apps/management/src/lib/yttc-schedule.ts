import type { SessionDetails } from '@yogaos/contracts';

export type YttcClass = {
  id: string; dayNumber: number; startTime: string | null; kind: 'THEORY' | 'PRACTICAL' | 'TEACHING'; title: string; minutes: number; sequenceTitle: string | null;
  /** NOT_HELD: the course moved on without this class. */
  state: 'HELD' | 'PLANNED' | 'NOT_HELD'; date: string | null; startsAt: string | null; endsAt: string | null;
};
export type YttcGroup = {
  courseId: string; courseName: string; batchId: string | null; batchName: string | null; branchId: string | null; branchName: string | null; deliveryMode: string;
  teacherId: string | null; teacherName: string | null; startDate: string | null; started: boolean; running: boolean; trainees: number; classes: YttcClass[];
};
export type YttcSchedule = { today: string; timezone: string; groups: YttcGroup[] };
export type YttcEntry = { group: YttcGroup; lesson: YttcClass };

const PREFIX = 'yttc:';
export const KIND_LABEL = { THEORY: 'Theory', PRACTICAL: 'Practical', TEACHING: 'Teaching practice' } as const;
export const isYttcEntry = (session: { id: string }) => session.id.startsWith(PREFIX);
export const formatDay = (key: string) => new Date(`${key}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** All dated classes with a time, in order. */
export function yttcEntries(groups: YttcGroup[]): (YttcEntry & { key: string })[] {
  return groups
    .flatMap((group) => group.classes.filter((l) => l.startsAt).map((lesson) => ({ key: `${PREFIX}${group.courseId}:${group.batchId ?? ''}:${lesson.id}`, group, lesson })))
    .sort((a, b) => a.lesson.startsAt!.localeCompare(b.lesson.startsAt!));
}

/** Syllabus classes in the shape the studio calendar draws. They are never saved as class sessions. */
export function yttcCalendarItems(groups: YttcGroup[], fromIso: string, toIso: string): SessionDetails[] {
  return yttcEntries(groups).filter(({ lesson: l }) => l.startsAt! >= fromIso && l.startsAt! < toIso).map(({ key, group: g, lesson: l }) => ({
    id: key, tenantId: '', batchId: g.batchId, batchName: `Day ${l.dayNumber} · ${g.batchName ?? g.courseName}`, classTypeId: null, classTypeName: 'YTTC',
    branchId: g.branchId ?? '', branchName: g.branchName ?? '', roomId: null, roomName: '', instructorId: g.teacherId ?? '', instructorName: g.teacherName ?? 'No teacher yet',
    title: l.title, sessionDate: l.date!, startTimestamp: l.startsAt!, endTimestamp: l.endsAt!, capacity: g.trainees,
    status: l.state === 'HELD' ? 'COMPLETED' : 'SCHEDULED', deliveryMode: g.deliveryMode as SessionDetails['deliveryMode'], cancellationReason: null, notes: null, createdAt: '', updatedAt: '',
  }));
}

/** The calendar filters of the studio schedule, applied to syllabus classes. */
export function filterYttcGroups(groups: YttcGroup[], f: { batchId?: string; branchId?: string; teacherId?: string }): YttcGroup[] {
  return groups.filter((g) => (!f.batchId || g.batchId === f.batchId) && (!f.branchId || g.branchId === f.branchId) && (!f.teacherId || g.teacherId === f.teacherId));
}
