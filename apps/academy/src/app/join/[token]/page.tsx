'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { getApiClient } from '@yogaos/api-client';
import type { PublicJoinInfo } from '@yogaos/contracts';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@yogaos/ui';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  HeartHandshake,
  LogOut,
  MapPin,
  Maximize2,
  Play,
  Radio,
  Sparkles,
  User,
  Video,
} from 'lucide-react';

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

function buildEmbedUrl(rawUrl: string | null | undefined, studentName: string): string | null {
  if (!rawUrl) return null;
  if (rawUrl.includes('meet.jit.si')) {
    const encodedName = encodeURIComponent(studentName || 'Yoga Student');
    return `${rawUrl}#userInfo.displayName="${encodedName}"&config.prejoinPageEnabled=false`;
  }
  return rawUrl;
}

export default function StudentMagicJoinPage() {
  const params = useParams();
  const token = String(params?.token || '');

  const [joinInfo, setJoinInfo] = useState<PublicJoinInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [videoExpanded, setVideoExpanded] = useState(false);
  const [joinedClassroom, setJoinedClassroom] = useState(false);

  const loadJoinInfo = useCallback(
    async (silent = false) => {
      if (!token) return;
      try {
        if (!silent) setLoading(true);
        const client = getApiClient();
        const data = await client.getPublicJoinInfo(token);
        setJoinInfo(data);
        setError(null);

        if (typeof window !== 'undefined' && !silent) {
          try {
            const loginRes = await client.loginStudentWithToken({ joinToken: token });
            localStorage.setItem('yogaos_student_token', loginRes.token);
            localStorage.setItem(
              'yogaos_student_profile',
              JSON.stringify({
                fullName: loginRes.student.fullName,
                studioName: loginRes.studio.name,
              })
            );
            window.dispatchEvent(new Event('yogaos-student-auth-changed'));
          } catch {
            // Non-fatal
          }
        }
      } catch (err: any) {
        if (!silent) {
          setError(err?.message || 'This class join link is invalid or unavailable.');
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [token]
  );

  useEffect(() => {
    loadJoinInfo(false);
  }, [loadJoinInfo]);

  // Live poll conductor & schedule progress every 3s while session is active
  useEffect(() => {
    if (!joinInfo) return;
    const isTerminal =
      joinInfo.session.status === 'CANCELLED' ||
      joinInfo.bookingStatus === 'CANCELLED' ||
      joinInfo.completionStatus === 'COMPLETED' ||
      joinInfo.completionStatus === 'LEFT_EARLY';
    if (isTerminal) return;

    const timer = setInterval(() => {
      loadJoinInfo(true);
    }, 3000);

    return () => clearInterval(timer);
  }, [joinInfo, loadJoinInfo]);

  // Online attendance heartbeat every 30s while checked in (IN_PROGRESS)
  useEffect(() => {
    if (!token || !joinInfo) return;
    if (joinInfo.bookingStatus !== 'ATTENDED' || joinInfo.completionStatus !== 'IN_PROGRESS') {
      return;
    }

    const hb = setInterval(async () => {
      try {
        const updated = await getApiClient().heartbeatPublicJoin(token);
        setJoinInfo(updated);
      } catch {
        // Ignore transient network errors
      }
    }, 30000);

    return () => clearInterval(hb);
  }, [token, joinInfo?.bookingStatus, joinInfo?.completionStatus]);

  const handleCheckIn = async (mode?: 'ONLINE' | 'OFFLINE') => {
    if (!token) return;
    try {
      setActionBusy(true);
      setError(null);
      const updated = await getApiClient().checkInPublicJoin(token, mode);
      setJoinInfo(updated);
      if ((mode || updated.attendanceMode) === 'ONLINE') {
        setJoinedClassroom(true);
        setStatusMessage(
          'Checked in! You are now in the live online classroom. Stay until class end to complete full attendance.'
        );
      } else {
        setStatusMessage(
          'Checked in to studio! Remember to Check Out when the class finishes to record full completion.'
        );
      }
    } catch (err: any) {
      setError(err?.message || 'Could not complete check-in.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleCheckOut = async () => {
    if (!token) return;
    try {
      setActionBusy(true);
      setError(null);
      const updated = await getApiClient().checkOutPublicJoin(token);
      setJoinInfo(updated);
      setJoinedClassroom(false);
      setStatusMessage(
        updated.completionStatus === 'COMPLETED'
          ? `Class completed! Recorded ${updated.attendedMinutes} minutes of attendance.`
          : `Checked out (${updated.attendedMinutes} / ${updated.totalSessionMinutes} mins — marked Left Early).`
      );
    } catch (err: any) {
      setError(err?.message || 'Could not complete check-out.');
    } finally {
      setActionBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl py-16 text-center text-sm text-stone-500 dark:text-stone-400">
        Loading your class pass...
      </div>
    );
  }

  if (error && !joinInfo) {
    return (
      <div className="mx-auto max-w-lg py-16 text-center space-y-3">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300">
          <AlertTriangle className="h-6 w-6" />
        </div>
        <h1 className="text-xl font-bold text-stone-900 dark:text-stone-100">Join Link Not Found</h1>
        <p className="text-sm text-stone-600 dark:text-stone-400">{error}</p>
      </div>
    );
  }

  if (!joinInfo) return null;

  const isAttended = joinInfo.bookingStatus === 'ATTENDED';
  const isInProgress = isAttended && joinInfo.completionStatus === 'IN_PROGRESS';
  const isCompleted = isAttended && joinInfo.completionStatus === 'COMPLETED';
  const isLeftEarly = isAttended && joinInfo.completionStatus === 'LEFT_EARLY';
  const isCancelled =
    joinInfo.bookingStatus === 'CANCELLED' ||
    joinInfo.bookingStatus === 'LATE_CANCEL' ||
    joinInfo.session.status === 'CANCELLED';

  const isOnlineCapable =
    joinInfo.attendanceMode === 'ONLINE' ||
    joinInfo.session.deliveryMode === 'ONLINE' ||
    joinInfo.session.deliveryMode === 'HYBRID';
  const showOnlineClassroom =
    !isCancelled &&
    (joinInfo.attendanceMode === 'ONLINE' || joinInfo.session.deliveryMode === 'ONLINE' || joinedClassroom);
  const embedUrl = buildEmbedUrl(joinInfo.session.liveRoomUrl, joinInfo.student.fullName);

  const conductor = joinInfo.conductor;
  const activeStep = conductor?.currentStep || null;
  const imageSrc = resolveMediaUrl(activeStep?.referenceImageUrl);
  const videoSrc = resolveMediaUrl(activeStep?.demoVideoUrl);
  const audioSrc = resolveMediaUrl(activeStep?.voiceAudioUrl);

  return (
    <div className="w-full py-2 sm:py-4 space-y-4 sm:space-y-6">
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      {statusMessage && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 flex items-center justify-between dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
          <span>{statusMessage}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="font-bold hover:opacity-75 cursor-pointer"
          >
            ×
          </button>
        </div>
      )}

      {/* Studio & Class Pass Header */}
      <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 via-white to-stone-50 p-6 shadow-sm dark:border-emerald-900/50 dark:from-emerald-950/40 dark:via-stone-900 dark:to-stone-900">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-2 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="success">{joinInfo.studio.name}</Badge>
              <Badge variant="outline">
                {joinInfo.session.deliveryMode} SESSION • Mode: {joinInfo.attendanceMode}
              </Badge>
              <Badge
                variant={
                  isCompleted
                    ? 'success'
                    : isLeftEarly || isCancelled
                    ? 'destructive'
                    : isInProgress
                    ? 'default'
                    : 'outline'
                }
              >
                {isCompleted
                  ? 'COMPLETED ✓'
                  : isLeftEarly
                  ? `LEFT EARLY (${joinInfo.attendedMinutes}m)`
                  : isInProgress
                  ? 'IN CLASS (CHECKED IN)'
                  : joinInfo.bookingStatus}
              </Badge>
              {conductor && (
                <Badge
                  variant={conductor.status === 'RUNNING' ? 'success' : 'outline'}
                  className="inline-flex items-center gap-1"
                >
                  <Radio className="h-3 w-3" />
                  Conductor: {conductor.status}
                </Badge>
              )}
            </div>

            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-stone-900 dark:text-stone-100">
              {joinInfo.session.className}
            </h1>

            <p className="text-sm text-stone-700 dark:text-stone-300 flex items-center gap-1.5">
              <HeartHandshake className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              Namaste, <span className="font-semibold">{joinInfo.student.fullName}</span>
            </p>

            <div className="flex flex-wrap gap-x-5 gap-y-2 pt-1 text-xs text-stone-600 dark:text-stone-400">
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                {new Date(joinInfo.session.startTimestamp).toLocaleDateString(undefined, {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                {new Date(joinInfo.session.startTimestamp).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}{' '}
                –{' '}
                {new Date(joinInfo.session.endTimestamp).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}{' '}
                ({joinInfo.totalSessionMinutes} mins)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <User className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                Instructor: {joinInfo.session.instructorName}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                {joinInfo.session.roomName} ({joinInfo.session.branchName})
              </span>
            </div>

            {/* Class Schedule Window Progress */}
            <div className="pt-2 max-w-xl">
              <div className="flex items-center justify-between text-[11px] text-stone-500 dark:text-stone-400 mb-1">
                <span>
                  Class Window Progress: {joinInfo.sessionProgressPercent}%
                  {isAttended && ` • Your Attended Time: ${joinInfo.attendedMinutes} / ${joinInfo.totalSessionMinutes} mins`}
                </span>
                {joinInfo.checkedInAt && (
                  <span>
                    In: {new Date(joinInfo.checkedInAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    {joinInfo.checkedOutAt &&
                      ` → Out: ${new Date(joinInfo.checkedOutAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
                  </span>
                )}
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-stone-200 dark:bg-stone-800">
                <div
                  className="h-full bg-emerald-600 transition-all duration-300"
                  style={{ width: `${joinInfo.sessionProgressPercent}%` }}
                />
              </div>
            </div>
          </div>

          {/* Check-In / Check-Out Action Box */}
          <div className="flex flex-col gap-2 shrink-0 min-w-[240px]">
            {!isCancelled && !isAttended && (
              <>
                {joinInfo.session.deliveryMode === 'HYBRID' ? (
                  <>
                    <Button
                      variant="primary"
                      onClick={() => handleCheckIn('ONLINE')}
                      disabled={actionBusy}
                    >
                      <Video className="h-4 w-4 mr-1.5" />
                      {actionBusy ? 'Joining...' : 'Join Online & Check In'}
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => handleCheckIn('OFFLINE')}
                      disabled={actionBusy}
                    >
                      <CheckCircle2 className="h-4 w-4 mr-1.5" />
                      Check In Offline (In Studio)
                    </Button>
                  </>
                ) : (
                  <Button
                    variant="primary"
                    onClick={() =>
                      handleCheckIn(joinInfo.session.deliveryMode === 'ONLINE' ? 'ONLINE' : 'OFFLINE')
                    }
                    disabled={actionBusy}
                  >
                    {isOnlineCapable ? (
                      <Video className="h-4 w-4 mr-1.5" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4 mr-1.5" />
                    )}
                    {actionBusy
                      ? 'Checking In...'
                      : joinInfo.session.deliveryMode === 'ONLINE'
                      ? 'Join Online Classroom & Check In'
                      : 'Check In (Offline Studio)'}
                  </Button>
                )}
              </>
            )}

            {isInProgress && (
              <>
                {isOnlineCapable && !joinedClassroom && (
                  <Button variant="primary" onClick={() => setJoinedClassroom(true)}>
                    <Video className="h-4 w-4 mr-1.5" />
                    Enter Live Classroom
                  </Button>
                )}
                <Button variant="outline" onClick={handleCheckOut} disabled={actionBusy}>
                  <LogOut className="h-4 w-4 mr-1.5" />
                  {actionBusy ? 'Checking Out...' : 'Check Out & Finish Class'}
                </Button>
              </>
            )}

            {(isCompleted || isLeftEarly) && (
              <div
                className={`rounded-lg border px-3 py-2 text-xs font-semibold text-center ${
                  isCompleted
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                }`}
              >
                {isCompleted
                  ? `Full Class Completed ✓ (${joinInfo.attendedMinutes} mins)`
                  : `Checked Out Early (${joinInfo.attendedMinutes} / ${joinInfo.totalSessionMinutes} mins)`}
              </div>
            )}

            <Link
              href={`/portal?joinToken=${encodeURIComponent(token)}`}
              className="inline-flex items-center justify-center rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-stone-700 transition-colors hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 dark:hover:bg-stone-800"
            >
              My Dashboard, Pricing &amp; Streak →
            </Link>
          </div>
        </div>

        {joinInfo.student.hasHealthCaution && (
          <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300">
            Practice mindfully: your health/injury notes are on file with your studio instructor.
          </div>
        )}
      </div>

      {/* Cancelled View */}
      {isCancelled ? (
        <Card>
          <CardContent className="py-10 text-center space-y-2">
            <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
              Class Pass Inactive ({joinInfo.session.status === 'CANCELLED' ? 'Session Cancelled' : joinInfo.bookingStatus})
            </h2>
            <p className="text-sm text-stone-600 dark:text-stone-400">
              Please visit your Student Portal or contact {joinInfo.studio.name} to book another session.
            </p>
            <div className="pt-2">
              <Link href={`/portal?joinToken=${encodeURIComponent(token)}`}>
                <Button variant="primary" size="sm">Open Student Portal</Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      ) : showOnlineClassroom ? (
        /* ZOOM-STYLE IN-PLATFORM LIVE CLASSROOM */
        <div className="rounded-2xl border border-stone-800 bg-stone-950 text-stone-100 shadow-xl overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-800 bg-stone-900 px-4 py-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-2.5 w-2.5 rounded-full bg-emerald-400 animate-pulse" />
              <span className="text-sm font-bold">
                YogaOS Live Classroom — {joinInfo.session.className}
              </span>
              <Badge variant="outline" className="text-[11px] border-stone-700 text-stone-300">
                Instructor: {joinInfo.session.instructorName}
              </Badge>
            </div>
            <div className="flex items-center gap-2">
              {embedUrl && (
                <a
                  href={joinInfo.session.liveRoomUrl || embedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md border border-stone-700 bg-stone-800 px-2.5 py-1.5 text-xs font-medium text-stone-200 hover:bg-stone-700"
                >
                  Open Room Tab <ExternalLink className="h-3 w-3" />
                </a>
              )}
              <button
                type="button"
                onClick={() => setVideoExpanded((v) => !v)}
                className="inline-flex items-center gap-1 rounded-md border border-stone-700 bg-stone-800 px-2.5 py-1.5 text-xs font-medium text-stone-200 hover:bg-stone-700 cursor-pointer"
              >
                <Maximize2 className="h-3 w-3" />
                {videoExpanded ? 'Split View' : 'Full Video'}
              </button>
            </div>
          </div>

          <div className={`grid grid-cols-1 ${videoExpanded ? '' : 'lg:grid-cols-3'} gap-0`}>
            {/* Video Call Stage */}
            <div className={`${videoExpanded ? 'col-span-1' : 'lg:col-span-2'} bg-black min-h-[460px] flex flex-col`}>
              {isInProgress || isCompleted || joinedClassroom ? (
                embedUrl ? (
                  <iframe
                    src={embedUrl}
                    title={`Live Yoga Classroom - ${joinInfo.session.className}`}
                    allow="camera; microphone; fullscreen; display-capture; autoplay"
                    className="w-full h-[500px] border-0"
                  />
                ) : (
                  <div className="flex flex-1 flex-col items-center justify-center p-8 text-center space-y-2">
                    <Video className="h-10 w-10 text-emerald-400" />
                    <p className="text-sm font-semibold">Online Meeting Room Ready</p>
                    <p className="text-xs text-stone-400">
                      Follow the instructor&apos;s guided sequence panel on the right.
                    </p>
                  </div>
                )
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center p-8 text-center space-y-4">
                  <div className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-950 text-emerald-400 border border-emerald-800">
                    <Video className="h-8 w-8" />
                  </div>
                  <div className="space-y-1 max-w-md">
                    <h3 className="text-lg font-bold">Ready to Join Live Video Class</h3>
                    <p className="text-xs text-stone-400">
                      Click Check In to enter the live meeting room with camera, audio &amp; real-time guided yoga poses. Your attendance will complete at {new Date(joinInfo.session.endTimestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.
                    </p>
                  </div>
                  <Button
                    variant="primary"
                    onClick={() => handleCheckIn('ONLINE')}
                    disabled={actionBusy}
                  >
                    <Video className="h-4 w-4 mr-1.5" />
                    {actionBusy ? 'Entering Room...' : 'Check In & Enter Live Video Room'}
                  </Button>
                </div>
              )}
            </div>

            {/* Right Sidebar: Live Guided Asana / Conductor Panel */}
            {!videoExpanded && (
              <div className="border-t lg:border-t-0 lg:border-l border-stone-800 bg-stone-900/90 p-4 space-y-4 max-h-[500px] overflow-y-auto">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5" />
                    Guided Sequence Sync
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
                    Waiting for instructor to launch guided postures. Video call is active on the left!
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* OFFLINE MODE: CLEAN CHECK-IN / CHECK-OUT VIEW ONLY */
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Offline Studio Check-In &amp; Check-Out Pass</CardTitle>
            <CardDescription>
              Present at {joinInfo.studio.name} ({joinInfo.session.roomName}) • Scheduled{' '}
              {new Date(joinInfo.session.startTimestamp).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}{' '}
              –{' '}
              {new Date(joinInfo.session.endTimestamp).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </CardDescription>
          </CardHeader>
          <CardContent className="py-8 text-center space-y-4">
            {isCompleted ? (
              <div className="space-y-2">
                <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
                <h3 className="text-lg font-bold text-stone-900 dark:text-stone-100">
                  Offline Class Completed ✓
                </h3>
                <p className="text-sm text-stone-600 dark:text-stone-400">
                  Checked in at{' '}
                  {joinInfo.checkedInAt &&
                    new Date(joinInfo.checkedInAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}{' '}
                  • Checked out at{' '}
                  {joinInfo.checkedOutAt &&
                    new Date(joinInfo.checkedOutAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}{' '}
                  ({joinInfo.attendedMinutes} mins)
                </p>
              </div>
            ) : isLeftEarly ? (
              <div className="space-y-2">
                <Clock className="mx-auto h-10 w-10 text-amber-600" />
                <h3 className="text-lg font-bold text-stone-900 dark:text-stone-100">
                  Checked Out Early
                </h3>
                <p className="text-sm text-stone-600 dark:text-stone-400">
                  Attended {joinInfo.attendedMinutes} of {joinInfo.totalSessionMinutes} scheduled minutes.
                </p>
              </div>
            ) : isInProgress ? (
              <div className="space-y-3">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                  <Play className="h-6 w-6 fill-current" />
                </div>
                <h3 className="text-lg font-bold text-stone-900 dark:text-stone-100">
                  Checked In — Class In Progress
                </h3>
                <p className="text-sm text-stone-600 dark:text-stone-400 max-w-md mx-auto">
                  Elapsed: {joinInfo.elapsedMinutes} / {joinInfo.totalSessionMinutes} mins. Click Check Out when your studio class finishes at{' '}
                  {new Date(joinInfo.session.endTimestamp).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                  .
                </p>
                <Button variant="primary" onClick={handleCheckOut} disabled={actionBusy}>
                  <LogOut className="h-4 w-4 mr-1.5" />
                  {actionBusy ? 'Checking Out...' : 'Check Out Now'}
                </Button>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-sm text-stone-600 dark:text-stone-400 max-w-md mx-auto">
                  This is an in-studio offline class pass. Check in at the studio kiosk or tap Check In below upon arrival, and Check Out when the session concludes.
                </p>
                <Button variant="primary" onClick={() => handleCheckIn('OFFLINE')} disabled={actionBusy}>
                  <CheckCircle2 className="h-4 w-4 mr-1.5" />
                  {actionBusy ? 'Checking In...' : 'Check In (Offline Studio)'}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
