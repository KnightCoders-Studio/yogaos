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
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  HeartHandshake,
  MapPin,
  Play,
  Radio,
  Sparkles,
  User,
  Video,
  AlertTriangle,
} from 'lucide-react';

function resolveMediaUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('blob:')) {
    return url;
  }
  const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4001/v1';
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

export default function StudentMagicJoinPage() {
  const params = useParams();
  const token = String(params?.token || '');

  const [joinInfo, setJoinInfo] = useState<PublicJoinInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [checkingIn, setCheckingIn] = useState(false);
  const [checkInMessage, setCheckInMessage] = useState<string | null>(null);

  const loadJoinInfo = useCallback(
    async (silent = false) => {
      if (!token) return;
      try {
        if (!silent) setLoading(true);
        const client = getApiClient();
        const data = await client.getPublicJoinInfo(token);
        setJoinInfo(data);
        setError(null);

        // Automatically authenticate student session for magic join link so top header & dashboard show signed-in student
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
            // Non-fatal; pass view remains accessible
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

  // Live poll conductor & session state every 2.5s while class is not concluded/cancelled
  useEffect(() => {
    if (!joinInfo) return;
    const isTerminal =
      joinInfo.session.status === 'CANCELLED' ||
      joinInfo.session.status === 'COMPLETED' ||
      joinInfo.bookingStatus === 'CANCELLED' ||
      joinInfo.conductor?.status === 'COMPLETED';
    if (isTerminal) return;

    const timer = setInterval(() => {
      loadJoinInfo(true);
    }, 2500);

    return () => clearInterval(timer);
  }, [joinInfo, loadJoinInfo]);

  const handleCheckIn = async () => {
    if (!token) return;
    try {
      setCheckingIn(true);
      setError(null);
      const client = getApiClient();
      const updated = await client.checkInPublicJoin(token);
      setJoinInfo(updated);
      setCheckInMessage('You are checked in! Enjoy your practice.');
    } catch (err: any) {
      setError(err?.message || 'Could not complete self check-in.');
    } finally {
      setCheckingIn(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl py-16 text-center text-sm text-stone-500 dark:text-stone-400">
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
        <h1 className="text-xl font-bold text-stone-900 dark:text-stone-100">
          Join Link Not Found
        </h1>
        <p className="text-sm text-stone-600 dark:text-stone-400">{error}</p>
        <p className="text-xs text-stone-500 dark:text-stone-500">
          Please ask your studio front desk to share a fresh magic join link for your booking.
        </p>
      </div>
    );
  }

  if (!joinInfo) return null;

  const isAttended = joinInfo.bookingStatus === 'ATTENDED';
  const isCancelled =
    joinInfo.bookingStatus === 'CANCELLED' ||
    joinInfo.bookingStatus === 'LATE_CANCEL' ||
    joinInfo.session.status === 'CANCELLED';
  const conductor = joinInfo.conductor;
  const activeStep = conductor?.currentStep || null;
  const imageSrc = resolveMediaUrl(activeStep?.referenceImageUrl);
  const videoSrc = resolveMediaUrl(activeStep?.demoVideoUrl);
  const audioSrc = resolveMediaUrl(activeStep?.voiceAudioUrl);
  const progressPercent =
    conductor && conductor.totalSteps > 0
      ? Math.min(
          100,
          Math.round(((conductor.currentStepIndex + (conductor.status === 'COMPLETED' ? 1 : 0)) / conductor.totalSteps) * 100)
        )
      : 0;

  return (
    <div className="mx-auto max-w-4xl py-4 space-y-6">
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Studio & Student Class Pass Banner */}
      <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 via-white to-stone-50 p-6 shadow-sm dark:border-emerald-900/50 dark:from-emerald-950/40 dark:via-stone-900 dark:to-stone-900">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="success">{joinInfo.studio.name}</Badge>
              <Badge
                variant={
                  isAttended
                    ? 'success'
                    : isCancelled
                    ? 'destructive'
                    : 'default'
                }
              >
                {isAttended ? 'CHECKED IN ✓' : joinInfo.bookingStatus}
              </Badge>
              {conductor && (
                <Badge
                  variant={conductor.status === 'RUNNING' ? 'success' : 'outline'}
                  className="inline-flex items-center gap-1"
                >
                  <Radio className="h-3 w-3" />
                  Live Class: {conductor.status}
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
                })}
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
          </div>

          <div className="flex flex-col sm:flex-row md:flex-col gap-2 shrink-0">
            {!isCancelled && !isAttended && (
              <Button
                variant="primary"
                onClick={handleCheckIn}
                disabled={checkingIn}
                className="w-full md:w-auto"
              >
                <CheckCircle2 className="h-4 w-4 mr-1.5" />
                {checkingIn ? 'Checking In...' : 'Join Class & Mark Present'}
              </Button>
            )}

            {isAttended && (
              <div className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4" />
                Present{' '}
                {joinInfo.checkedInAt &&
                  `(${new Date(joinInfo.checkedInAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })})`}
              </div>
            )}

            {joinInfo.session.meetingUrl && !isCancelled && (
              <a
                href={joinInfo.session.meetingUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  if (!isAttended && !checkingIn) {
                    handleCheckIn();
                  }
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-stone-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-stone-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
              >
                <Video className="h-4 w-4" />
                Join Live Video Call
                <ExternalLink className="h-3 w-3" />
              </a>
            )}

            <Link
              href={`/portal?joinToken=${encodeURIComponent(token)}`}
              className="inline-flex items-center justify-center rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-stone-700 transition-colors hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 dark:hover:bg-stone-800"
            >
              My Dashboard &amp; Streak →
            </Link>
          </div>
        </div>

        {joinInfo.student.hasHealthCaution && (
          <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300">
            Practice mindfully: your health/injury notes are on file with your studio instructor. Modify poses whenever needed.
          </div>
        )}
      </div>

      {checkInMessage && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 flex items-center justify-between dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
          <span>{checkInMessage}</span>
          <button
            type="button"
            onClick={() => setCheckInMessage(null)}
            className="font-bold hover:opacity-75 cursor-pointer"
          >
            ×
          </button>
        </div>
      )}

      {isCancelled ? (
        <Card>
          <CardContent className="py-10 text-center space-y-2">
            <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
              Class Pass Inactive ({joinInfo.session.status === 'CANCELLED' ? 'Session Cancelled' : joinInfo.bookingStatus})
            </h2>
            <p className="text-sm text-stone-600 dark:text-stone-400">
              Please contact {joinInfo.studio.name} or visit the studio booking page to pick another session.
            </p>
            <div className="pt-2">
              <Link href={`/book/${joinInfo.studio.slug}`}>
                <Button variant="outline" size="sm">
                  View Studio Schedule
                </Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      ) : conductor ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Live Active Posture Card */}
          <div className="lg:col-span-2">
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-lg flex items-center gap-2">
                      <Sparkles className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      {conductor.sequenceTitle}
                    </CardTitle>
                    <CardDescription>
                      Step {Math.min(conductor.currentStepIndex + 1, Math.max(conductor.totalSteps, 1))} of{' '}
                      {conductor.totalSteps} • {formatPhaseLabel(conductor.currentPhase)}
                    </CardDescription>
                  </div>
                  <Badge variant={conductor.status === 'RUNNING' ? 'success' : 'outline'}>
                    {conductor.status === 'RUNNING'
                      ? 'LIVE NOW'
                      : conductor.status === 'COMPLETED'
                      ? 'COMPLETED'
                      : conductor.status}
                  </Badge>
                </div>

                {/* Progress Bar */}
                <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-stone-100 dark:bg-stone-800">
                  <div
                    className="h-full bg-emerald-600 transition-all duration-300"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              </CardHeader>

              <CardContent className="space-y-4">
                {conductor.status === 'COMPLETED' ? (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-8 text-center space-y-2 dark:border-emerald-800 dark:bg-emerald-950/30">
                    <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-600 dark:text-emerald-400" />
                    <h3 className="text-lg font-bold text-stone-900 dark:text-stone-100">
                      Session Complete — Namaste 🙏
                    </h3>
                    <p className="text-sm text-stone-600 dark:text-stone-400">
                      Thank you for practicing {joinInfo.session.className} with {joinInfo.session.instructorName}.
                    </p>
                  </div>
                ) : activeStep ? (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-stone-200 bg-stone-50 p-4 dark:border-stone-800 dark:bg-stone-950">
                      <div>
                        <div className="text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                          Current Posture #{activeStep.stepOrder}
                        </div>
                        <h3 className="text-xl font-bold text-stone-900 dark:text-stone-100 mt-0.5">
                          {activeStep.asanaName}
                        </h3>
                        {activeStep.sanskritName && (
                          <p className="text-xs italic text-stone-500 dark:text-stone-400">
                            {activeStep.sanskritName}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant="outline">{activeStep.durationSeconds}s hold</Badge>
                        {activeStep.isBilateral && <Badge variant="success">Bilateral</Badge>}
                      </div>
                    </div>

                    {videoSrc && (
                      <div className="overflow-hidden rounded-xl border border-stone-200 bg-black dark:border-stone-800">
                        <video
                          key={videoSrc}
                          src={videoSrc}
                          controls
                          playsInline
                          className="w-full max-h-[340px] object-contain"
                        />
                      </div>
                    )}

                    {!videoSrc && imageSrc && (
                      <div className="overflow-hidden rounded-xl border border-stone-200 bg-stone-100 dark:border-stone-800 dark:bg-stone-950">
                        <img
                          src={imageSrc}
                          alt={activeStep.asanaName || 'Posture reference'}
                          className="mx-auto max-h-[340px] w-full object-contain"
                        />
                      </div>
                    )}

                    {audioSrc && (
                      <div className="rounded-lg border border-stone-200 bg-stone-50 p-3 dark:border-stone-800 dark:bg-stone-950">
                        <div className="text-[11px] font-medium text-stone-500 dark:text-stone-400 mb-1.5">
                          Guided Voice Cue
                        </div>
                        <audio key={audioSrc} src={audioSrc} controls className="w-full h-9" />
                      </div>
                    )}

                    {activeStep.cues && (
                      <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/50 p-3.5 text-sm text-stone-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-stone-200">
                        <div className="text-xs font-semibold uppercase text-emerald-700 dark:text-emerald-400 mb-1">
                          Instructor Cues
                        </div>
                        <p className="whitespace-pre-line">{activeStep.cues}</p>
                      </div>
                    )}

                    {activeStep.transitionNotes && (
                      <div className="rounded-lg border border-stone-200 bg-white p-3 text-xs text-stone-600 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-400">
                        <span className="font-semibold text-stone-800 dark:text-stone-200">
                          Transition:{' '}
                        </span>
                        {activeStep.transitionNotes}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-sm text-stone-500">Preparing posture details...</p>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Sequence Overview */}
          <div>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Class Sequence Flow</CardTitle>
                <CardDescription>Synced automatically with instructor</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 max-h-[480px] overflow-y-auto">
                {conductor.steps.map((step, idx) => {
                  const isCurrent = idx === conductor.currentStepIndex && conductor.status !== 'COMPLETED';
                  const isDone = idx < conductor.currentStepIndex || conductor.status === 'COMPLETED';
                  return (
                    <div
                      key={step.stepOrder}
                      className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs transition-colors ${
                        isCurrent
                          ? 'border-emerald-500 bg-emerald-50 font-semibold text-emerald-900 dark:border-emerald-500 dark:bg-emerald-950/50 dark:text-emerald-200'
                          : isDone
                          ? 'border-stone-200 bg-stone-50 text-stone-400 dark:border-stone-800 dark:bg-stone-950 dark:text-stone-500'
                          : 'border-stone-200 bg-white text-stone-700 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-300'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-5 text-center font-mono text-[11px]">
                          {isDone ? '✓' : isCurrent ? <Play className="h-3 w-3 inline fill-current" /> : step.stepOrder}
                        </span>
                        <span className="truncate">{step.asanaName}</span>
                      </div>
                      <span className="shrink-0 text-[11px] opacity-75">
                        {step.durationSeconds}s{step.isBilateral ? ' ×2' : ''}
                      </span>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          </div>
        </div>
      ) : (
        <Card>
          <CardContent className="py-12 text-center space-y-3">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400">
              <Radio className="h-6 w-6" />
            </div>
            <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
              Ready on Your Mat
            </h2>
            <p className="mx-auto max-w-md text-sm text-stone-600 dark:text-stone-400">
              Your spot with <span className="font-semibold">{joinInfo.session.instructorName}</span> is confirmed.
              {joinInfo.session.meetingUrl
                ? ' Click "Join Live Video Call" above to enter the video room, or keep this tab open for live guided postures when the class starts.'
                : ' Keep this page open — when the instructor starts the guided class, each posture and timer will appear here automatically.'}
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
