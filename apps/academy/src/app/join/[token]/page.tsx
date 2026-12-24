'use client';

import { signInStorage } from '../../../lib/owner-view';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { getApiClient } from '@yogaos/api-client';
import type { OnlineClassAccess, PublicJoinInfo } from '@yogaos/contracts';
import { Badge, Button, Card, CardContent, LiveClassroom } from '@yogaos/ui';
import { CalendarDays, MapPin, Video } from 'lucide-react';

export default function ClassPassPage() {
  const { token } = useParams<{ token: string }>();
  const [info, setInfo] = useState<PublicJoinInfo | null>(null);
  const [studentToken, setStudentToken] = useState('');
  const [access, setAccess] = useState<OnlineClassAccess | null>(null);
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const loadPass = useCallback(async () => {
    try {
      setInfo(await getApiClient().getPublicJoinInfo(token));
    } catch (error) {
      setError(current => current || (error instanceof Error ? error.message : 'Class pass is unavailable.'));
    }
  }, [token]);

  useEffect(() => {
    setStudentToken(signInStorage.getItem('yogaos_student_token') || '');
    void loadPass();
    const timer = window.setInterval(() => void loadPass(), 2000);
    return () => clearInterval(timer);
  }, [loadPass]);

  useEffect(() => {
    if (!connected || !access) return;
    const timer = window.setInterval(() => {
      void getApiClient().heartbeatPublicJoin(token, studentToken).then(setInfo).catch(() => {});
    }, 15000);
    return () => clearInterval(timer);
  }, [access, connected, studentToken, token]);

  async function join() {
    setBusy(true);
    setError('');
    try {
      setAccess(await getApiClient().getStudentVideoAccess(token, studentToken));
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to open the classroom.');
      void loadPass();
    } finally {
      setBusy(false);
    }
  }

  async function recordArrival() {
    const client = getApiClient();
    try {
      setInfo(await client.checkInPublicJoin(token, studentToken));
    } catch {
      // LiveKit may still be marking the participant active as the browser connects.
      await new Promise(resolve => window.setTimeout(resolve, 2000));
      setInfo(await client.checkInPublicJoin(token, studentToken));
    }
    setConnected(true);
  }

  function close() {
    setConnected(false);
    setAccess(null);
    void loadPass();
  }

  if (!info) return <p className="py-12 text-center text-sm" role={error ? 'alert' : 'status'}>{error || 'Loading class pass…'}</p>;

  const { session, studio } = info;
  const online = info.attendanceMode === 'ONLINE';
  const cancelled = ['CANCELLED', 'LATE_CANCEL', 'NO_SHOW'].includes(info.bookingStatus) || session.status === 'CANCELLED';
  const ended = session.status === 'COMPLETED' || Date.now() >= Date.parse(session.endTimestamp);
  const time = (value: string) => new Date(value).toLocaleTimeString('en-IN', {
    hour: 'numeric', minute: '2-digit', timeZone: studio.timezone,
  });
  const date = new Date(session.startTimestamp).toLocaleDateString('en-IN', {
    weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: studio.timezone,
  });

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 py-6">
      <Link href="/" className="text-sm font-semibold text-emerald-700 hover:underline">Back to home</Link>
      <Card className="overflow-hidden">
        <CardContent className="space-y-4 p-5 sm:p-7">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={online ? 'success' : 'outline'}>{online ? 'Online class' : 'In-studio class'}</Badge>
            <span className="text-sm text-stone-500">{studio.name}</span>
          </div>
          <h1 className="text-3xl font-bold">{session.className}</h1>
          <div className="flex items-start gap-2 text-sm text-stone-600 dark:text-stone-300">
            <CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <div>{date}<br />{time(session.startTimestamp)} – {time(session.endTimestamp)} <span className="text-stone-500">({studio.timezone})</span></div>
          </div>
          <div className="flex items-center gap-2 text-sm text-stone-600 dark:text-stone-300">
            {online ? <Video className="h-4 w-4 text-emerald-600" /> : <MapPin className="h-4 w-4 text-emerald-600" />}
            <span>{session.instructorName}{!online && ` · ${session.roomName}, ${session.branchName}`}</span>
          </div>
          {cancelled ? <p role="status" className="text-sm text-stone-600">This class pass is inactive.</p> : online ? (
            <>
              {!access && (info.onlineClassOpen ? studentToken ? (
                <Button onClick={() => void join()} disabled={busy}>{busy ? 'Opening classroom…' : 'Join online class'}</Button>
              ) : (
                <p className="text-sm">To join this online class, please contact the studio. They will share the class access with you.</p>
              ) : (
                <p role="status" className="text-sm text-stone-600 dark:text-stone-300">
                  {ended ? 'The classroom has closed.' : `The classroom opens on the scheduled day at ${time(session.startTimestamp)}.`}
                </p>
              ))}
            </>
          ) : (
            <p className="text-sm text-stone-600 dark:text-stone-300">Check in with the studio desk when you arrive and check out before you leave. Check-in opens 15 minutes before class.</p>
          )}
          {info.checkedInAt && (
            <p className="text-sm" aria-live="polite">
              Checked in at {time(info.checkedInAt)}{info.checkedOutAt && ` · Checked out at ${time(info.checkedOutAt)}`} · {info.attendedMinutes} of {info.totalSessionMinutes} minutes
              {info.completionStatus === 'COMPLETED' && ' · Completed'}
            </p>
          )}
          {info.student.hasHealthCaution && <p className="text-sm text-amber-700 dark:text-amber-300">Please follow any practice adjustments you discussed with your instructor.</p>}
          {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
        </CardContent>
      </Card>
      {access && (
        <div className="space-y-4">
          <LiveClassroom access={access} title={session.className} onConnected={recordArrival} onLeave={async () => {
            setInfo(await getApiClient().checkOutPublicJoin(token, studentToken));
          }} onClosed={close} onError={setError} />
        </div>
      )}
    </div>
  );
}
