'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { getApiClient } from '@yogaos/api-client';
import type { StudentPortalDashboard, StudentTrackedBooking } from '@yogaos/contracts';
import {
  StudentAnalyticsCharts,
  type PortalSection,
} from '../../components/student-analytics-charts';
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
  ArrowDownLeft,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Award,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  Flame,
  KeyRound,
  LogOut,
  MapPin,
  Phone,
  Play,
  PlusCircle,
  Radio,
  Sparkles,
  Ticket,
  User,
  Video,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';

const STUDENT_TOKEN_KEY = 'yogaos_student_token';

const VALID_SECTIONS: PortalSection[] = ['overview', 'wallet', 'classes', 'book', 'history', 'pricing', 'fees'];

type AvailablePlanItem = NonNullable<StudentPortalDashboard['availablePlans']>[number];

export default function StudentPortalPage() {
  const [studentToken, setStudentToken] = useState<string | null>(null);
  const [dashboard, setDashboard] = useState<StudentPortalDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<PortalSection>('overview');
  const [historyFilter, setHistoryFilter] = useState<'all' | 'attempted' | 'missed'>('all');
  const [bookingSessionId, setBookingSessionId] = useState<string | null>(null);
  const [requestingPlanId, setRequestingPlanId] = useState<string | null>(null);
  const [checkoutPlan, setCheckoutPlan] = useState<AvailablePlanItem | null>(null);
  const [buyPaymentMode, setBuyPaymentMode] = useState<'UPI' | 'CARD' | 'ONLINE'>('UPI');
  const [buyUtrReference, setBuyUtrReference] = useState('');
  const [buyingPlan, setBuyingPlan] = useState(false);

  // Set PIN state
  const [showPinForm, setShowPinForm] = useState(false);
  const [newPin, setNewPin] = useState('');
  const [savingPin, setSavingPin] = useState(false);

  // Student Sign-In Form (Mobile OTP, PIN, or Booking Token)
  const [authMode, setAuthMode] = useState<'otp' | 'pin' | 'token'>('otp');
  const [mobilePhone, setMobilePhone] = useState('');
  const [studioSlug, setStudioSlug] = useState('');
  const [studioChoices, setStudioChoices] = useState<
    Array<{ slug: string; name: string; studentName: string }>
  >([]);
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);
  const [joinTokenInput, setJoinTokenInput] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const persistStudentSession = (res: {
    token: string;
    student: { fullName: string };
    studio: { name: string };
  }) => {
    localStorage.setItem(STUDENT_TOKEN_KEY, res.token);
    localStorage.setItem(
      'yogaos_student_profile',
      JSON.stringify({ fullName: res.student.fullName, studioName: res.studio.name })
    );
    window.dispatchEvent(new Event('yogaos-student-auth-changed'));
    setStudentToken(res.token);
  };

  const syncProfileCache = useCallback((data: StudentPortalDashboard) => {
    if (typeof window === 'undefined') return;
    localStorage.setItem(
      'yogaos_student_profile',
      JSON.stringify({
        fullName: data.student.fullName,
        studioName: data.studio.name,
        walletCredits: data.wallet?.totalAvailableCredits ?? 0,
        hasUnlimitedPass: !!data.wallet?.hasUnlimitedPass,
      })
    );
    window.dispatchEvent(new Event('yogaos-student-auth-changed'));
  }, []);

  const loadDashboard = useCallback(async (tok: string) => {
    try {
      setLoading(true);
      setError(null);
      const client = getApiClient();
      const data = await client.getStudentPortalDashboard(tok);
      setDashboard(data);
      syncProfileCache(data);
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
          const res = await getApiClient().loginStudentWithToken({ joinToken: urlJoinToken });
          persistStudentSession(res);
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

  const navigateSection = useCallback((sec: PortalSection) => {
    setActiveSection(sec);
    if (typeof window !== 'undefined') {
      const nextUrl = sec === 'overview' ? '/portal' : `/portal?section=${sec}`;
      window.history.pushState({}, '', nextUrl);
      window.dispatchEvent(new CustomEvent('yogaos-portal-section', { detail: sec }));
    }
  }, []);

  useEffect(() => {
    const syncSectionFromUrl = () => {
      if (typeof window === 'undefined') return;
      const raw = new URLSearchParams(window.location.search).get('section') as PortalSection | null;
      if (raw && VALID_SECTIONS.includes(raw)) {
        setActiveSection(raw);
      } else {
        setActiveSection('overview');
      }
    };
    const onCustomSection = (e: Event) => {
      const sec = (e as CustomEvent<PortalSection>).detail;
      if (sec && VALID_SECTIONS.includes(sec)) {
        setActiveSection(sec);
      }
    };
    syncSectionFromUrl();
    window.addEventListener('popstate', syncSectionFromUrl);
    window.addEventListener('yogaos-portal-section', onCustomSection);
    return () => {
      window.removeEventListener('popstate', syncSectionFromUrl);
      window.removeEventListener('yogaos-portal-section', onCustomSection);
    };
  }, []);

  const handleRequestOtp = async (e: React.FormEvent, chosenSlug?: string) => {
    e.preventDefault();
    try {
      setAuthSubmitting(true);
      setError(null);
      const res = await getApiClient().requestStudentOtp({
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
      setActionMsg(`OTP sent for ${res.studentName} (${res.studioName}).`);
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
      const res = await getApiClient().verifyStudentOtp({
        mobilePhone: mobilePhone.trim(),
        otp: otpCode.trim(),
        studioSlug: studioSlug || undefined,
      });
      persistStudentSession(res);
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

  const handlePinLogin = async (e: React.FormEvent, chosenSlug?: string) => {
    e.preventDefault();
    try {
      setAuthSubmitting(true);
      setError(null);
      const res = await getApiClient().loginStudentWithPin({
        mobilePhone: mobilePhone.trim(),
        pinOrPassword: pinInput,
        studioSlug: chosenSlug || studioSlug || undefined,
      });
      if (res.requiresStudioSelection && res.studios) {
        setStudioChoices(res.studios);
        return;
      }
      if (res.token && res.student && res.studio) {
        persistStudentSession({
          token: res.token,
          student: res.student,
          studio: res.studio,
        });
        setPinInput('');
        await loadDashboard(res.token);
      }
    } catch (err: any) {
      setError(err?.message || 'Invalid mobile number or PIN.');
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
      const res = await getApiClient().loginStudentWithToken({ joinToken: clean });
      persistStudentSession(res);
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

  const handleBookSession = async (
    sessionInstanceId: string,
    attendanceMode?: 'OFFLINE' | 'ONLINE'
  ) => {
    if (!studentToken) return;
    try {
      setBookingSessionId(sessionInstanceId);
      setError(null);
      const updated = await getApiClient().bookSessionAsStudent(
        studentToken,
        sessionInstanceId,
        attendanceMode
      );
      setDashboard(updated);
      syncProfileCache(updated);
      const remMsg = updated.wallet?.hasUnlimitedPass
        ? 'Unlimited Pass used.'
        : `1 credit reserved (Wallet balance: ${updated.wallet?.totalAvailableCredits ?? 0}).`;
      setActionMsg(`Booked (${attendanceMode || 'class'})! ${remMsg}`);
      navigateSection('classes');
    } catch (err: any) {
      setError(err?.message || 'Failed to book class.');
    } finally {
      setBookingSessionId(null);
    }
  };

  const handleBuyPlanSubmit = async (payNow: boolean) => {
    if (!studentToken || !checkoutPlan) return;
    try {
      setBuyingPlan(true);
      setRequestingPlanId(checkoutPlan.id);
      setError(null);
      const updated = await getApiClient().buyPlanAsStudent(studentToken, {
        membershipPlanId: checkoutPlan.id,
        paymentMode: payNow ? buyPaymentMode : 'CASH',
        payNow,
        utrReference: payNow && buyUtrReference.trim() ? buyUtrReference.trim() : undefined,
      });
      setDashboard(updated);
      syncProfileCache(updated);
      const planName = checkoutPlan.name;
      const isCoursePkg = checkoutPlan.planType === 'COURSE_PACKAGE';
      const creditsLabel = isCoursePkg
        ? `enrolled in ${checkoutPlan.batchName || planName} (upcoming classes auto-booked)`
        : checkoutPlan.creditCount !== null
        ? `${checkoutPlan.creditCount} class credits added to your Credits Wallet`
        : 'Unlimited access activated';
      setCheckoutPlan(null);
      setBuyUtrReference('');
      if (payNow) {
        setActionMsg(
          isCoursePkg
            ? `Course Package active! You are ${creditsLabel} — no need to book classes one by one.`
            : `Payment successful! "${planName}" is now active and ${creditsLabel}.`
        );
        navigateSection(isCoursePkg ? 'classes' : 'wallet');
      } else {
        setActionMsg(
          `Fee challan generated for "${planName}". Once paid at the studio desk, ${
            isCoursePkg ? 'your course auto-enrolls automatically' : 'credits activate automatically'
          }.`
        );
        navigateSection('fees');
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to complete plan purchase.');
    } finally {
      setBuyingPlan(false);
      setRequestingPlanId(null);
    }
  };

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentToken) return;
    try {
      setSavingPin(true);
      setError(null);
      await getApiClient().setStudentPortalPin(studentToken, newPin);
      setActionMsg('Portal PIN saved! Next time you can also sign in with Mobile + PIN.');
      setNewPin('');
      setShowPinForm(false);
      await loadDashboard(studentToken);
    } catch (err: any) {
      setError(err?.message || 'Failed to set PIN.');
    } finally {
      setSavingPin(false);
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
              View studio prices &amp; plans, join online classes, check in/out offline, and track your streak.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-stone-100 p-1 dark:bg-stone-800">
              {(
                [
                  { id: 'otp', label: 'Mobile OTP' },
                  { id: 'pin', label: 'Mobile + PIN' },
                  { id: 'token', label: 'Join Token' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setAuthMode(m.id);
                    setError(null);
                  }}
                  className={`rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    authMode === m.id
                      ? 'bg-white text-stone-900 shadow-sm dark:bg-stone-900 dark:text-stone-100'
                      : 'text-stone-600 dark:text-stone-400'
                  }`}
                >
                  {m.label}
                </button>
              ))}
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
                      <div className="text-xs font-semibold">Select your studio:</div>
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
                          <div className="font-semibold">{s.name}</div>
                          <div className="text-stone-500">Practitioner: {s.studentName}</div>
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
            ) : authMode === 'pin' ? (
              <form onSubmit={(e) => handlePinLogin(e)} className="space-y-4">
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
                    className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                    Portal PIN / Password *
                  </label>
                  <input
                    type="password"
                    required
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value)}
                    placeholder="••••"
                    className="mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                  />
                </div>
                {studioChoices.length > 0 && (
                  <div className="space-y-2 rounded-lg border border-stone-200 p-3 dark:border-stone-800">
                    <div className="text-xs font-semibold">Select your studio:</div>
                    {studioChoices.map((s) => (
                      <button
                        key={s.slug}
                        type="button"
                        onClick={(e) => {
                          setStudioSlug(s.slug);
                          handlePinLogin(e as any, s.slug);
                        }}
                        className="w-full rounded-md border border-stone-200 bg-stone-50 px-3 py-2 text-left text-xs hover:border-emerald-500 dark:border-stone-700 dark:bg-stone-900 cursor-pointer"
                      >
                        <div className="font-semibold">{s.name}</div>
                        <div className="text-stone-500">{s.studentName}</div>
                      </button>
                    ))}
                  </div>
                )}
                <Button type="submit" variant="primary" className="w-full" disabled={authSubmitting}>
                  {authSubmitting ? 'Signing In...' : 'Sign In with PIN'}
                </Button>
              </form>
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
              Teacher or Studio Staff?{' '}
              <Link href="/login" className="font-medium text-emerald-700 hover:underline dark:text-emerald-400">
                Teacher &amp; Studio Sign In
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
        : b.trackingOutcome === 'MISSED' || b.trackingOutcome === 'LEFT_EARLY'
        ? 'destructive'
        : b.trackingOutcome === 'IN_PROGRESS'
        ? 'default'
        : b.trackingOutcome === 'CANCELLED'
        ? 'outline'
        : 'default';

    const outcomeLabel =
      b.trackingOutcome === 'ATTEMPTED'
        ? 'COMPLETED ✓'
        : b.trackingOutcome === 'IN_PROGRESS'
        ? 'IN CLASS (CHECKED IN)'
        : b.trackingOutcome === 'LEFT_EARLY'
        ? `LEFT EARLY (${b.attendedMinutes || 0}m)`
        : b.trackingOutcome === 'MISSED'
        ? 'MISSED ✗'
        : b.trackingOutcome;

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
            <Badge variant="outline">{b.attendanceMode || b.deliveryMode || 'OFFLINE'}</Badge>
            <Badge variant={outcomeBadgeVariant}>{outcomeLabel}</Badge>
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
              Note: {b.missReason}
            </div>
          )}

          {b.checkedInAt && (
            <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
              In: {new Date(b.checkedInAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              {b.checkedOutAt &&
                ` → Out: ${new Date(b.checkedOutAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} (${b.attendedMinutes || 0} mins)`}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
          {(b.trackingOutcome === 'UPCOMING' || b.trackingOutcome === 'IN_PROGRESS') && (
            <Link href={`/join/${b.joinToken}`} className="w-full sm:w-auto">
              <Button variant="primary" size="sm" className="w-full sm:w-auto justify-center">
                {b.attendanceMode === 'ONLINE' ? (
                  <Video className="h-3.5 w-3.5 mr-1" />
                ) : (
                  <Play className="h-3.5 w-3.5 mr-1" />
                )}
                {b.trackingOutcome === 'IN_PROGRESS'
                  ? 'Open Pass / Check Out'
                  : b.attendanceMode === 'ONLINE'
                  ? 'Enter Live Classroom'
                  : 'Open Check-In Pass'}
              </Button>
            </Link>
          )}
          {b.trackingOutcome !== 'UPCOMING' &&
            b.trackingOutcome !== 'IN_PROGRESS' &&
            b.trackingOutcome !== 'CANCELLED' && (
              <Link href={`/join/${b.joinToken}`}>
                <Button variant="outline" size="sm">
                  View Pass
                </Button>
              </Link>
            )}
          {b.liveRoomUrl && b.attendanceMode === 'ONLINE' && b.trackingOutcome === 'UPCOMING' && (
            <a
              href={b.liveRoomUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-stone-300 px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:text-stone-200 dark:hover:bg-stone-800"
            >
              Video Link <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="w-full py-1 sm:py-2 space-y-4 sm:space-y-6">
      {/* Student Header Card */}
      <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 via-white to-stone-50 p-4 sm:p-6 shadow-sm dark:border-emerald-900/50 dark:from-emerald-950/40 dark:via-stone-900 dark:to-stone-900">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="success">{studio.name}</Badge>
              <Badge variant="outline">{student.homeBranchName}</Badge>
            </div>
            <h1 className="text-xl sm:text-3xl font-bold tracking-tight text-stone-900 dark:text-stone-100">
              Namaste, {student.fullName}
            </h1>
            <p className="text-xs text-stone-600 dark:text-stone-400 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="inline-flex items-center gap-1">
                <Phone className="h-3.5 w-3.5 text-emerald-600" />
                {student.mobilePhone}
              </span>
              {student.email && <span className="truncate max-w-[220px] sm:max-w-none">• {student.email}</span>}
              <span>• Practice Consistency: {tracking.attendanceRate}%</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <Button
              variant="outline"
              size="sm"
              className="w-full sm:w-auto justify-center"
              onClick={() => setShowPinForm((v) => !v)}
            >
              <KeyRound className="h-3.5 w-3.5 mr-1.5" />
              {student.hasPortalPin ? 'Update PIN' : 'Set Login PIN'}
            </Button>
          </div>
        </div>

        {showPinForm && (
          <form
            onSubmit={handleSavePin}
            className="mt-4 flex flex-col sm:flex-row gap-2 rounded-lg border border-stone-200 bg-white p-3 dark:border-stone-800 dark:bg-stone-950"
          >
            <input
              type="password"
              required
              minLength={4}
              value={newPin}
              onChange={(e) => setNewPin(e.target.value)}
              placeholder="Enter new 4+ char PIN or password"
              className="flex-1 rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
            />
            <Button type="submit" size="sm" variant="primary" disabled={savingPin}>
              {savingPin ? 'Saving...' : 'Save PIN'}
            </Button>
          </form>
        )}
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

      {/* Streak, Wallet & Tracking Stats Grid */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
        <Card
          className="col-span-2 md:col-span-1 border-emerald-200 dark:border-emerald-900/60 cursor-pointer hover:border-emerald-400 transition-colors"
          onClick={() => navigateSection('wallet')}
        >
          <CardHeader className="p-3 sm:p-4 pb-1">
            <CardTitle className="text-[11px] sm:text-xs font-semibold uppercase text-emerald-700 dark:text-emerald-400 flex items-center justify-between gap-1.5">
              <span className="inline-flex items-center gap-1.5">
                <Wallet className="h-4 w-4 shrink-0" />
                Credits Wallet
              </span>
              <ArrowRight className="h-3.5 w-3.5" />
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3 sm:p-4 pt-1">
            <div className="text-2xl sm:text-3xl font-extrabold text-emerald-700 dark:text-emerald-400">
              {dashboard.wallet?.hasUnlimitedPass
                ? '∞'
                : dashboard.wallet?.totalAvailableCredits ?? 0}
            </div>
            <p className="text-[11px] sm:text-xs text-stone-500 mt-1">
              {dashboard.wallet?.hasUnlimitedPass
                ? 'Unlimited pass active'
                : `${dashboard.wallet?.activePassCount ?? 0} active pass(es)`}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="p-3 sm:p-4 pb-1">
            <CardTitle className="text-[11px] sm:text-xs font-semibold uppercase text-stone-500 flex items-center gap-1.5">
              <Flame className="h-4 w-4 text-amber-500 shrink-0" />
              Current Streak
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3 sm:p-4 pt-1">
            <div className="text-2xl sm:text-3xl font-extrabold text-amber-600 dark:text-amber-400">
              {tracking.currentStreak}
            </div>
            <p className="text-[11px] sm:text-xs text-stone-500 mt-1">Full classes in a row</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="p-3 sm:p-4 pb-1">
            <CardTitle className="text-[11px] sm:text-xs font-semibold uppercase text-stone-500 flex items-center gap-1.5">
              <Award className="h-4 w-4 text-emerald-600 shrink-0" />
              Best Streak
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3 sm:p-4 pt-1">
            <div className="text-2xl sm:text-3xl font-extrabold text-stone-900 dark:text-stone-100">
              {tracking.bestStreak}
            </div>
            <p className="text-[11px] sm:text-xs text-stone-500 mt-1">Personal record</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="p-3 sm:p-4 pb-1">
            <CardTitle className="text-[11px] sm:text-xs font-semibold uppercase text-stone-500 flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              Completed
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3 sm:p-4 pt-1">
            <div className="text-2xl sm:text-3xl font-extrabold text-emerald-700 dark:text-emerald-400">
              {tracking.attendedCount}
            </div>
            <p className="text-[11px] sm:text-xs text-stone-500 mt-1">
              {tracking.attendanceRate}% consistency {(tracking.inProgressCount ?? 0) > 0 ? `• ${tracking.inProgressCount} live` : ''}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="p-3 sm:p-4 pb-1">
            <CardTitle className="text-[11px] sm:text-xs font-semibold uppercase text-stone-500 flex items-center gap-1.5">
              <XCircle className="h-4 w-4 text-rose-600 shrink-0" />
              Missed / Partial
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3 sm:p-4 pt-1">
            <div className="text-2xl sm:text-3xl font-extrabold text-rose-700 dark:text-rose-400">
              {tracking.missedCount}
              {(tracking.leftEarlyCount ?? 0) > 0 && (
                <span className="text-xs sm:text-sm font-semibold ml-1 text-amber-600">
                  (+{tracking.leftEarlyCount} early)
                </span>
              )}
            </div>
            <p className="text-[11px] sm:text-xs text-stone-500 mt-1">No-show / partial</p>
          </CardContent>
        </Card>
      </div>

      {/* SECTION: OVERVIEW (Analytics Charts + Next Class Spotlight) */}
      <div key={activeSection} className="animate-section-enter">
      {activeSection === 'overview' && (
        <div className="space-y-6">
          <StudentAnalyticsCharts dashboard={dashboard} onNavigateSection={navigateSection} />

          {/* Next Up Class Spotlight */}
          <Card>
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base">Next Scheduled Class</CardTitle>
                  <CardDescription className="text-xs">
                    Quick pass &amp; live room access for your immediate session
                  </CardDescription>
                </div>
                <button
                  type="button"
                  onClick={() => navigateSection('classes')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-400 cursor-pointer"
                >
                  All Upcoming ({dashboard.upcomingBookings.length}) <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {dashboard.upcomingBookings.length === 0 ? (
                <div className="py-6 text-center space-y-2">
                  <p className="text-sm text-stone-600 dark:text-stone-400">
                    No upcoming classes booked yet.
                  </p>
                  <Button size="sm" variant="primary" onClick={() => navigateSection('book')}>
                    Browse &amp; Book Online / Offline Classes
                  </Button>
                </div>
              ) : (
                dashboard.upcomingBookings.slice(0, 2).map(renderBookingRow)
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* SECTION: CREDITS WALLET */}
      {activeSection === 'wallet' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100">
                My Credits Wallet &amp; Passes
              </h2>
              <p className="text-xs text-stone-500">
                1 class booking reserves 1 credit. Cancelled bookings refund credits straight back to your wallet.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="primary" onClick={() => navigateSection('pricing')}>
                <CreditCard className="h-3.5 w-3.5 mr-1.5" /> Buy Plan / Add Credits
              </Button>
              <Button size="sm" variant="outline" onClick={() => navigateSection('overview')}>
                <ArrowLeft className="h-3.5 w-3.5 mr-1" /> Overview
              </Button>
            </div>
          </div>

          {/* Wallet Balance Summary Hero */}
          <div className="rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-600 to-teal-700 p-5 sm:p-6 text-white shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-100">
                  <Wallet className="h-4 w-4" /> Available Class Credits
                </div>
                <div className="text-3xl sm:text-4xl font-extrabold">
                  {dashboard.wallet?.hasUnlimitedPass
                    ? '∞ Unlimited'
                    : `${dashboard.wallet?.totalAvailableCredits ?? 0} Credits`}
                </div>
                <p className="text-xs text-emerald-100">
                  {dashboard.wallet?.nextExpiryDate
                    ? `Next pass expires on ${new Date(dashboard.wallet.nextExpiryDate).toLocaleDateString()}`
                    : 'No active pass yet — buy a studio plan to unlock class bookings.'}
                </p>
              </div>
              <div className="grid grid-cols-3 gap-3 sm:gap-5 rounded-xl bg-white/10 p-3 sm:p-4 text-center backdrop-blur-sm">
                <div>
                  <div className="text-lg sm:text-xl font-bold">{dashboard.wallet?.totalAllocatedCredits ?? 0}</div>
                  <div className="text-[10px] uppercase text-emerald-100">Purchased</div>
                </div>
                <div>
                  <div className="text-lg sm:text-xl font-bold">{dashboard.wallet?.totalUsedCredits ?? 0}</div>
                  <div className="text-[10px] uppercase text-emerald-100">Used / Booked</div>
                </div>
                <div>
                  <div className="text-lg sm:text-xl font-bold">{dashboard.wallet?.activePassCount ?? 0}</div>
                  <div className="text-[10px] uppercase text-emerald-100">Active Passes</div>
                </div>
              </div>
            </div>
          </div>

          {/* Active & Past Membership Passes */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Ticket className="h-4 w-4 text-emerald-600" />
                My Membership Passes ({dashboard.memberships.length})
              </CardTitle>
            </CardHeader>
            <CardContent>
              {dashboard.memberships.length === 0 ? (
                <div className="py-6 text-center space-y-2">
                  <p className="text-xs text-stone-500">You don&apos;t have any active membership passes yet.</p>
                  <Button size="sm" variant="primary" onClick={() => navigateSection('pricing')}>
                    Browse Studio Plans &amp; Buy
                  </Button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {dashboard.memberships.map((m) => {
                    const total = m.totalCredits ?? 0;
                    const rem = m.remainingCredits ?? 0;
                    const pct = total > 0 ? Math.round((rem / total) * 100) : 100;
                    return (
                      <div
                        key={m.id}
                        className="rounded-xl border border-stone-200 p-4 text-xs space-y-2.5 dark:border-stone-800"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-sm text-stone-900 dark:text-stone-100">
                            {m.planName}
                          </span>
                          <Badge variant={m.status === 'ACTIVE' ? 'success' : 'outline'}>
                            {m.status}
                          </Badge>
                        </div>
                        <div className="text-stone-500">
                          {new Date(m.startDate).toLocaleDateString()} →{' '}
                          {new Date(m.expiryDate).toLocaleDateString()} •{' '}
                          {m.planType === 'TIME_UNLIMITED'
                            ? 'Unlimited Classes'
                            : `${rem} / ${total} credits remaining`}
                        </div>
                        {m.planType !== 'TIME_UNLIMITED' && (
                          <div className="h-2 w-full rounded-full bg-stone-100 dark:bg-stone-800 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-emerald-500 transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Credit Transaction Ledger */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Credit Wallet Transaction History</CardTitle>
              <CardDescription className="text-xs">
                Every credit purchase, class booking deduction, and cancellation refund
              </CardDescription>
            </CardHeader>
            <CardContent>
              {!dashboard.wallet?.ledger || dashboard.wallet.ledger.length === 0 ? (
                <p className="text-xs text-stone-500 py-4 text-center">
                  No credit transactions yet. Buy a Class Pack to load credits into your wallet.
                </p>
              ) : (
                <div className="divide-y divide-stone-100 dark:divide-stone-800">
                  {dashboard.wallet.ledger.map((tx) => {
                    const isPositive = tx.creditsDelta >= 0;
                    return (
                      <div
                        key={tx.id}
                        className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-start gap-3">
                          <div
                            className={`mt-0.5 flex h-7 w-7 items-center justify-center rounded-full shrink-0 ${
                              isPositive
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400'
                                : 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-400'
                            }`}
                          >
                            {isPositive ? (
                              <ArrowDownLeft className="h-4 w-4" />
                            ) : (
                              <ArrowUpRight className="h-4 w-4" />
                            )}
                          </div>
                          <div>
                            <div className="font-semibold text-stone-900 dark:text-stone-100">
                              {tx.reason || tx.entryType.replace('_', ' ')}
                            </div>
                            <div className="text-[11px] text-stone-500">
                              {tx.planName} • {new Date(tx.createdAt).toLocaleString()}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-3 pl-10 sm:pl-0">
                          <span
                            className={`font-extrabold text-sm ${
                              isPositive
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            {isPositive ? `+${tx.creditsDelta}` : tx.creditsDelta} Credit
                          </span>
                          <Badge variant="outline">Bal: {tx.balanceAfter}</Badge>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* SECTION: MY CLASSES (Upcoming & Active + Passes) */}
      {activeSection === 'classes' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100">
                My Upcoming &amp; Active Classes ({dashboard.upcomingBookings.length})
              </h2>
              <p className="text-xs text-stone-500">
                Enter your live Online classroom or open your Studio Check-In / Check-Out pass.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="primary" onClick={() => navigateSection('book')}>
                <PlusCircle className="h-3.5 w-3.5 mr-1.5" /> Book New Class
              </Button>
              <Button size="sm" variant="outline" onClick={() => navigateSection('overview')}>
                <ArrowLeft className="h-3.5 w-3.5 mr-1" /> Overview
              </Button>
            </div>
          </div>

          <div className="space-y-3">
            {dashboard.upcomingBookings.length === 0 ? (
              <Card>
                <CardContent className="py-10 text-center space-y-2">
                  <p className="text-sm text-stone-600 dark:text-stone-400">
                    No upcoming classes booked yet.
                  </p>
                  <Button size="sm" variant="primary" onClick={() => navigateSection('book')}>
                    Browse &amp; Book Online or Offline Classes
                  </Button>
                </CardContent>
              </Card>
            ) : (
              dashboard.upcomingBookings.map(renderBookingRow)
            )}
          </div>

          {dashboard.memberships.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <Ticket className="h-4 w-4 text-emerald-600" />
                  My Active Passes &amp; Memberships
                </CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {dashboard.memberships.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-lg border border-stone-200 p-3 text-xs dark:border-stone-800"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-stone-900 dark:text-stone-100">{m.planName}</span>
                      <Badge variant={m.status === 'ACTIVE' ? 'success' : 'outline'}>{m.status}</Badge>
                    </div>
                    {m.batchName && (
                      <div className="mt-1 font-medium text-emerald-700 dark:text-emerald-400">
                        Course: {m.batchName} {m.autoEnrollClasses ? '• Auto-Enrolled ✓' : ''}
                      </div>
                    )}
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
      )}

      {/* SECTION: BOOK CLASS (Online / Offline / Hybrid Schedule) */}
      {activeSection === 'book' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100">
                Book Online / Offline Class ({dashboard.availableSessions.length})
              </h2>
              <p className="text-xs text-stone-500">
                Choose Studio Offline mat check-in or Live Online video classroom sessions.
              </p>
            </div>
            <Button size="sm" variant="outline" onClick={() => navigateSection('overview')}>
              <ArrowLeft className="h-3.5 w-3.5 mr-1" /> Overview
            </Button>
          </div>

          {/* Wallet Credit Eligibility Banner inside Book Class */}
          {dashboard.wallet?.hasUnlimitedPass ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-2 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
              <span>
                <strong>∞ Unlimited Pass Active</strong> — You can book any upcoming scheduled session.
              </span>
              <button
                type="button"
                onClick={() => navigateSection('wallet')}
                className="font-semibold underline cursor-pointer"
              >
                View Wallet →
              </button>
            </div>
          ) : (dashboard.wallet?.totalAvailableCredits ?? 0) > 0 ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-2 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
              <span>
                🎟️ <strong>{dashboard.wallet?.totalAvailableCredits} Class Credit(s)</strong> in Wallet — 1 credit is deducted on booking (auto-refunded if you cancel).
              </span>
              <button
                type="button"
                onClick={() => navigateSection('wallet')}
                className="font-semibold underline cursor-pointer"
              >
                Open Credits Wallet →
              </button>
            </div>
          ) : (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              <span>
                ⚠️ <strong>0 Credits in Wallet</strong> — Buy a membership plan or class pack first to unlock class bookings.
              </span>
              <Button size="sm" variant="primary" onClick={() => navigateSection('pricing')}>
                Buy Plan Now →
              </Button>
            </div>
          )}

          {dashboard.availableSessions.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-stone-500">
                No upcoming classes scheduled for the next 7 days.
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {dashboard.availableSessions.map((s) => {
                const isFull = s.bookedCount >= s.capacity;
                const dMode = s.deliveryMode || 'OFFLINE';
                return (
                  <Card key={s.id}>
                    <CardContent className="p-4 flex flex-col justify-between gap-3 h-full">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-sm text-stone-900 dark:text-stone-100">
                            {s.className}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <Badge variant={dMode === 'ONLINE' ? 'success' : 'outline'}>
                              {dMode}
                            </Badge>
                            {s.dropInPrice !== null && s.dropInPrice !== undefined && (
                              <Badge variant="default">
                                ₹{s.dropInPrice.toLocaleString('en-IN')}
                              </Badge>
                            )}
                          </div>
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
                          })}{' '}
                          –{' '}
                          {new Date(s.endTimestamp).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </div>
                        <div className="text-[11px] text-stone-500">
                          {s.instructorName} • {s.roomName} ({s.bookedCount}/{s.capacity} booked)
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-stone-100 dark:border-stone-800">
                        {s.alreadyBooked ? (
                          <Badge variant="success">Booked ✓</Badge>
                        ) : isFull ? (
                          <Badge variant="outline">Session Full</Badge>
                        ) : dMode === 'HYBRID' ? (
                          <>
                            <Button
                              size="sm"
                              variant="primary"
                              disabled={bookingSessionId === s.id}
                              onClick={() => handleBookSession(s.id, 'ONLINE')}
                            >
                              <Video className="h-3.5 w-3.5 mr-1" />
                              Book Online
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={bookingSessionId === s.id}
                              onClick={() => handleBookSession(s.id, 'OFFLINE')}
                            >
                              Book Offline
                            </Button>
                          </>
                        ) : (
                          <Button
                            size="sm"
                            variant="primary"
                            disabled={bookingSessionId === s.id}
                            onClick={() =>
                              handleBookSession(s.id, dMode === 'ONLINE' ? 'ONLINE' : 'OFFLINE')
                            }
                          >
                            <PlusCircle className="h-3.5 w-3.5 mr-1" />
                            {bookingSessionId === s.id
                              ? 'Booking...'
                              : dMode === 'ONLINE'
                              ? 'Book Online Class'
                              : 'Book Studio Class'}
                          </Button>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SECTION: HISTORY & STREAK LOG */}
      {activeSection === 'history' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100">
                Attendance History &amp; Streak Log
              </h2>
              <p className="text-xs text-stone-500">
                Track completed classes, check-in/out minutes, early exits, and missed sessions.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {(['all', 'attempted', 'missed'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setHistoryFilter(f)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                    historyFilter === f
                      ? 'bg-emerald-600 text-white'
                      : 'bg-stone-100 text-stone-700 hover:bg-stone-200 dark:bg-stone-800 dark:text-stone-300'
                  }`}
                >
                  {f === 'all'
                    ? `All (${dashboard.allBookings.length})`
                    : f === 'attempted'
                    ? `Attended (${dashboard.attemptedBookings.length})`
                    : `Missed (${dashboard.missedBookings.length})`}
                </button>
              ))}
              <Button size="sm" variant="outline" onClick={() => navigateSection('overview')}>
                <ArrowLeft className="h-3.5 w-3.5 mr-1" /> Overview
              </Button>
            </div>
          </div>

          <div className="space-y-3">
            {historyFilter === 'all' &&
              (dashboard.allBookings.length === 0 ? (
                <Card>
                  <CardContent className="py-10 text-center text-sm text-stone-500">
                    No booking history yet.
                  </CardContent>
                </Card>
              ) : (
                dashboard.allBookings.map(renderBookingRow)
              ))}
            {historyFilter === 'attempted' &&
              (dashboard.attemptedBookings.length === 0 ? (
                <Card>
                  <CardContent className="py-10 text-center text-sm text-stone-500">
                    No completed classes recorded yet. Attend and check out after a scheduled class!
                  </CardContent>
                </Card>
              ) : (
                dashboard.attemptedBookings.map(renderBookingRow)
              ))}
            {historyFilter === 'missed' &&
              (dashboard.missedBookings.length === 0 ? (
                <Card>
                  <CardContent className="py-10 text-center text-sm text-emerald-700 dark:text-emerald-400 font-medium">
                    Zero missed classes! Keep your streak going 🔥
                  </CardContent>
                </Card>
              ) : (
                dashboard.missedBookings.map(renderBookingRow)
              ))}
          </div>
        </div>
      )}

      {/* SECTION: PLANS & STUDIO PRICING */}
      {activeSection === 'pricing' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100">
                Studio Membership Plans &amp; Pricing ({dashboard.availablePlans?.length ?? 0})
              </h2>
              <p className="text-xs text-stone-500">
                Prices set by your studio owner — buy directly to add credits to your wallet, or generate a studio challan.
              </p>
            </div>
            <Button size="sm" variant="outline" onClick={() => navigateSection('overview')}>
              <ArrowLeft className="h-3.5 w-3.5 mr-1" /> Overview
            </Button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {!dashboard.availablePlans || dashboard.availablePlans.length === 0 ? (
              <Card className="md:col-span-3">
                <CardContent className="py-10 text-center text-sm text-stone-500">
                  No studio membership plans configured yet. Ask the studio owner to publish plans.
                </CardContent>
              </Card>
            ) : (
              dashboard.availablePlans.map((plan) => {
                const isCoursePkg = plan.planType === 'COURSE_PACKAGE';
                return (
                <Card key={plan.id} className={`overflow-hidden ${isCoursePkg ? 'border-emerald-300 dark:border-emerald-800/70' : ''}`}>
                  {plan.imageUrl ? (
                    <div className="relative h-40 w-full overflow-hidden border-b border-stone-200 dark:border-stone-800">
                      <img
                        src={plan.imageUrl}
                        alt={plan.name}
                        className="h-full w-full object-cover"
                      />
                      {(plan.yogaStyle || plan.classTypeName) && (
                        <span className="absolute bottom-2.5 left-3 inline-flex items-center gap-1 rounded-full bg-black/70 px-2.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-xs">
                          <Sparkles className="h-3 w-3 text-emerald-300" />
                          {plan.yogaStyle || plan.classTypeName}
                        </span>
                      )}
                    </div>
                  ) : (
                    <div className="flex h-16 items-center justify-between border-b border-stone-200 bg-gradient-to-r from-emerald-50 via-stone-50 to-amber-50 px-4 dark:border-stone-800 dark:from-emerald-950/50 dark:via-stone-900 dark:to-stone-900">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                        <Sparkles className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        {plan.yogaStyle || plan.classTypeName || 'Yoga Package'}
                      </span>
                      {plan.courseLevel && (
                        <Badge variant="outline" className="text-[10px]">
                          {plan.courseLevel.replace('_', ' ')}
                        </Badge>
                      )}
                    </div>
                  )}
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant={isCoursePkg ? 'success' : 'outline'}>
                        {isCoursePkg ? 'Monthly Course Package' : plan.planType.replace('_', ' ')}
                      </Badge>
                      <span className="text-lg font-extrabold text-emerald-700 dark:text-emerald-400">
                        ₹{plan.price.toLocaleString('en-IN')}
                        <span className="text-[11px] font-normal text-stone-500">/{plan.validityDays}d</span>
                      </span>
                    </div>
                    <CardTitle className="text-base mt-2">{plan.name}</CardTitle>
                    {(plan.yogaStyle || plan.instructorName) && (
                      <p className="text-[11px] font-medium text-stone-500 dark:text-stone-400">
                        {plan.yogaStyle ? `Yoga Type: ${plan.yogaStyle}` : ''}
                        {plan.yogaStyle && plan.instructorName ? ' • ' : ''}
                        {plan.instructorName ? `Teacher: ${plan.instructorName}` : ''}
                      </p>
                    )}
                    {plan.description && (
                      <CardDescription className="text-xs">{plan.description}</CardDescription>
                    )}
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {plan.includedYogaTopics && plan.includedYogaTopics.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[10px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
                          Included Yoga &amp; Practices
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {plan.includedYogaTopics.map((topic) => (
                            <span
                              key={topic}
                              className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-300"
                            >
                              {topic}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                    {isCoursePkg && (
                      <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-2.5 text-xs space-y-1 dark:border-emerald-800/60 dark:bg-emerald-950/35">
                        <div className="font-semibold text-emerald-900 dark:text-emerald-200">
                          Course: {plan.batchName || 'Included Batch'}
                        </div>
                        {plan.batchScheduleLabel && (
                          <div className="text-[11px] text-emerald-700 dark:text-emerald-300">
                            {plan.batchScheduleLabel}
                          </div>
                        )}
                        <div className="text-[11px] text-emerald-800 dark:text-emerald-300">
                          ✓ All classes auto-enrolled on payment (no manual booking needed)
                        </div>
                      </div>
                    )}
                    <div className="text-xs text-stone-600 dark:text-stone-400 space-y-1">
                      <div>Validity: {plan.validityDays} days</div>
                      <div>
                        Access:{' '}
                        {isCoursePkg
                          ? 'Full course classes included'
                          : plan.creditCount !== null
                          ? `${plan.creditCount} sessions`
                          : 'Unlimited studio access'}
                      </div>
                      {plan.taxRatePercent > 0 && <div>GST: {plan.taxRatePercent}%</div>}
                    </div>
                    <Button
                      size="sm"
                      variant="primary"
                      className="w-full"
                      disabled={requestingPlanId === plan.id}
                      onClick={() => {
                        setBuyPaymentMode('UPI');
                        setBuyUtrReference('');
                        setCheckoutPlan(plan);
                      }}
                    >
                      {isCoursePkg ? 'View Details & Join Monthly Course' : 'Buy Plan & Activate'}
                    </Button>
                  </CardContent>
                </Card>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* SECTION: FEES, PENDING DUES & RECEIPTS */}
      {activeSection === 'fees' && dashboard.feesSummary && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100">
                Fees, Pending Dues &amp; Receipts
              </h2>
              <p className="text-xs text-stone-500">
                Total Billed: ₹{dashboard.feesSummary.totalBilled.toLocaleString('en-IN')} • Paid: ₹
                {dashboard.feesSummary.totalPaid.toLocaleString('en-IN')} • Pending Due: ₹
                {dashboard.feesSummary.pendingDue.toLocaleString('en-IN')}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="primary" onClick={() => navigateSection('pricing')}>
                Browse Plans
              </Button>
              <Button size="sm" variant="outline" onClick={() => navigateSection('overview')}>
                <ArrowLeft className="h-3.5 w-3.5 mr-1" /> Overview
              </Button>
            </div>
          </div>

          <Card>
            <CardContent className="pt-6 space-y-4">
              {dashboard.feesSummary.invoices.length === 0 && dashboard.feesSummary.payments.length === 0 ? (
                <p className="text-xs text-stone-500 py-4 text-center">No fee challans or payment receipts on record.</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <div className="text-xs font-semibold uppercase text-stone-500">Fee Challans / Invoices</div>
                    {dashboard.feesSummary.invoices.length === 0 ? (
                      <p className="text-xs text-stone-400">No invoices</p>
                    ) : (
                      dashboard.feesSummary.invoices.map((inv) => (
                        <div
                          key={inv.id}
                          className="flex items-center justify-between rounded-lg border border-stone-200 p-2.5 text-xs dark:border-stone-800"
                        >
                          <div>
                            <div className="font-semibold text-stone-900 dark:text-stone-100">
                              {inv.invoiceNumber}
                            </div>
                            <div className="text-stone-500">
                              Total ₹{inv.totalAmount.toLocaleString('en-IN')} • Paid ₹
                              {inv.amountPaid.toLocaleString('en-IN')}
                            </div>
                          </div>
                          <Badge variant={inv.balanceDue > 0 ? 'destructive' : 'success'}>
                            {inv.balanceDue > 0
                              ? `Due ₹${inv.balanceDue.toLocaleString('en-IN')}`
                              : 'Paid ✓'}
                          </Badge>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="space-y-2">
                    <div className="text-xs font-semibold uppercase text-stone-500">Payment Receipts</div>
                    {dashboard.feesSummary.payments.length === 0 ? (
                      <p className="text-xs text-stone-400">No payments recorded yet</p>
                    ) : (
                      dashboard.feesSummary.payments.map((pay) => (
                        <div
                          key={pay.id}
                          className="flex items-center justify-between rounded-lg border border-stone-200 p-2.5 text-xs dark:border-stone-800"
                        >
                          <div>
                            <div className="font-semibold text-stone-900 dark:text-stone-100">
                              {pay.receiptNumber}
                            </div>
                            <div className="text-stone-500">
                              {new Date(pay.paidAt).toLocaleDateString()} • {pay.paymentMode}
                            </div>
                          </div>
                          <span className="font-bold text-emerald-700 dark:text-emerald-400">
                            ₹{pay.amount.toLocaleString('en-IN')}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
      </div>
      {/* BUY PLAN CHECKOUT MODAL */}
      {checkoutPlan && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setCheckoutPlan(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[1px]"
        >
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-stone-200 bg-white p-5 sm:p-6 shadow-2xl space-y-4 dark:border-stone-800 dark:bg-stone-900">
            {checkoutPlan.imageUrl && (
              <div className="relative h-44 w-full overflow-hidden rounded-xl border border-stone-200 dark:border-stone-800">
                <img
                  src={checkoutPlan.imageUrl}
                  alt={checkoutPlan.name}
                  className="h-full w-full object-cover"
                />
              </div>
            )}
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant={checkoutPlan.planType === 'COURSE_PACKAGE' ? 'success' : 'outline'}>
                    {checkoutPlan.planType === 'COURSE_PACKAGE'
                      ? 'Monthly Course Package'
                      : checkoutPlan.planType.replace('_', ' ')}
                  </Badge>
                  {(checkoutPlan.yogaStyle || checkoutPlan.classTypeName) && (
                    <Badge variant="outline">
                      {checkoutPlan.yogaStyle || checkoutPlan.classTypeName}
                    </Badge>
                  )}
                </div>
                <h3 className="mt-1.5 text-lg font-bold text-stone-900 dark:text-stone-100">
                  {checkoutPlan.planType === 'COURSE_PACKAGE' ? `Join ${checkoutPlan.name}` : `Buy ${checkoutPlan.name}`}
                </h3>
                <p className="text-xs text-stone-500">
                  Validity: {checkoutPlan.validityDays} days •{' '}
                  {checkoutPlan.planType === 'COURSE_PACKAGE'
                    ? `Course: ${checkoutPlan.batchName || 'Included Batch'}`
                    : checkoutPlan.creditCount !== null
                    ? `${checkoutPlan.creditCount} Class Credits`
                    : 'Unlimited Classes'}
                  {checkoutPlan.instructorName ? ` • Teacher: ${checkoutPlan.instructorName}` : ''}
                </p>
                {checkoutPlan.batchScheduleLabel && (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400 mt-0.5 font-medium">
                    Schedule: {checkoutPlan.batchScheduleLabel}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setCheckoutPlan(null)}
                className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700 dark:hover:bg-stone-800 cursor-pointer"
                aria-label="Close Checkout"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {checkoutPlan.description && (
              <p className="text-xs text-stone-600 dark:text-stone-300">
                {checkoutPlan.description}
              </p>
            )}

            {checkoutPlan.includedYogaTopics && checkoutPlan.includedYogaTopics.length > 0 && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 space-y-2 dark:border-emerald-800/60 dark:bg-emerald-950/35">
                <div className="text-[11px] font-bold uppercase tracking-wide text-emerald-900 dark:text-emerald-200">
                  What&apos;s Included in This Package:
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {checkoutPlan.includedYogaTopics.map((topic) => (
                    <span
                      key={topic}
                      className="inline-flex items-center rounded-full border border-emerald-300 bg-white px-2.5 py-0.5 text-xs font-medium text-emerald-900 dark:border-emerald-700 dark:bg-stone-900 dark:text-emerald-200"
                    >
                      ✓ {topic}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Price Breakdown */}
            <div className="rounded-xl border border-stone-200 bg-stone-50 p-3.5 text-xs space-y-1.5 dark:border-stone-800 dark:bg-stone-950/60">
              <div className="flex justify-between text-stone-600 dark:text-stone-400">
                <span>Package Base Price</span>
                <span>₹{checkoutPlan.price.toLocaleString('en-IN')}</span>
              </div>
              {checkoutPlan.taxRatePercent > 0 && (
                <div className="flex justify-between text-stone-500">
                  <span>GST ({checkoutPlan.taxRatePercent}% if studio GST active)</span>
                  <span>
                    Up to ₹
                    {Math.round(
                      (checkoutPlan.price * checkoutPlan.taxRatePercent) / 100
                    ).toLocaleString('en-IN')}
                  </span>
                </div>
              )}
              <div className="border-t border-stone-200 dark:border-stone-800 pt-1.5 flex justify-between font-bold text-sm text-stone-900 dark:text-stone-100">
                <span>
                  {checkoutPlan.planType === 'COURSE_PACKAGE'
                    ? 'Auto-Enrollment on Pay'
                    : 'Credits Added Immediately on Pay'}
                </span>
                <span className="text-emerald-600 dark:text-emerald-400">
                  {checkoutPlan.planType === 'COURSE_PACKAGE'
                    ? 'All Course Classes ✓'
                    : checkoutPlan.creditCount !== null
                    ? `+${checkoutPlan.creditCount} Credits`
                    : '∞ Unlimited'}
                </span>
              </div>
            </div>

            {/* Instant Payment Mode */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">
                Pay Now Mode
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(['UPI', 'CARD', 'ONLINE'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setBuyPaymentMode(m)}
                    className={`rounded-lg border py-2 text-xs font-semibold cursor-pointer ${
                      buyPaymentMode === m
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'border-stone-200 text-stone-600 dark:border-stone-700 dark:text-stone-300'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                UPI / Payment Reference (Optional)
              </label>
              <input
                type="text"
                value={buyUtrReference}
                onChange={(e) => setBuyUtrReference(e.target.value)}
                placeholder="e.g. UTR4128901234 (optional)"
                className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
              />
            </div>

            <div className="space-y-2 pt-2">
              <Button
                variant="primary"
                className="w-full"
                disabled={buyingPlan}
                onClick={() => handleBuyPlanSubmit(true)}
              >
                {buyingPlan
                  ? 'Activating...'
                  : checkoutPlan.planType === 'COURSE_PACKAGE'
                  ? `Pay Now via ${buyPaymentMode} & Auto-Join Course`
                  : `Pay Now via ${buyPaymentMode} & Activate Credits`}
              </Button>
              <Button
                variant="outline"
                className="w-full"
                disabled={buyingPlan}
                onClick={() => handleBuyPlanSubmit(false)}
              >
                Generate Challan (Pay Cash / UPI at Studio)
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
