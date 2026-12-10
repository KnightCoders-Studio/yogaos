'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useAuth } from '../../../context/auth-context';
import { getApiClient } from '@yogaos/api-client';
import type { SessionRoster } from '@yogaos/contracts';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from '@yogaos/ui';
import { CheckCircle2, ExternalLink, Play, Users, Video } from 'lucide-react';

export default function TeacherLiveClassroomPage() {
  const params = useParams();
  const sessionId = String(params?.sessionId || '');
  const { user, activeTenantId, token } = useAuth();

  const [roster, setRoster] = useState<SessionRoster | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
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
        setError(null);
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

  const handleCompleteAll = async () => {
    if (!activeTenantId || !token) return;
    try {
      setBusyId('all');
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      const res = await client.completeSessionAttendance(sessionId);
      setMessage(`Completed class attendance for ${res.completedCount} active student(s).`);
      await loadRoster(true);
    } catch (err: any) {
      setError(err?.message || 'Failed to complete session');
    } finally {
      setBusyId(null);
    }
  };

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

  const roomBase =
    roster.liveRoomUrl || `https://meet.jit.si/YogaOS-${roster.sessionId}`;
  const teacherEmbed = roomBase.includes('meet.jit.si')
    ? `${roomBase}#userInfo.displayName="${encodeURIComponent(user.fullName + ' (Instructor)')}"&config.prejoinPageEnabled=false`
    : roomBase;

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
            {new Date(roster.startTimestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} –{' '}
            {new Date(roster.endTimestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} •{' '}
            {roster.deliveryMode || 'ONLINE'} • {roster.roomName}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={roomBase}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-md border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200"
          >
            Open Meeting Tab <ExternalLink className="h-3.5 w-3.5" />
          </a>
          <Link href={`/conductor/${sessionId}`}>
            <Button variant="outline" size="sm">
              <Play className="h-3.5 w-3.5 mr-1" />
              Open Conductor
            </Button>
          </Link>
          <Button
            variant="primary"
            size="sm"
            onClick={handleCompleteAll}
            disabled={busyId === 'all'}
          >
            <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
            {busyId === 'all' ? 'Completing...' : 'Complete Class for Checked-In'}
          </Button>
        </div>
      </div>

      {message && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs text-emerald-800">
          {message}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 overflow-hidden rounded-xl border border-stone-800 bg-black min-h-[520px]">
          <iframe
            src={teacherEmbed}
            title={`Instructor Live Classroom - ${roster.className}`}
            allow="camera; microphone; fullscreen; display-capture; autoplay"
            className="w-full h-[540px] border-0"
          />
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
                    {b.status === 'BOOKED' ? (
                      <button
                        type="button"
                        disabled={busyId === b.id}
                        onClick={() => handleCheckIn(b.id)}
                        className="text-emerald-700 font-semibold hover:underline cursor-pointer"
                      >
                        Check In
                      </button>
                    ) : b.completionStatus === 'IN_PROGRESS' ? (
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
