'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useAuth } from '../../../context/auth-context';
import { getApiClient } from '@yogaos/api-client';
import type { ConductorSessionState, OnlineClassAccess, SessionRoster } from '@yogaos/contracts';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, LiveClassroom } from '@yogaos/ui';
import { Play, Users, Video } from 'lucide-react';
import { LiveSequenceControls } from '../../../components/live-sequence-controls';
import { AssignedLiveFlowControls } from '../../../components/assigned-live-flow-controls';

function resolveMediaUrl(url: string | null | undefined) {
  if (!url) return null;
  if (/^https?:\/\//.test(url)) return url;
  const origin = new URL(process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/v1').origin;
  return `${origin}${url.startsWith('/') ? '' : '/'}${url}`;
}

export default function TeacherLiveClassroomPage() {
  const params = useParams();
  const sessionId = String(params?.sessionId || '');
  const { user, activeTenantId, activeRole, token } = useAuth();

  const [roster, setRoster] = useState<SessionRoster | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [access, setAccess] = useState<OnlineClassAccess | null>(null);
  const [roomConnected, setRoomConnected] = useState(false);
  const [conductor, setConductor] = useState<ConductorSessionState | null>(null);
  const updateConductor = useCallback((value: ConductorSessionState | null) => setConductor(value), []);
  const [opening, setOpening] = useState(false);
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadRoster = useCallback(
    async (silent = false) => {
      if (!activeTenantId || !token || !sessionId) return;
      try {
        if (!silent) setLoading(true);
        const client = getApiClient();
        client.setAuthToken(token);
        client.setTenantId(activeTenantId);
        const data = await client.getSessionRoster(sessionId);
        setRoster(data);
        if (!silent) setError(null);
      } catch (err: any) {
        if (!silent) setError(err?.message || 'Failed to load live classroom');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [activeTenantId, token, sessionId]
  );

  useEffect(() => {
    loadRoster(false);
  }, [loadRoster]);

  useEffect(() => {
    if (!activeTenantId || !token) return;
    const t = setInterval(() => loadRoster(true), 5000);
    return () => clearInterval(t);
  }, [activeTenantId, token, loadRoster]);

  const handleCheckIn = async (bookingId: string) => {
    if (!activeTenantId || !token) return;
    try {
      setBusyId(bookingId);
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      await client.markAttendance(bookingId, {
        status: 'ATTENDED',
        checkInMethod: 'FRONT_DESK_ROSTER',
      });
      await loadRoster(true);
    } catch (err: any) {
      setError(err?.message || 'Check-in failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleCheckOut = async (bookingId: string) => {
    if (!activeTenantId || !token) return;
    try {
      setBusyId(bookingId);
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      await client.checkOutAttendance(bookingId);
      await loadRoster(true);
    } catch (err: any) {
      setError(err?.message || 'Check-out failed');
    } finally {
      setBusyId(null);
    }
  };

  async function joinRoom() {
    if (!activeTenantId || !token) return;
    setOpening(true);
    setError(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      setAccess(await client.getStaffVideoAccess(sessionId));
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to open the room.');
    } finally {
      setOpening(false);
    }
  }

  if (!user || !activeTenantId) {
    return (
      <div className="py-16 text-center text-sm text-stone-500">
        Sign in with your Teacher / Studio account to launch the Live Classroom.
      </div>
    );
  }

  if (loading) {
    return <div className="py-16 text-center text-sm text-stone-500">Opening live classroom...</div>;
  }

  if (!roster) {
    return <div className="py-16 text-center text-sm text-stone-500">Session not found.</div>;
  }

  const start = Date.parse(roster.startTimestamp);
  const end = Date.parse(roster.endTimestamp);
  const scheduled = ['SCHEDULED', 'IN_PROGRESS'].includes(roster.status);
  const videoOpen = scheduled && roster.deliveryMode !== 'OFFLINE' && now >= start && now < end;
  const checkInOpen = scheduled && now >= start - 15 * 60000 && now < end;
  const checkOutOpen = (scheduled || roster.status === 'COMPLETED') && now >= start - 15 * 60000 && now <= end + 15 * 60000;
  const time = (value: number) => new Date(value).toLocaleTimeString('en-IN', {
    hour: 'numeric', minute: '2-digit', timeZone: roster.timezone,
  });
  const date = new Date(start).toLocaleDateString('en-IN', {
    weekday: 'long', month: 'short', day: 'numeric', timeZone: roster.timezone,
  });
  const pose = conductor?.currentStep;
  const presentation = pose && ['RUNNING', 'PAUSED'].includes(conductor.status) ? {
    key: `${conductor.currentStepIndex}:${conductor.currentPhase}`,
    name: pose.asanaName,
    phase: conductor.currentPhase,
    progress: `${conductor.currentStepIndex + 1} / ${conductor.totalSteps}`,
    status: conductor.status,
    cues: pose.cues,
    imageUrl: resolveMediaUrl(pose.referenceImageUrl),
    videoUrl: resolveMediaUrl(pose.demoVideoUrl),
    audioUrl: resolveMediaUrl(pose.voiceAudioUrl),
  } : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/instructor" className="text-xs font-semibold text-emerald-700 hover:underline">
            ← Back to Instructor Hub
          </Link>
          <h1 className="text-2xl font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2 mt-1">
            <Video className="h-6 w-6 text-emerald-600" />
            {roster.className} — Live Classroom
          </h1>
          <p className="text-xs text-stone-500">
            {date} · {time(start)} – {time(end)} ({roster.timezone}) · {roster.roomName}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/conductor/${sessionId}`}>
            <Button variant="outline" size="sm">
              <Play className="h-3.5 w-3.5 mr-1" />
              Open Conductor
            </Button>
          </Link>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2">
          {access && videoOpen ? (
            <LiveClassroom access={access} host presentation={presentation} onConnected={async () => { setRoomConnected(true); }} onClosed={() => { setRoomConnected(false); setAccess(null); }} onError={setError} />
          ) : (
            <Card>
              <CardContent className="space-y-3 p-7">
                {videoOpen ? (
                  <Button onClick={() => void joinRoom()} disabled={opening}>{opening ? 'Opening classroom…' : 'Enter classroom'}</Button>
                ) : (
                  <p className="text-sm text-stone-600 dark:text-stone-300">
                    {roster.deliveryMode === 'OFFLINE' ? 'This class meets at the studio.' :
                      scheduled && now < start ? `The video room opens at ${time(start)} on the scheduled day.` :
                      'The video room is closed.'}
                  </p>
                )}
              </CardContent>
            </Card>
          )}
          {roster.deliveryMode !== 'OFFLINE' && token && activeTenantId && <div className="mt-4">{activeRole === 'INSTRUCTOR' || activeRole === 'THERAPIST' ? <AssignedLiveFlowControls sessionId={sessionId} token={token} tenantId={activeTenantId} roomConnected={roomConnected}/> : <LiveSequenceControls sessionId={sessionId} token={token} tenantId={activeTenantId} canBroadcast={videoOpen && roomConnected} onChange={updateConductor}/>}</div>}
        </div>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Users className="h-4 w-4 text-emerald-600" />
              Live Attendance ({roster.bookings.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 max-h-[470px] overflow-y-auto">
            {roster.bookings.length === 0 ? (
              <p className="text-xs text-stone-500 py-6 text-center">No students booked yet.</p>
            ) : (
              roster.bookings.map((b) => (
                <div
                  key={b.id}
                  className="rounded-lg border border-stone-200 p-2.5 text-xs space-y-1.5 dark:border-stone-800"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-stone-900 dark:text-stone-100">
                      {b.studentName}
                    </span>
                    <Badge
                      variant={
                        b.completionStatus === 'COMPLETED'
                          ? 'success'
                          : b.completionStatus === 'LEFT_EARLY'
                          ? 'destructive'
                          : b.status === 'ATTENDED'
                          ? 'default'
                          : 'outline'
                      }
                    >
                      {b.completionStatus || b.status}
                    </Badge>
                  </div>
                  <div className="text-[11px] text-stone-500 flex items-center justify-between">
                    <span>
                      {b.attendanceMode || 'OFFLINE'} • {b.attendedMinutes || 0} mins
                    </span>
                    {b.attendanceMode !== 'ONLINE' && b.status === 'BOOKED' && checkInOpen ? (
                      <button
                        type="button"
                        disabled={busyId === b.id}
                        onClick={() => handleCheckIn(b.id)}
                        className="text-emerald-700 font-semibold hover:underline cursor-pointer"
                      >
                        Check In
                      </button>
                    ) : b.attendanceMode !== 'ONLINE' && b.completionStatus === 'IN_PROGRESS' && checkOutOpen ? (
                      <button
                        type="button"
                        disabled={busyId === b.id}
                        onClick={() => handleCheckOut(b.id)}
                        className="text-amber-700 font-semibold hover:underline cursor-pointer"
                      >
                        Check Out
                      </button>
                    ) : null}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
