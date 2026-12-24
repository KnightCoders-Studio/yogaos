'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useAuth } from '../../../context/auth-context';
import { getApiClient } from '@yogaos/api-client';
import type { OnlineClassAccess, SessionDetails } from '@yogaos/contracts';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  LiveClassroom,
} from '@yogaos/ui';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  Play,
  Video,
} from 'lucide-react';
import { ConductorV2Display } from '../../../components/conductor-v2-display';
import { SessionAttendancePanel } from '../../../components/session-attendance-panel';
import {
  extractConductorSessionId,
  formatSessionDateLabel,
  formatSessionTimeRange,
  getStatusBadgeVariant,
  getTeacherSessionActionFlags,
} from '../../../lib/teacher-session-actions';

export default function TeacherLiveClassroomPage() {
  const params = useParams();
  const router = useRouter();
  const sessionId = String(params?.sessionId || '');
  const { user, activeTenantId, activeRole, token } = useAuth();

  const [session, setSession] = useState<SessionDetails | null>(null);
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [access, setAccess] = useState<OnlineClassAccess | null>(null);
  const [opening, setOpening] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [launchingSequence, setLaunchingSequence] = useState(false);
  /** The sequence player inside the video class: its id while it is open. */
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const canManage =
    activeRole === 'OWNER' ||
    activeRole === 'MANAGER' ||
    activeRole === 'INSTRUCTOR' ||
    activeRole === 'THERAPIST';

  const loadSession = useCallback(async () => {
    if (!activeTenantId || !token || !sessionId) return;
    try {
      setLoading(true);
      setError(null);
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      const [data, org] = await Promise.all([
        client.getSession(sessionId),
        client.getOrganizationSettings().catch(() => null),
      ]);
      setSession(data);
      if (org?.timezone) setTimezone(org.timezone);
    } catch (err: any) {
      setError(err?.message || 'Failed to load class session.');
    } finally {
      setLoading(false);
    }
  }, [activeTenantId, token, sessionId]);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  const handleStatusChange = async (nextStatus: 'IN_PROGRESS' | 'COMPLETED') => {
    if (!activeTenantId || !token || !session || updatingStatus) return;
    setUpdatingStatus(true);
    setError(null);
    setMessage(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      const updated = await client.updateSession(session.id, { status: nextStatus });
      setSession(updated);
      setMessage(
        nextStatus === 'IN_PROGRESS'
          ? session.deliveryMode === 'OFFLINE'
            ? 'Class started and marked In Progress.'
            : 'Class started. Press Enter Classroom; your students now see Join Class on their dashboard.'
          : 'Class marked Completed.'
      );
    } catch (err: any) {
      setError(err?.message || 'Failed to update class status.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleLaunchSequence = async () => {
    if (!activeTenantId || !token || !session || launchingSequence) return;
    if (!session.attachedSequenceVersionId) {
      setError(
        'No published Studio V3 sequence is attached to this class.'
      );
      return;
    }
    setLaunchingSequence(true);
    setError(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      const res = await client.launchConductorV2ForClassSession(session.id);
      const conductorId = extractConductorSessionId(res);
      if (!conductorId) {
        throw new Error('Sequence player session could not be resolved.');
      }
      if (access) {
        // In the video class it plays right there, for the teacher and every student at the same moment.
        if (res?.session?.status !== 'RUNNING') await client.actConductorV2Session(conductorId, 'START');
        setPlayerId(conductorId);
        setLaunchingSequence(false);
      } else router.push(`/conductor-v2/${conductorId}`);
    } catch (err: any) {
      setError(err?.message || 'Unable to launch sequence playback.');
      setLaunchingSequence(false);
    }
  };

  /** Closes the player for everyone in the class. */
  async function closePlayer() {
    if (!activeTenantId || !token || !playerId) return;
    setLaunchingSequence(true);
    setError(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      await client.actConductorV2Session(playerId, 'COMPLETE');
      setPlayerId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The player could not be closed. Try again.');
    } finally {
      setLaunchingSequence(false);
    }
  }

  async function joinRoom() {
    if (!activeTenantId || !token || opening) return;
    setOpening(true);
    setError(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      setAccess(await client.getStaffVideoAccess(sessionId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open the room.');
    } finally {
      setOpening(false);
    }
  }

  if (!user || !activeTenantId) {
    return (
      <div className="py-16 text-center text-sm text-stone-500 dark:text-stone-400">
        Sign in with your Teacher / Studio account to launch the Live Classroom.
      </div>
    );
  }

  if (loading) {
    return (
      <div className="py-16 text-center text-sm text-stone-500 dark:text-stone-400">
        Opening class delivery workspace...
      </div>
    );
  }

  if (!session) {
    return (
      <div className="py-16 text-center space-y-3">
        <p className="text-sm text-stone-500 dark:text-stone-400">
          {error || 'Class session not found.'}
        </p>
        <Link href="/instructor">
          <Button variant="outline" size="sm">
            Back to Teacher Dashboard
          </Button>
        </Link>
      </div>
    );
  }

  const start = Date.parse(session.startTimestamp);
  const end = Date.parse(session.endTimestamp);
  const isOnlineOrHybrid = session.deliveryMode === 'ONLINE' || session.deliveryMode === 'HYBRID';
  const scheduled = ['SCHEDULED', 'IN_PROGRESS'].includes(session.status);
  const videoOpen = scheduled && isOnlineOrHybrid && now < end && (session.status === 'IN_PROGRESS' || now >= start);
  const flags = getTeacherSessionActionFlags(session, canManage);
  const effectiveTitle = session.title || session.classTypeName;

  return (
    <div className="space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3 border-b border-stone-200 pb-4 dark:border-stone-800">
        <div className="space-y-1">
          <Link
            href="/instructor"
            className="text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
          >
            ← Back to Teacher Dashboard
          </Link>
          <div className="flex flex-wrap items-center gap-2 mt-1">
            <h1 className="text-2xl font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
              {isOnlineOrHybrid ? (
                <Video className="h-6 w-6 text-emerald-600" />
              ) : (
                <ClipboardCheck className="h-6 w-6 text-emerald-600" />
              )}
              {effectiveTitle}
            </h1>
            {session.batchName && <Badge variant="outline">{session.batchName}</Badge>}
            <Badge variant={isOnlineOrHybrid ? 'success' : 'outline'}>
              {session.deliveryMode || 'OFFLINE'}
            </Badge>
            <Badge variant={getStatusBadgeVariant(session.status)}>
              {session.status.replace('_', ' ')}
            </Badge>
          </div>
          <p className="text-xs text-stone-500 dark:text-stone-400">
            {formatSessionDateLabel(session.startTimestamp, timezone)} ·{' '}
            {formatSessionTimeRange(session.startTimestamp, session.endTimestamp, timezone)} (
            {timezone}) · {session.branchName} · Instructor: {session.instructorName}
          </p>
          {session.description && (
            <p className="text-xs text-stone-600 dark:text-stone-300">{session.description}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {flags.canStart && (
            <Button
              size="sm"
              variant="primary"
              disabled={updatingStatus || launchingSequence}
              onClick={() => void handleStatusChange('IN_PROGRESS')}
            >
              {updatingStatus ? (
                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5 mr-1.5" />
              )}
              Start Class
            </Button>
          )}
          {flags.canComplete && (
            <Button
              size="sm"
              variant="outline"
              className="border-emerald-600 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-500 dark:text-emerald-300"
              disabled={updatingStatus || launchingSequence}
              onClick={() => void handleStatusChange('COMPLETED')}
            >
              {updatingStatus ? (
                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />
              )}
              Complete Class
            </Button>
          )}
          {flags.canLaunchSequence && (
            <Button
              size="sm"
              variant="outline"
              disabled={launchingSequence || updatingStatus}
              onClick={() => void handleLaunchSequence()}
            >
              {launchingSequence ? (
                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
              ) : (
                <BookOpen className="h-3.5 w-3.5 mr-1.5" />
              )}
              Launch / Resume Sequence
            </Button>
          )}
          <Link href={`/classes/sessions/${session.id}/attendance`}>
            <Button size="sm" variant="outline">
              Full Roster
            </Button>
          </Link>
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

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Video / Class Delivery Area */}
        <div className="lg:col-span-2 space-y-4">
          {access && videoOpen ? (
            <LiveClassroom
              access={access}
              title={session.batchName || effectiveTitle}
              host
              alert={error}
              player={playerId ? <ConductorV2Display sessionId={playerId} embedded /> : null}
              playerControl={flags.canLaunchSequence ? { on: !!playerId, busy: launchingSequence, toggle: () => void (playerId ? closePlayer() : handleLaunchSequence()) } : undefined}
              onClosed={() => {
                setAccess(null);
                setPlayerId(null);
              }}
              onError={setError}
            />
          ) : (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">
                  {isOnlineOrHybrid ? 'Live Video Classroom' : 'In-Studio Class Delivery'}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 pb-6">
                {videoOpen ? (
                  <div className="space-y-2">
                    <p className="text-xs text-stone-600 dark:text-stone-300">
                      Your video class runs right here, no Zoom needed. Students join from their own dashboard with Join Class. Your camera and mic turn on when you enter, and Play sequence shows the player to everyone in the class.
                    </p>
                    <Button onClick={() => void joinRoom()} disabled={opening}>
                      {opening ? 'Opening classroom…' : 'Enter Classroom'}
                    </Button>
                  </div>
                ) : (
                  <p className="text-sm text-stone-600 dark:text-stone-300">
                    {!isOnlineOrHybrid
                      ? 'This is an in-studio (OFFLINE) class. Use Sequence Playback and the Attendance Roster alongside your studio teaching.'
                      : session.status === 'CANCELLED'
                      ? 'This class has been cancelled. Video classroom access is disabled.'
                      : session.status === 'COMPLETED'
                      ? 'This class is completed. You can still review or correct attendance on the right.'
                      : now < start
                      ? `The video room opens at ${formatSessionTimeRange(
                          session.startTimestamp,
                          session.endTimestamp,
                          timezone
                        ).split(' – ')[0]} (${timezone}) on the scheduled day. To open it now, press Start Class: your students then get the Join Class button.`
                      : 'The video room window is currently closed.'}
                  </p>
                )}

                {session.attachedSequenceVersion ? (
                  <div className="pt-2 border-t border-stone-100 dark:border-stone-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-stone-600 dark:text-stone-300">
                      Attached Sequence:{' '}
                      <strong className="text-stone-900 dark:text-stone-100">
                        {session.attachedSequenceVersion.sequence.title} v
                        {session.attachedSequenceVersion.versionNumber}
                      </strong>
                    </span>
                    {flags.canLaunchSequence && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={launchingSequence}
                        onClick={() => void handleLaunchSequence()}
                      >
                        <BookOpen className="h-3.5 w-3.5 mr-1" />
                        Open Sequence Player
                      </Button>
                    )}
                  </div>
                ) : (
                  <p className="pt-2 border-t border-stone-100 dark:border-stone-800 text-xs text-stone-500 dark:text-stone-400">
                    No published Studio V3 sequence is attached to this session.
                  </p>
                )}
              </CardContent>
            </Card>
          )}
        </div>

        {/* V2 Batch-Enrolled Session Attendance Roster (Zero Booking IDs) */}
        <Card className="lg:col-span-1">
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <ClipboardCheck className="h-4 w-4 text-emerald-600" />
              Session Attendance Roster
            </CardTitle>
          </CardHeader>
          <CardContent className="max-h-[600px] overflow-y-auto">
            <SessionAttendancePanel
              sessionId={sessionId}
              timezone={timezone}
              canMark={canManage}
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
