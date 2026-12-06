'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { getApiClient } from '@yogaos/api-client';
import type { StudentPortalDashboard, StudentTrackedBooking } from '@yogaos/contracts';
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
  Award,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  Flame,
  LogOut,
  MapPin,
  Phone,
  Play,
  PlusCircle,
  Radio,
  Ticket,
  User,
  XCircle,
} from 'lucide-react';

const STUDENT_TOKEN_KEY = 'yogaos_student_token';

type PortalTab = 'upcoming' | 'attempted' | 'missed' | 'all' | 'schedule';

export default function StudentPortalPage() {
  const [studentToken, setStudentToken] = useState<string | null>(null);
  const [dashboard, setDashboard] = useState<StudentPortalDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<PortalTab>('upcoming');
  const [bookingSessionId, setBookingSessionId] = useState<string | null>(null);

  // Student Sign-In Form (Mobile OTP or Booking Token)
  const [authMode, setAuthMode] = useState<'otp' | 'token'>('otp');
  const [mobilePhone, setMobilePhone] = useState('');
  const [studioSlug, setStudioSlug] = useState('');
  const [studioChoices, setStudioChoices] = useState<
    Array<{ slug: string; name: string; studentName: string }>
  >([]);
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);
  const [joinTokenInput, setJoinTokenInput] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const loadDashboard = useCallback(async (tok: string) => {
    try {
      setLoading(true);
      setError(null);
      const client = getApiClient();
      const data = await client.getStudentPortalDashboard(tok);
      setDashboard(data);
    } catch (err: any) {
      localStorage.removeItem(STUDENT_TOKEN_KEY);
      localStorage.removeItem('yogaos_student_profile');
      window.dispatchEvent(new Event('yogaos-student-auth-changed'));
      setStudentToken(null);
      setDashboard(null);
      setError(err?.message || 'Session expired. Please sign in again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const init = async () => {
      const urlParams = new URLSearchParams(window.location.search);
      const urlJoinToken = urlParams.get('joinToken');
      if (urlJoinToken) {
        try {
          setLoading(true);
          const client = getApiClient();
          const res = await client.loginStudentWithToken({ joinToken: urlJoinToken });
          localStorage.setItem(STUDENT_TOKEN_KEY, res.token);
          localStorage.setItem(
            'yogaos_student_profile',
            JSON.stringify({ fullName: res.student.fullName, studioName: res.studio.name })
          );
          window.dispatchEvent(new Event('yogaos-student-auth-changed'));
          setStudentToken(res.token);
          window.history.replaceState({}, '', '/portal');
          await loadDashboard(res.token);
          return;
        } catch (err: any) {
          setError(err?.message || 'Invalid join token');
        }
      }

      const saved = localStorage.getItem(STUDENT_TOKEN_KEY);
      if (saved) {
        setStudentToken(saved);
        await loadDashboard(saved);
      } else {
        setLoading(false);
      }
    };

    init();
  }, [loadDashboard]);

  const handleRequestOtp = async (e: React.FormEvent, chosenSlug?: string) => {
    e.preventDefault();
    try {
      setAuthSubmitting(true);
      setError(null);
      const client = getApiClient();
      const res = await client.requestStudentOtp({
        mobilePhone: mobilePhone.trim(),
        studioSlug: chosenSlug || studioSlug || undefined,
      });

      if (res.requiresStudioSelection && res.studios) {
        setStudioChoices(res.studios);
        return;
      }

      if (res.studioSlug) setStudioSlug(res.studioSlug);
      setStudioChoices([]);
      setOtpSent(true);
      setDevOtpHint(res.devOtp || null);
      setActionMsg(
        `OTP sent for ${res.studentName} (${res.studioName}).`
      );
    } catch (err: any) {
      setError(err?.message || 'Could not send OTP.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setAuthSubmitting(true);
      setError(null);
      const client = getApiClient();
      const res = await client.verifyStudentOtp({
        mobilePhone: mobilePhone.trim(),
        otp: otpCode.trim(),
        studioSlug: studioSlug || undefined,
      });
      localStorage.setItem(STUDENT_TOKEN_KEY, res.token);
      localStorage.setItem(
        'yogaos_student_profile',
        JSON.stringify({ fullName: res.student.fullName, studioName: res.studio.name })
      );
      window.dispatchEvent(new Event('yogaos-student-auth-changed'));
      setStudentToken(res.token);
      setOtpSent(false);
      setOtpCode('');
      setDevOtpHint(null);
      await loadDashboard(res.token);
    } catch (err: any) {
      setError(err?.message || 'OTP verification failed.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleTokenLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setAuthSubmitting(true);
      setError(null);
      const clean = joinTokenInput.includes('/join/')
        ? joinTokenInput.split('/join/').pop()?.split(/[?#]/)[0] || joinTokenInput
        : joinTokenInput.trim();
      const client = getApiClient();
      const res = await client.loginStudentWithToken({ joinToken: clean });
      localStorage.setItem(STUDENT_TOKEN_KEY, res.token);
      localStorage.setItem(
        'yogaos_student_profile',
        JSON.stringify({ fullName: res.student.fullName, studioName: res.studio.name })
      );
      window.dispatchEvent(new Event('yogaos-student-auth-changed'));
      setStudentToken(res.token);
      await loadDashboard(res.token);
    } catch (err: any) {
      setError(err?.message || 'Invalid class join token.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogout = async () => {
    if (studentToken) {
      try {
        await getApiClient().logoutStudentPortal(studentToken);
      } catch {
        // Ignore
      }
    }
    localStorage.removeItem(STUDENT_TOKEN_KEY);
    localStorage.removeItem('yogaos_student_profile');
    window.dispatchEvent(new Event('yogaos-student-auth-changed'));
    setStudentToken(null);
    setDashboard(null);
    setActionMsg(null);
  };

  const handleBookSession = async (sessionInstanceId: string) => {
    if (!studentToken) return;
    try {
      setBookingSessionId(sessionInstanceId);
      setError(null);
      const updated = await getApiClient().bookSessionAsStudent(studentToken, sessionInstanceId);
      setDashboard(updated);
      setActionMsg('Class spot booked! You can now join it from Upcoming Classes.');
      setActiveTab('upcoming');
    } catch (err: any) {
      setError(err?.message || 'Failed to book class.');
    } finally {
      setBookingSessionId(null);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl py-16 text-center text-sm text-stone-500 dark:text-stone-400">
        Loading your Student Portal...
      </div>
    );
  }

  // Unauthenticated Student Login Screen
  if (!dashboard) {
    return (
      <div className="mx-auto max-w-md py-8">
        <Card>
          <CardHeader>
            <Badge variant="success" className="w-fit mb-2">Student Portal</Badge>
            <CardTitle>Student Sign In</CardTitle>
            <CardDescription>
              Track your class streak, attendance history, missed classes &amp; join live classes using your registered mobile number (no email needed).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-2 rounded-lg bg-stone-100 p-1 dark:bg-stone-800">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('otp');
                  setError(null);
                }}
                className={`rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  authMode === 'otp'
                    ? 'bg-white text-stone-900 shadow-sm dark:bg-stone-900 dark:text-stone-100'
                    : 'text-stone-600 dark:text-stone-400'
                }`}
              >
                Mobile + OTP
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('token');
                  setError(null);
                }}
                className={`rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  authMode === 'token'
                    ? 'bg-white text-stone-900 shadow-sm dark:bg-stone-900 dark:text-stone-100'
                    : 'text-stone-600 dark:text-stone-400'
                }`}
              >
                Class Join Token
              </button>
            </div>

            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">
                {error}
              </div>
            )}

            {actionMsg && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300">
                {actionMsg}
              </div>
            )}

            {authMode === 'otp' ? (
              !otpSent ? (
                <form onSubmit={(e) => handleRequestOtp(e)} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                      Registered Mobile Number *
                    </label>
                    <input
                      type="tel"
                      required
                      value={mobilePhone}
                      onChange={(e) => {
                        setMobilePhone(e.target.value);
                        setStudioChoices([]);
                      }}
                      placeholder="+91 98765 43210"
                      className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-emerald-500 focus:outline-none dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                    />
                  </div>

                  {studioChoices.length > 0 && (
                    <div className="space-y-2 rounded-lg border border-stone-200 p-3 dark:border-stone-800">
                      <div className="text-xs font-semibold text-stone-700 dark:text-stone-300">
                        Select your studio:
                      </div>
                      {studioChoices.map((s) => (
                        <button
                          key={s.slug}
                          type="button"
                          onClick={(e) => {
                            setStudioSlug(s.slug);
                            handleRequestOtp(e as any, s.slug);
                          }}
                          className="w-full rounded-md border border-stone-200 bg-stone-50 px-3 py-2 text-left text-xs hover:border-emerald-500 dark:border-stone-700 dark:bg-stone-900 cursor-pointer"
                        >
                          <div className="font-semibold text-stone-900 dark:text-stone-100">
                            {s.name}
                          </div>
                          <div className="text-stone-500 dark:text-stone-400">
                            Practitioner: {s.studentName}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  <Button type="submit" variant="primary" className="w-full" disabled={authSubmitting}>
                    {authSubmitting ? 'Sending OTP...' : 'Send 6-Digit OTP'}
                  </Button>
                </form>
              ) : (
                <form onSubmit={handleVerifyOtp} className="space-y-4">
                  {devOtpHint && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                      Dev OTP Code: <span className="font-mono font-bold text-sm">{devOtpHint}</span>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                      Enter 6-Digit OTP *
                    </label>
                    <input
                      type="text"
                      required
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value)}
                      placeholder="123456"
                      className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-center font-mono text-base tracking-widest text-stone-900 focus:border-emerald-500 focus:outline-none dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                    />
                  </div>

                  <Button type="submit" variant="primary" className="w-full" disabled={authSubmitting}>
                    {authSubmitting ? 'Verifying...' : 'Verify & Open Dashboard'}
                  </Button>

                  <button
                    type="button"
                    onClick={() => {
                      setOtpSent(false);
                      setOtpCode('');
                      setDevOtpHint(null);
                    }}
                    className="w-full text-center text-xs text-stone-500 hover:underline cursor-pointer"
                  >
                    Change Mobile Number
                  </button>
                </form>
              )
            ) : (
              <form onSubmit={handleTokenLogin} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                    Class Join Link or Token *
                  </label>
                  <input
                    type="text"
                    required
                    value={joinTokenInput}
                    onChange={(e) => setJoinTokenInput(e.target.value)}
                    placeholder="Paste your /join/... link or token"
                    className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-emerald-500 focus:outline-none dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                  />
                </div>
                <Button type="submit" variant="primary" className="w-full" disabled={authSubmitting}>
                  {authSubmitting ? 'Opening Dashboard...' : 'Continue with Class Token'}
                </Button>
              </form>
            )}

            <p className="text-center text-xs text-stone-500 pt-2 border-t border-stone-100 dark:border-stone-800">
              Studio Owner or Instructor?{' '}
              <Link href="/login" className="font-medium text-emerald-700 hover:underline dark:text-emerald-400">
                Staff Sign In
              </Link>
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const { student, studio, tracking } = dashboard;

  const renderBookingRow = (b: StudentTrackedBooking) => {
    const outcomeBadgeVariant =
      b.trackingOutcome === 'ATTEMPTED'
        ? 'success'
        : b.trackingOutcome === 'MISSED'
        ? 'destructive'
        : b.trackingOutcome === 'CANCELLED'
        ? 'outline'
        : 'default';

    return (
      <div
        key={b.bookingId}
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900"
      >
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold text-stone-900 dark:text-stone-100">
              {b.className}
            </span>
            <Badge variant={outcomeBadgeVariant}>
              {b.trackingOutcome === 'ATTEMPTED'
                ? 'ATTEMPTED ✓'
                : b.trackingOutcome === 'MISSED'
                ? 'MISSED ✗'
                : b.trackingOutcome}
            </Badge>
            {b.isLiveNow && (
              <Badge variant="success" className="inline-flex items-center gap-1">
                <Radio className="h-3 w-3" /> LIVE NOW
              </Badge>
            )}
          </div>

          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-600 dark:text-stone-400">
            <span className="inline-flex items-center gap-1">
              <Calendar className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              {new Date(b.startTimestamp).toLocaleDateString(undefined, {
                weekday: 'short',
                month: 'short',
                day: 'numeric',
              })}
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              {new Date(b.startTimestamp).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}{' '}
              –{' '}
              {new Date(b.endTimestamp).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
            <span className="inline-flex items-center gap-1">
              <User className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              {b.instructorName}
            </span>
            <span className="inline-flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              {b.roomName} ({b.branchName})
            </span>
          </div>

          {b.missReason && (
            <div className="text-xs text-red-700 dark:text-red-400 font-medium">
              Missed reason: {b.missReason}
            </div>
          )}

          {b.checkedInAt && (
            <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
              Attempted / Checked in at{' '}
              {new Date(b.checkedInAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}{' '}
              via {b.checkInMethod || 'STUDIO'}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {b.trackingOutcome === 'UPCOMING' && (
            <Link href={`/join/${b.joinToken}`}>
              <Button variant="primary" size="sm">
                <Play className="h-3.5 w-3.5 mr-1" />
                Join Class
              </Button>
            </Link>
          )}
          {b.trackingOutcome !== 'UPCOMING' && b.trackingOutcome !== 'CANCELLED' && (
            <Link href={`/join/${b.joinToken}`}>
              <Button variant="outline" size="sm">
                View Pass
              </Button>
            </Link>
          )}
          {b.meetingUrl && b.trackingOutcome === 'UPCOMING' && (
            <a
              href={b.meetingUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-stone-300 px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:text-stone-200 dark:hover:bg-stone-800"
            >
              Video Call <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-6xl py-4 space-y-6">
      {/* Student Header Card */}
      <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 via-white to-stone-50 p-6 shadow-sm dark:border-emerald-900/50 dark:from-emerald-950/40 dark:via-stone-900 dark:to-stone-900">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="success">{studio.name}</Badge>
              <Badge variant="outline">{student.homeBranchName}</Badge>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-stone-900 dark:text-stone-100">
              Namaste, {student.fullName}
            </h1>
            <p className="text-xs text-stone-600 dark:text-stone-400 flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <Phone className="h-3.5 w-3.5 text-emerald-600" />
                {student.mobilePhone}
              </span>
              {student.email && <span>• {student.email}</span>}
              <span>• Practice Consistency: {tracking.attendanceRate}%</span>
            </p>
          </div>

          <Button variant="outline" size="sm" onClick={handleLogout}>
            <LogOut className="h-3.5 w-3.5 mr-1.5" />
            Sign Out
          </Button>
        </div>
      </div>

      {actionMsg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 flex items-center justify-between dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
          <span>{actionMsg}</span>
          <button type="button" onClick={() => setActionMsg(null)} className="font-bold cursor-pointer">
            ×
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Streak & Tracking Stats Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="p-4 pb-1">
            <CardTitle className="text-xs font-semibold uppercase text-stone-500 flex items-center gap-1.5">
              <Flame className="h-4 w-4 text-amber-500" />
              Current Streak
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-1">
            <div className="text-3xl font-extrabold text-amber-600 dark:text-amber-400">
              {tracking.currentStreak}
            </div>
            <p className="text-xs text-stone-500 mt-1">Consecutive classes attended</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="p-4 pb-1">
            <CardTitle className="text-xs font-semibold uppercase text-stone-500 flex items-center gap-1.5">
              <Award className="h-4 w-4 text-emerald-600" />
              Best Streak
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-1">
            <div className="text-3xl font-extrabold text-stone-900 dark:text-stone-100">
              {tracking.bestStreak}
            </div>
            <p className="text-xs text-stone-500 mt-1">Personal record</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="p-4 pb-1">
            <CardTitle className="text-xs font-semibold uppercase text-stone-500 flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              Attempted
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-1">
            <div className="text-3xl font-extrabold text-emerald-700 dark:text-emerald-400">
              {tracking.attendedCount}
            </div>
            <p className="text-xs text-stone-500 mt-1">
              {tracking.attendanceRate}% attendance rate
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="p-4 pb-1">
            <CardTitle className="text-xs font-semibold uppercase text-stone-500 flex items-center gap-1.5">
              <XCircle className="h-4 w-4 text-rose-600" />
              Missed Classes
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-1">
            <div className="text-3xl font-extrabold text-rose-700 dark:text-rose-400">
              {tracking.missedCount}
            </div>
            <p className="text-xs text-stone-500 mt-1">No-show or unchecked past classes</p>
          </CardContent>
        </Card>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-stone-200 pb-3 dark:border-stone-800">
        {(
          [
            { id: 'upcoming', label: `Upcoming (${dashboard.upcomingBookings.length})` },
            { id: 'attempted', label: `Attempted (${dashboard.attemptedBookings.length})` },
            { id: 'missed', label: `Missed (${dashboard.missedBookings.length})` },
            { id: 'all', label: `All History (${dashboard.allBookings.length})` },
            { id: 'schedule', label: `Book Studio Class (${dashboard.availableSessions.length})` },
          ] as Array<{ id: PortalTab; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === tab.id
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'bg-stone-100 text-stone-700 hover:bg-stone-200 dark:bg-stone-800 dark:text-stone-300 dark:hover:bg-stone-700'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      <div className="space-y-3">
        {activeTab === 'upcoming' &&
          (dashboard.upcomingBookings.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center space-y-2">
                <p className="text-sm text-stone-600 dark:text-stone-400">
                  No upcoming classes booked yet.
                </p>
                <Button size="sm" variant="primary" onClick={() => setActiveTab('schedule')}>
                  Browse &amp; Book Upcoming Classes
                </Button>
              </CardContent>
            </Card>
          ) : (
            dashboard.upcomingBookings.map(renderBookingRow)
          ))}

        {activeTab === 'attempted' &&
          (dashboard.attemptedBookings.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-stone-500">
                No attended classes recorded yet. Join a scheduled class to start your streak!
              </CardContent>
            </Card>
          ) : (
            dashboard.attemptedBookings.map(renderBookingRow)
          ))}

        {activeTab === 'missed' &&
          (dashboard.missedBookings.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-emerald-700 dark:text-emerald-400 font-medium">
                Zero missed classes! Keep your streak going 🔥
              </CardContent>
            </Card>
          ) : (
            dashboard.missedBookings.map(renderBookingRow)
          ))}

        {activeTab === 'all' &&
          (dashboard.allBookings.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-stone-500">
                No booking history yet.
              </CardContent>
            </Card>
          ) : (
            dashboard.allBookings.map(renderBookingRow)
          ))}

        {activeTab === 'schedule' &&
          (dashboard.availableSessions.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-stone-500">
                No upcoming classes scheduled for the next 7 days.
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {dashboard.availableSessions.map((s) => {
                const isFull = s.bookedCount >= s.capacity;
                return (
                  <Card key={s.id}>
                    <CardContent className="p-4 flex items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="font-bold text-sm text-stone-900 dark:text-stone-100">
                          {s.className}
                        </div>
                        <div className="text-xs text-stone-600 dark:text-stone-400">
                          {new Date(s.startTimestamp).toLocaleDateString(undefined, {
                            weekday: 'short',
                            month: 'short',
                            day: 'numeric',
                          })}{' '}
                          •{' '}
                          {new Date(s.startTimestamp).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </div>
                        <div className="text-[11px] text-stone-500">
                          {s.instructorName} • {s.roomName} ({s.bookedCount}/{s.capacity} booked)
                        </div>
                      </div>

                      {s.alreadyBooked ? (
                        <Badge variant="success">Booked ✓</Badge>
                      ) : (
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={isFull || bookingSessionId === s.id}
                          onClick={() => handleBookSession(s.id)}
                        >
                          <PlusCircle className="h-3.5 w-3.5 mr-1" />
                          {isFull ? 'Full' : bookingSessionId === s.id ? 'Booking...' : 'Book'}
                        </Button>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          ))}
      </div>

      {/* Memberships & Passes */}
      {dashboard.memberships.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Ticket className="h-4 w-4 text-emerald-600" />
              Active Passes &amp; Memberships
            </CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {dashboard.memberships.map((m) => (
              <div
                key={m.id}
                className="rounded-lg border border-stone-200 p-3 text-xs dark:border-stone-800"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-stone-900 dark:text-stone-100">{m.planName}</span>
                  <Badge variant={m.status === 'ACTIVE' ? 'success' : 'outline'}>{m.status}</Badge>
                </div>
                <div className="text-stone-500 mt-1">
                  Valid till {new Date(m.expiryDate).toLocaleDateString()}
                  {m.remainingCredits !== null && ` • ${m.remainingCredits} / ${m.totalCredits ?? 0} credits left`}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
