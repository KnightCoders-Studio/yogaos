'use client';

import React, { use, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { getApiClient } from '@yogaos/api-client';
import { Badge, Button, Card, CardContent } from '@yogaos/ui';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Loader2,
  Play,
  Video,
} from 'lucide-react';
import { useAuth } from '../../../../../context/auth-context';
import { SessionAttendancePanel } from '../../../../../components/session-attendance-panel';
import type { SessionDetails } from '@yogaos/contracts';
import {
  extractConductorSessionId,
  formatSessionDateLabel,
  formatSessionTimeRange,
  getStatusBadgeVariant,
  getTeacherSessionActionFlags,
} from '../../../../../lib/teacher-session-actions';

export default function SessionAttendancePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: sessionId } = use(params);
  const router = useRouter();
  const { activeTenantId, activeRole, token } = useAuth();
  const [session, setSession] = useState<SessionDetails | null>(null);
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [launchingSequence, setLaunchingSequence] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [rosterKey, setRosterKey] = useState(0);

  const client = getApiClient();
  if (token) client.setAuthToken(token);
  if (activeTenantId) client.setTenantId(activeTenantId);

  const canMark =
    activeRole === 'OWNER' ||
    activeRole === 'MANAGER' ||
    activeRole === 'INSTRUCTOR' ||
    activeRole === 'THERAPIST';

  const loadSession = useCallback(async () => {
    if (!activeTenantId || !sessionId) return;
    try {
      const [s, org] = await Promise.all([
        client.getSession(sessionId),
        client.getOrganizationSettings().catch(() => null),
      ]);
      setSession(s);
      if (org?.timezone) setTimezone(org.timezone);
    } catch {
      // Attendance panel surfaces fetch errors directly
    }
  }, [activeTenantId, sessionId]);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  const handleStatusChange = async (nextStatus: 'IN_PROGRESS' | 'COMPLETED') => {
    if (!session || updatingStatus) return;
    setUpdatingStatus(true);
    setError(null);
    setMessage(null);
    try {
      let markedAbsent = 0;
      if (nextStatus === 'COMPLETED' && canMark) {
        // Students see "Attended" or "Missed" on their calendar, so settle the roster before finishing.
        const roster = await client.getSessionAttendanceRoster(session.id);
        const unmarked = roster.eligibleStudents.filter((r) => !r.attendance);
        if (unmarked.length > 0) {
          const ok = window.confirm(
            `${unmarked.length} student${unmarked.length === 1 ? ' is' : 's are'} not marked yet:\n` +
              unmarked.slice(0, 8).map((r) => `• ${r.studentName}`).join('\n') +
              (unmarked.length > 8 ? `\n…and ${unmarked.length - 8} more` : '') +
              '\n\nOK = mark them Absent (they will see "Missed") and complete the class.\nCancel = go back and mark who attended first.'
          );
          if (!ok) {
            setMessage('Mark who attended below (Present / Absent), then click Complete Class.');
            document.getElementById('attendance-roster')?.scrollIntoView({ behavior: 'smooth' });
            return;
          }
          await client.bulkMarkSessionAttendance(session.id, {
            records: unmarked.map((r) => ({ studentId: r.studentId, status: 'ABSENT' as const, notes: 'Not marked when the class was completed' })),
          });
          markedAbsent = unmarked.length;
        }
      }
      const updated = await client.updateSession(session.id, { status: nextStatus });
      setSession(updated);
      setRosterKey((k) => k + 1);
      setMessage(
        nextStatus === 'IN_PROGRESS'
          ? 'Class started.'
          : `Class marked completed.${markedAbsent ? ` ${markedAbsent} unmarked student${markedAbsent === 1 ? '' : 's'} marked Absent.` : ''} Students now see Attended / Missed on their calendar.`
      );
    } catch (err: any) {
      setError(err?.message || 'Failed to update class status.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleLaunchSequence = async () => {
    if (!session || launchingSequence) return;
    if (!session.attachedSequenceVersionId) {
      setError('No published Studio V3 sequence is attached to this class.');
      return;
    }
    setLaunchingSequence(true);
    setError(null);
    try {
      const res = await client.launchConductorV2ForClassSession(session.id);
      const conductorId = extractConductorSessionId(res);
      if (!conductorId) throw new Error('Sequence player session could not be resolved.');
      router.push(`/conductor-v2/${conductorId}`);
    } catch (err: any) {
      setError(err?.message || 'Unable to launch sequence playback.');
      setLaunchingSequence(false);
    }
  };

  const flags = session ? getTeacherSessionActionFlags(session, canMark) : null;

  return (
    <div className="mx-auto max-w-5xl space-y-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <Link
            href={
              session?.batchId
                ? `/classes/batches/${session.batchId}?tab=calendar`
                : '/instructor'
            }
          >
            <Button size="sm" variant="outline">
              <ArrowLeft className="mr-1.5 h-4 w-4" />
              {session?.batchId ? 'Back to Calendar' : 'Back'}
            </Button>
          </Link>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold text-stone-900 dark:text-stone-100">
                {session ? session.title || session.classTypeName : 'Session Attendance & Roster'}
              </h1>
              {session && (
                <>
                  <Badge variant="outline">{session.deliveryMode || 'OFFLINE'}</Badge>
                  <Badge variant={getStatusBadgeVariant(session.status)}>
                    {session.status.replace('_', ' ')}
                  </Badge>
                </>
              )}
            </div>
            <p className="text-xs text-stone-500 dark:text-stone-400">
              {session
                ? `${session.batchName ? `${session.batchName} · ` : ''}${formatSessionDateLabel(
                    session.startTimestamp,
                    timezone
                  )} · ${formatSessionTimeRange(
                    session.startTimestamp,
                    session.endTimestamp,
                    timezone
                  )} (${timezone}) · ${session.instructorName}`
                : 'Batch-enrolled students eligible for this dated class session.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {flags?.canStart && (
            <Button
              size="sm"
              variant="primary"
              disabled={updatingStatus || launchingSequence}
              onClick={() => void handleStatusChange('IN_PROGRESS')}
            >
              {updatingStatus ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="mr-1.5 h-3.5 w-3.5" />
              )}
              Start Class
            </Button>
          )}
          {flags?.canComplete && (
            <Button
              size="sm"
              variant="outline"
              className="border-emerald-600 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-500 dark:text-emerald-300"
              disabled={updatingStatus || launchingSequence}
              onClick={() => void handleStatusChange('COMPLETED')}
            >
              {updatingStatus ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
              )}
              Complete Class
            </Button>
          )}
          {flags?.canLaunchSequence && (
            <Button
              size="sm"
              variant="outline"
              disabled={launchingSequence || updatingStatus}
              onClick={() => void handleLaunchSequence()}
            >
              {launchingSequence ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <BookOpen className="mr-1.5 h-3.5 w-3.5" />
              )}
              Launch / Resume Sequence
            </Button>
          )}
          {flags?.canJoinLive && session && (
            <Link href={`/live/${session.id}`}>
              <Button size="sm" variant="outline">
                <Video className="mr-1.5 h-3.5 w-3.5" />
                Open Live Classroom
              </Button>
            </Link>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {message && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
          {message}
        </div>
      )}

      <Card id="attendance-roster" className="scroll-mt-24">
        <CardContent className="p-5">
          <SessionAttendancePanel
            key={rosterKey}
            sessionId={sessionId}
            timezone={timezone}
            canMark={canMark}
          />
        </CardContent>
      </Card>
    </div>
  );
}
