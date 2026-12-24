'use client';

import { signInStorage } from '../../lib/owner-view';
import React, { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '../../context/auth-context';
import { getApiClient } from '@yogaos/api-client';
import type {
  UnifiedAuthenticatedResult,
  UnifiedWorkspaceChoice,
} from '@yogaos/contracts';
import { saveJourney, safeApplication } from '../../lib/journey';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Button, LoginStatus, useLoginNavigation } from '@yogaos/ui';

function isSafePath(path: string | undefined): string {
  if (path && path.startsWith('/') && !path.startsWith('//') && !path.includes('\\')) {
    return path;
  }
  return '/student';
}

function getManagementOrigin(): string {
  if (process.env.NEXT_PUBLIC_MANAGEMENT_URL) return process.env.NEXT_PUBLIC_MANAGEMENT_URL;
  if (typeof window !== 'undefined') {
    return window.location.origin.replace(':3000', ':3001');
  }
  return 'http://localhost:3001';
}

function AcademyUnifiedLoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, logout, refreshProfile } = useAuth();
  const { navigating, startTransition, handoff } = useLoginNavigation();
  const handledHandoff = useRef<string | null>(null);

  const [loginMode, setLoginMode] = useState<'email' | 'mobile'>('email');
  const [studentMethod, setStudentMethod] = useState<'pin' | 'otp'>('pin');

  // Unified Email + Password State
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<'sign-in' | 'request-otp' | null>(null);
  const [exchanging, setExchanging] = useState(() => !!searchParams.get('handoff'));
  const signingIn = pending === 'sign-in' || exchanging || navigating;
  const loading = signingIn || pending === 'request-otp';

  // Multi-workspace selection state
  const [selectionToken, setSelectionToken] = useState<string | null>(null);
  const [choices, setChoices] = useState<UnifiedWorkspaceChoice[]>([]);

  // Secondary Mobile / OTP / PIN state
  const [mobilePhone, setMobilePhone] = useState('');
  const [studioSlug, setStudioSlug] = useState('');
  const [studioChoices, setStudioChoices] = useState<
    Array<{ slug: string; name: string; studentName: string }>
  >([]);
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [studentPin, setStudentPin] = useState('');
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);
  const [studentInfoMsg, setStudentInfoMsg] = useState<string | null>(null);

  useEffect(() => {
    if (searchParams.get('method') === 'mobile') {
      setLoginMode('mobile');
    }
  }, [searchParams]);

  const applyAuthenticatedResult = async (res: UnifiedAuthenticatedResult) => {
    if (res.requiresHandoff && res.handoffCode) {
      const origin = res.app === 'MANAGEMENT' ? getManagementOrigin() : window.location.origin;
      handoff(`${origin}/login?handoff=${encodeURIComponent(res.handoffCode)}`);
      return;
    }

    if (res.portal === 'STUDENT_PORTAL' && res.token && res.student && res.studio) {
      if (user) await logout();
      // A studio-enrolled YTTC trainee signs in with their PIN too: open the workspace the server chose.
      const studentJourney = res.academyJourney === 'training' ? 'training' : 'student';
      saveJourney(studentJourney);
      signInStorage.setItem('yogaos_student_token', res.token);
      signInStorage.setItem(
        'yogaos_student_profile',
        JSON.stringify({
          fullName: res.student.fullName,
          studioName: res.studio.name,
        })
      );
      window.dispatchEvent(new Event('yogaos-student-auth-changed'));
      startTransition(() => router.replace(safeApplication(searchParams.get('next')) ?? `/${studentJourney}`));
      return;
    }

    if (res.portal === 'ACADEMY' && res.token) {
      const oldStudent = signInStorage.getItem('yogaos_student_token');
      if (oldStudent) await getApiClient().logoutStudentPortal(oldStudent).catch(() => {});
      signInStorage.removeItem('yogaos_student_token');
      signInStorage.removeItem('yogaos_student_profile');
      window.dispatchEvent(new Event('yogaos-student-auth-changed'));

      signInStorage.setItem('yogaos_academy_token', res.token);
      if (res.academyJourney) saveJourney(res.academyJourney);
      await refreshProfile();

      const next = safeApplication(searchParams.get('next'));
      startTransition(() => router.replace(next || isSafePath(res.targetPath)));
      return;
    }

    setError('Unable to complete sign-in for this destination.');
  };

  useEffect(() => {
    const handoffCode = searchParams.get('handoff');
    if (!handoffCode || handledHandoff.current === handoffCode) return;
    handledHandoff.current = handoffCode;

    // Immediately strip one-time handoff code from URL
    window.history.replaceState({}, '', window.location.pathname);

    setExchanging(true);
    setError(null);
    getApiClient()
      .exchangeAuthHandoff({ handoffCode, expectedApp: 'ACADEMY' })
      .then((res: UnifiedAuthenticatedResult) => applyAuthenticatedResult(res))
      .catch((err: any) => {
        setError(err?.message || 'Sign-in handoff expired or already used. Please sign in again.');
      })
      .finally(() => setExchanging(false));
  }, [searchParams]);

  const handleUnifiedSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError(null);
    setPending('sign-in');
    try {
      const res = await getApiClient().unifiedLogin({
        email: email.trim(),
        password,
        currentApp: 'ACADEMY',
      });
      if (res.status === 'SELECTION_REQUIRED') {
        setSelectionToken(res.selectionToken);
        setChoices(res.choices);
        return;
      }
      await applyAuthenticatedResult(res);
    } catch (err: any) {
      setError(err?.message || 'Invalid email or password.');
    } finally {
      setPending(null);
    }
  };

  const handlePickWorkspace = async (choiceId: string) => {
    if (!selectionToken || loading) return;
    setPending('sign-in');
    setError(null);
    try {
      const res = await getApiClient().selectUnifiedWorkspace({
        selectionToken,
        choiceId,
        currentApp: 'ACADEMY',
      });
      await applyAuthenticatedResult(res);
    } catch (err: any) {
      setSelectionToken(null);
      setChoices([]);
      setError(err?.message || 'Selection expired. Please sign in again.');
    } finally {
      setPending(null);
    }
  };

  const persistStudentAndRedirect = async (res: {
    token: string;
    student: { fullName: string };
    studio: { name: string };
  }) => {
    if (user) await logout();
    // Ask the server which workspace this login belongs to (YTTC trainees get "training").
    const journey = await getApiClient().getStudentPortalDashboard(res.token).then(d => (d.academyJourney === 'training' ? 'training' : 'student')).catch(() => 'student' as const);
    saveJourney(journey);
    signInStorage.setItem('yogaos_student_token', res.token);
    signInStorage.setItem(
      'yogaos_student_profile',
      JSON.stringify({
        fullName: res.student.fullName,
        studioName: res.studio.name,
      })
    );
    window.dispatchEvent(new Event('yogaos-student-auth-changed'));
    startTransition(() => router.push(`/${journey}`));
  };

  const handleRequestStudentOtp = async (e: React.FormEvent, chosenSlug?: string) => {
    e.preventDefault();
    if (loading) return;
    setError(null);
    setStudentInfoMsg(null);
    setPending('request-otp');
    try {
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
      setStudentInfoMsg(`OTP sent for ${res.studentName} (${res.studioName}).`);
    } catch (err: any) {
      setError(err?.message || 'Could not find a registered student with this mobile number.');
    } finally {
      setPending(null);
    }
  };

  const handleVerifyStudentOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError(null);
    setPending('sign-in');
    try {
      const res = await getApiClient().verifyStudentOtp({
        mobilePhone: mobilePhone.trim(),
        studioSlug: studioSlug || undefined,
        otp: otpCode.trim(),
      });
      await persistStudentAndRedirect(res);
    } catch (err: any) {
      setError(err?.message || 'Invalid or expired OTP code.');
    } finally {
      setPending(null);
    }
  };

  const handleStudentPinLogin = async (e: React.FormEvent, chosenSlug?: string) => {
    e.preventDefault();
    if (loading) return;
    setError(null);
    setPending('sign-in');
    try {
      const res = await getApiClient().loginStudentWithPin({
        mobilePhone: mobilePhone.trim(),
        studioSlug: chosenSlug || studioSlug || undefined,
        pinOrPassword: studentPin,
      });
      if (res.requiresStudioSelection && res.studios) {
        setStudioChoices(res.studios);
        return;
      }
      if (res.token && res.student && res.studio) {
        await persistStudentAndRedirect(res as any);
      }
    } catch (err: any) {
      setError(err?.message || 'Invalid mobile number or PIN.');
    } finally {
      setPending(null);
    }
  };

  const handleSwitchAccount = async () => {
    const oldStudent = signInStorage.getItem('yogaos_student_token');
    if (oldStudent) {
      await getApiClient().logoutStudentPortal(oldStudent).catch(() => {});
      signInStorage.removeItem('yogaos_student_token');
      signInStorage.removeItem('yogaos_student_profile');
      window.dispatchEvent(new Event('yogaos-student-auth-changed'));
    }
    if (user) {
      await logout();
    }
  };

  return (
    <div className="mx-auto max-w-md py-10 px-4 animate-section-enter">
      <LoginStatus pending={signingIn} opening={exchanging || navigating || !!selectionToken} />
      <Card variant="elevated" className="rounded-3xl">
        <CardHeader className="space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-700 dark:text-emerald-400">
            YogaOS Sign In
          </p>
          <CardTitle className="font-serif text-2xl sm:text-3xl">
            {selectionToken
              ? 'Choose your workspace'
              : loginMode === 'mobile'
              ? 'Student mobile sign in'
              : 'Sign in'}
          </CardTitle>
          <CardDescription className="text-xs">
            {selectionToken
              ? 'Your credentials match multiple authorized workspaces. Pick one to continue.'
              : loginMode === 'mobile'
              ? 'Sign in with your registered mobile number and PIN or OTP.'
              : 'For students of our studio. Use the email or mobile number and password your studio gave you when you joined.'}
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          {user && !selectionToken && !loading && (
            <div className="rounded-lg border border-stone-200 bg-stone-50 p-3 text-xs space-y-2 dark:border-stone-700 dark:bg-stone-900">
              <p>
                Signed in as <strong>{user.fullName}</strong> (
                {user.academyJourney || 'Academy'}).
              </p>
              <div className="flex flex-wrap gap-3">
                <Link
                  href={`/${user.academyJourney || 'student'}`}
                  className="font-semibold text-emerald-700 underline"
                >
                  Continue to Dashboard
                </Link>
                <button
                  type="button"
                  onClick={() => void handleSwitchAccount()}
                  className="text-stone-600 underline cursor-pointer"
                >
                  Sign out &amp; switch account
                </button>
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200"
            >
              {error}
            </div>
          )}

          {studentInfoMsg && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
              {studentInfoMsg}
            </div>
          )}

          {selectionToken && choices.length > 0 ? (
            <div className="space-y-3">
              <div className="space-y-2">
                {choices.map((c) => (
                  <button
                    key={c.choiceId}
                    type="button"
                    disabled={loading}
                    onClick={() => void handlePickWorkspace(c.choiceId)}
                    className="w-full rounded-xl border border-stone-200 bg-white px-4 py-3 text-left transition-colors hover:border-emerald-600 hover:bg-emerald-50/40 dark:border-stone-700 dark:bg-stone-900 cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm text-stone-900 dark:text-stone-100">
                        {c.organizationName}
                      </span>
                      <span className="rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                        {c.role}
                      </span>
                    </div>
                    <p className="text-xs text-stone-500 mt-0.5">
                      {c.workspaceType === 'STAFF'
                        ? 'Management Console'
                        : c.workspaceType === 'STUDENT'
                        ? 'Student Dashboard'
                        : 'YogaOS Academy'}
                    </p>
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="text-xs text-stone-500 underline cursor-pointer"
                onClick={() => {
                  setSelectionToken(null);
                  setChoices([]);
                  setError(null);
                }}
              >
                ← Use a different account
              </button>
            </div>
          ) : loginMode === 'email' ? (
            <form method="post" onSubmit={handleUnifiedSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                  Email or mobile number
                </label>
                <input
                  type="text"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email or registered mobile"
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-900"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                  Password
                </label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-900"
                />
              </div>

              <Button type="submit" variant="primary" className="w-full" disabled={loading}>
                {loading ? 'Signing in…' : 'Sign in'}
              </Button>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500 pt-1">
                <Link href="/forgot-password" className="hover:underline">
                  Forgot password?
                </Link>
                <Link href="/#enquire" className="hover:underline">
                  New here? Send an enquiry
                </Link>
              </div>

              <div className="border-t border-stone-100 pt-3 flex flex-wrap items-center justify-between gap-2 text-xs dark:border-stone-800">
                <button
                  type="button"
                  onClick={() => {
                    setLoginMode('mobile');
                    setError(null);
                  }}
                  className="text-emerald-700 font-medium hover:underline cursor-pointer"
                >
                  Legacy student PIN / OTP →
                </button>
                <Link href="/activate" className="text-stone-500 hover:underline">
                  Activate student login
                </Link>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setStudentMethod('pin');
                    setOtpSent(false);
                    setError(null);
                  }}
                  className={`flex-1 rounded-lg border py-1.5 text-xs font-semibold cursor-pointer ${
                    studentMethod === 'pin'
                      ? 'border-emerald-600 bg-emerald-700 text-white'
                      : 'border-stone-300'
                  }`}
                >
                  Mobile + PIN
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStudentMethod('otp');
                    setError(null);
                  }}
                  className={`flex-1 rounded-lg border py-1.5 text-xs font-semibold cursor-pointer ${
                    studentMethod === 'otp'
                      ? 'border-emerald-600 bg-emerald-700 text-white'
                      : 'border-stone-300'
                  }`}
                >
                  Mobile + OTP
                </button>
              </div>

              {studioChoices.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-medium">Select your studio:</p>
                  {studioChoices.map((s) => (
                    <button
                      key={s.slug}
                      type="button"
                      onClick={(e) =>
                        studentMethod === 'pin'
                          ? void handleStudentPinLogin(e, s.slug)
                          : void handleRequestStudentOtp(e, s.slug)
                      }
                      className="w-full rounded-lg border border-stone-200 px-3 py-2 text-left text-xs hover:border-emerald-600 cursor-pointer"
                    >
                      {s.name}
                    </button>
                  ))}
                </div>
              )}

              {studentMethod === 'pin' ? (
                <form method="post" onSubmit={handleStudentPinLogin} className="space-y-4">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-stone-700 dark:text-stone-300">
                      Registered Mobile Number *
                    </label>
                    <input
                      inputMode="tel"
                      maxLength={32}
                      pattern="\+?[0-9 \(\)\.\-]{8,32}"
                      title="Enter a valid phone number: 8–15 digits, optional + country code"
                      type="tel"
                      required
                      value={mobilePhone}
                      onChange={(e) => setMobilePhone(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium">Portal PIN / Password</label>
                    <input
                      type="password"
                      required
                      value={studentPin}
                      onChange={(e) => setStudentPin(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <Button type="submit" variant="primary" className="w-full" disabled={loading}>
                    {loading ? 'Signing in…' : 'Sign in with PIN'}
                  </Button>
                </form>
              ) : !otpSent ? (
                <form method="post" onSubmit={handleRequestStudentOtp} className="space-y-4">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-stone-700 dark:text-stone-300">
                      Registered Mobile Number *
                    </label>
                    <input
                      inputMode="tel"
                      maxLength={32}
                      pattern="\+?[0-9 \(\)\.\-]{8,32}"
                      title="Enter a valid phone number: 8–15 digits, optional + country code"
                      type="tel"
                      required
                      value={mobilePhone}
                      onChange={(e) => setMobilePhone(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <Button type="submit" variant="primary" className="w-full" disabled={loading}>
                    {loading ? 'Sending OTP…' : 'Send OTP'}
                  </Button>
                </form>
              ) : (
                <form method="post" onSubmit={handleVerifyStudentOtp} className="space-y-3">
                  {devOtpHint && (
                    <div className="rounded border border-amber-300 bg-amber-50 p-2 text-xs">
                      Local Dev OTP: <strong>{devOtpHint}</strong>
                    </div>
                  )}
                  <div>
                    <label className="block text-xs font-medium">Enter OTP</label>
                    <input
                      type="text"
                      required
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <Button type="submit" variant="primary" className="w-full" disabled={loading}>
                    {loading ? 'Verifying…' : 'Verify OTP'}
                  </Button>
                </form>
              )}

              <button
                type="button"
                onClick={() => {
                  setLoginMode('email');
                  setError(null);
                  setStudioChoices([]);
                }}
                className="text-xs text-emerald-700 font-medium hover:underline cursor-pointer"
              >
                ← Back to main sign in
              </button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-md py-16 text-center text-sm text-stone-500">
          Loading sign in…
        </div>
      }
    >
      <AcademyUnifiedLoginContent />
    </Suspense>
  );
}
