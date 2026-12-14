'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { getApiClient } from '@yogaos/api-client';
import type { OnlineClassAccess, PublicJoinInfo } from '@yogaos/contracts';
import { Badge, Button, Card, CardContent, LiveClassroom } from '@yogaos/ui';
import { CalendarDays, MapPin, Sparkles, Video } from 'lucide-react';

function resolveMediaUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('blob:')) {
    return url;
  }
  const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/v1';
  try {
    const origin = new URL(apiUrl).origin;
    return `${origin}${url.startsWith('/') ? '' : '/'}${url}`;
  } catch {
    return url;
  }
}

function formatPhaseLabel(phase: string): string {
  switch (phase) {
    case 'BILATERAL_SIDE_A':
      return 'Left / Side A';
    case 'BILATERAL_SIDE_B':
      return 'Right / Side B';
    case 'REST_INTERVAL':
      return 'Rest & Breathe';
    case 'TRANSITION':
      return 'Transition';
    default:
      return 'Posture Hold';
  }
}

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
    setStudentToken(localStorage.getItem('yogaos_student_token') || '');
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
      await new Promise(resolve => window.setTimeout(resolve, 750));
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

  const { session, studio, conductor } = info;
  const online = info.attendanceMode === 'ONLINE';
  const cancelled = ['CANCELLED', 'LATE_CANCEL', 'NO_SHOW'].includes(info.bookingStatus) || session.status === 'CANCELLED';
  const ended = session.status === 'COMPLETED' || Date.now() >= Date.parse(session.endTimestamp);
  const time = (value: string) => new Date(value).toLocaleTimeString('en-IN', {
    hour: 'numeric', minute: '2-digit', timeZone: studio.timezone,
  });
  const date = new Date(session.startTimestamp).toLocaleDateString('en-IN', {
    weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: studio.timezone,
  });
  const activeStep = conductor?.currentStep;
  const imageSrc = resolveMediaUrl(activeStep?.referenceImageUrl);
  const videoSrc = resolveMediaUrl(activeStep?.demoVideoUrl);
  const audioSrc = resolveMediaUrl(activeStep?.voiceAudioUrl);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 py-6">
      <Link href="/portal" className="text-sm font-semibold text-emerald-700 hover:underline">Back to my classes</Link>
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
                <p className="text-sm"><Link href="/portal" className="font-semibold text-emerald-700 underline">Sign in to your student portal</Link> to join this class.</p>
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
          <LiveClassroom access={access} presentation={conductor && activeStep && ['RUNNING', 'PAUSED'].includes(conductor.status) ? {
            key: `${conductor.currentStepIndex}:${conductor.currentPhase}`,
            name: activeStep.asanaName || 'Yoga posture',
            phase: formatPhaseLabel(conductor.currentPhase),
            progress: `${conductor.currentStepIndex + 1} / ${conductor.totalSteps}`,
            status: conductor.status,
            cues: activeStep.cues,
            imageUrl: imageSrc,
            videoUrl: videoSrc,
            audioUrl: audioSrc,
          } : null} onConnected={recordArrival} onLeave={async () => {
            setInfo(await getApiClient().checkOutPublicJoin(token, studentToken));
          }} onClosed={close} onError={setError} />
          {conductor && (
            <div className="rounded-xl border border-stone-800 bg-stone-900/90 p-4 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5" />
                    Guided sequence · synced from instructor
                  </div>
                  {conductor && (
                    <Badge variant={conductor.status === 'RUNNING' ? 'success' : 'outline'}>
                      {conductor.status}
                    </Badge>
                  )}
                </div>

                {conductor && activeStep ? (
                  <div className="space-y-3">
                    <div className="rounded-lg border border-stone-800 bg-stone-950 p-3">
                      <div className="text-[11px] text-emerald-400 font-semibold">
                        Step {conductor.currentStepIndex + 1} / {conductor.totalSteps} •{' '}
                        {formatPhaseLabel(conductor.currentPhase)}
                      </div>
                      <div className="text-base font-bold text-white mt-0.5">
                        {activeStep.asanaName}
                      </div>
                      {activeStep.sanskritName && (
                        <div className="text-xs italic text-stone-400">
                          {activeStep.sanskritName}
                        </div>
                      )}
                      <div className="mt-2 flex items-center gap-2 text-[11px] text-stone-300">
                        <span className="rounded bg-stone-800 px-2 py-0.5">
                          {activeStep.durationSeconds}s hold
                        </span>
                        {activeStep.isBilateral && (
                          <span className="rounded bg-emerald-950 text-emerald-300 px-2 py-0.5">
                            Bilateral
                          </span>
                        )}
                      </div>
                    </div>

                    {videoSrc && (
                      <video
                        key={videoSrc}
                        src={videoSrc}
                        controls
                        playsInline
                        className="w-full rounded-lg border border-stone-800 max-h-40 object-contain bg-black"
                      />
                    )}
                    {!videoSrc && imageSrc && (
                      <img
                        src={imageSrc}
                        alt={activeStep.asanaName || 'Posture'}
                        className="w-full rounded-lg border border-stone-800 max-h-40 object-contain bg-stone-950"
                      />
                    )}
                    {audioSrc && (
                      <audio key={audioSrc} src={audioSrc} controls className="w-full h-8" />
                    )}

                    {activeStep.cues && (
                      <div className="rounded-lg border border-stone-800 bg-stone-950 p-2.5 text-xs text-stone-300">
                        <div className="font-semibold text-emerald-400 mb-1">Cues</div>
                        {activeStep.cues}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rounded-lg border border-stone-800 bg-stone-950 p-4 text-center text-xs text-stone-400">
                    Waiting for the instructor to start the guided sequence.
                  </div>
                )}
              </div>
          )}
        </div>
      )}
    </div>
  );
}
