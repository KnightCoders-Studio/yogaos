import type {
  DeliveryModeType,
  InstructorHubSession,
  SessionDetails,
  SessionStatusType,
} from '@yogaos/contracts';

export interface TeacherSessionActionFlags {
  canStart: boolean;
  canComplete: boolean;
  canLaunchSequence: boolean;
  canJoinLive: boolean;
  canTakeAttendance: boolean;
}

type SessionLike = {
  status: SessionStatusType;
  deliveryMode?: DeliveryModeType | null;
  attachedSequenceVersionId?: string | null;
  actions?: InstructorHubSession['actions'];
};

/**
 * Resolves permission- and status-aware action flags for a class session.
 * Respects backend `actions` metadata when present and strictly prevents
 * Live Classroom actions on OFFLINE or CANCELLED sessions.
 */
export function getTeacherSessionActionFlags(
  session: SessionLike,
  canManage = true
): TeacherSessionActionFlags {
  const isOnlineOrHybrid =
    session.deliveryMode === 'ONLINE' || session.deliveryMode === 'HYBRID';
  const isCancelled = session.status === 'CANCELLED';

  if (session.actions) {
    return {
      canStart: canManage && Boolean(session.actions.canStart) && session.status === 'SCHEDULED',
      canComplete:
        canManage &&
        Boolean(session.actions.canComplete) &&
        (session.status === 'IN_PROGRESS' || session.status === 'SCHEDULED'),
      canLaunchSequence:
        canManage &&
        Boolean(session.actions.canLaunchSequence) &&
        !isCancelled &&
        Boolean(session.attachedSequenceVersionId),
      canJoinLive:
        Boolean(session.actions.canJoinLive) && !isCancelled && isOnlineOrHybrid,
      canTakeAttendance: Boolean(session.actions.canTakeAttendance) && !isCancelled,
    };
  }

  return {
    canStart: canManage && session.status === 'SCHEDULED',
    canComplete: canManage && session.status === 'IN_PROGRESS',
    canLaunchSequence:
      canManage && !isCancelled && Boolean(session.attachedSequenceVersionId),
    canJoinLive: !isCancelled && isOnlineOrHybrid,
    canTakeAttendance: !isCancelled,
  };
}

/**
 * Picks the teacher's next actionable class from today's and upcoming sessions.
 */
export function getNextTeacherClass<T extends SessionDetails>(
  todaySessions: T[] | undefined,
  upcomingSessions: T[] | undefined
): T | null {
  const combined = [...(todaySessions ?? []), ...(upcomingSessions ?? [])];
  const seen = new Set<string>();
  const active = combined
    .filter((s) => {
      if (seen.has(s.id)) return false;
      seen.add(s.id);
      return s.status === 'IN_PROGRESS' || s.status === 'SCHEDULED';
    })
    .sort((a, b) => {
      // Prioritize an IN_PROGRESS class immediately
      if (a.status === 'IN_PROGRESS' && b.status !== 'IN_PROGRESS') return -1;
      if (b.status === 'IN_PROGRESS' && a.status !== 'IN_PROGRESS') return 1;
      return Date.parse(a.startTimestamp) - Date.parse(b.startTimestamp);
    });
  return active[0] ?? null;
}

/**
 * Safely extracts the Conductor V2 session ID from launch API response.
 */
export function extractConductorSessionId(response: unknown): string | null {
  if (!response || typeof response !== 'object') return null;
  const r = response as { session?: { id?: unknown }; id?: unknown };
  if (typeof r.session?.id === 'string' && r.session.id.length > 0) {
    return r.session.id;
  }
  if (typeof r.id === 'string' && r.id.length > 0) {
    return r.id;
  }
  return null;
}

export function formatSessionDateLabel(isoTimestamp: string, timezone = 'Asia/Kolkata'): string {
  try {
    return new Date(isoTimestamp).toLocaleDateString('en-IN', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      timeZone: timezone,
    });
  } catch {
    return new Date(isoTimestamp).toLocaleDateString('en-IN');
  }
}

export function formatSessionTimeRange(
  startIso: string,
  endIso: string,
  timezone = 'Asia/Kolkata'
): string {
  try {
    const start = new Date(startIso).toLocaleTimeString('en-IN', {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: timezone,
    });
    const end = new Date(endIso).toLocaleTimeString('en-IN', {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: timezone,
    });
    return `${start} – ${end}`;
  } catch {
    return `${new Date(startIso).toLocaleTimeString('en-IN')} – ${new Date(endIso).toLocaleTimeString('en-IN')}`;
  }
}

export function getStatusBadgeVariant(
  status: SessionStatusType
): 'success' | 'default' | 'outline' | 'destructive' {
  if (status === 'IN_PROGRESS') return 'success';
  if (status === 'COMPLETED') return 'default';
  if (status === 'CANCELLED') return 'destructive';
  return 'outline';
}
