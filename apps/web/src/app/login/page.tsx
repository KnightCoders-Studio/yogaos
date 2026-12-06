'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../context/auth-context';
import { getApiClient } from '@yogaos/api-client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Button } from '@yogaos/ui';

export default function LoginPage() {
  const router = useRouter();
  const { login } = useAuth();
  const [loginMode, setLoginMode] = useState<'staff' | 'student'>('staff');

  // Staff Email/Password State
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Student Mobile OTP State
  const [mobilePhone, setMobilePhone] = useState('');
  const [studioSlug, setStudioSlug] = useState('');
  const [studioChoices, setStudioChoices] = useState<
    Array<{ slug: string; name: string; studentName: string }>
  >([]);
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);
  const [studentInfoMsg, setStudentInfoMsg] = useState<string | null>(null);

  const handleStaffSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      await login(email, password);
      router.push('/dashboard');
    } catch (err: any) {
      setError(err?.message || 'Login failed. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  const handleRequestStudentOtp = async (e: React.FormEvent, chosenSlug?: string) => {
    e.preventDefault();
    setError(null);
    setStudentInfoMsg(null);
    setLoading(true);
    try {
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
      setStudentInfoMsg(`OTP sent for ${res.studentName} (${res.studioName}).`);
    } catch (err: any) {
      setError(err?.message || 'Could not find a registered student with this mobile number.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyStudentOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const client = getApiClient();
      const res = await client.verifyStudentOtp({
        mobilePhone: mobilePhone.trim(),
        otp: otpCode.trim(),
        studioSlug: studioSlug || undefined,
      });
      localStorage.setItem('yogaos_student_token', res.token);
      localStorage.setItem(
        'yogaos_student_profile',
        JSON.stringify({
          fullName: res.student.fullName,
          studioName: res.studio.name,
        })
      );
      window.dispatchEvent(new Event('yogaos-student-auth-changed'));
      router.push('/portal');
    } catch (err: any) {
      setError(err?.message || 'Invalid or expired OTP.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-[70vh] items-center justify-center">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-3">
          <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-stone-100 p-1 dark:bg-stone-800">
            <button
              type="button"
              onClick={() => {
                setLoginMode('staff');
                setError(null);
                setStudentInfoMsg(null);
              }}
              className={`rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                loginMode === 'staff'
                  ? 'bg-white text-stone-900 shadow-sm dark:bg-stone-900 dark:text-stone-100'
                  : 'text-stone-600 dark:text-stone-400'
              }`}
            >
              Studio &amp; Teacher
            </button>
            <button
              type="button"
              onClick={() => {
                setLoginMode('student');
                setError(null);
                setStudentInfoMsg(null);
              }}
              className={`rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                loginMode === 'student'
                  ? 'bg-white text-stone-900 shadow-sm dark:bg-stone-900 dark:text-stone-100'
                  : 'text-stone-600 dark:text-stone-400'
              }`}
            >
              Student (Mobile OTP)
            </button>
          </div>

          <div>
            <CardTitle>
              {loginMode === 'staff' ? 'Sign In to YogaOS' : 'Student Portal Sign In'}
            </CardTitle>
            <CardDescription className="mt-1">
              {loginMode === 'staff'
                ? 'Enter your email and password to access your studio workspace.'
                : 'Sign in with your registered mobile number (email is optional) to view your streak, classes, and join links.'}
            </CardDescription>
          </div>
        </CardHeader>

        <CardContent>
          {error && (
            <div className="mb-4 rounded bg-red-50 p-3 text-sm font-medium text-red-800 border border-red-200 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">
              {error}
            </div>
          )}

          {studentInfoMsg && (
            <div className="mb-4 rounded bg-emerald-50 p-3 text-xs font-medium text-emerald-800 border border-emerald-200 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300">
              {studentInfoMsg}
            </div>
          )}

          {loginMode === 'staff' ? (
            <form onSubmit={handleStaffSubmit} className="space-y-4">
              <div className="space-y-1">
                <label className="text-xs font-medium text-stone-700 dark:text-stone-300">
                  Email Address
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="teacher@studio.in"
                  className="w-full rounded border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-emerald-500 focus:outline-none dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-stone-700 dark:text-stone-300">
                    Password
                  </label>
                  <Link href="/forgot-password" className="text-xs text-emerald-700 hover:underline dark:text-emerald-400">
                    Forgot password?
                  </Link>
                </div>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-emerald-500 focus:outline-none dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                />
              </div>

              <Button variant="primary" type="submit" className="w-full" disabled={loading}>
                {loading ? 'Authenticating...' : 'Sign In'}
              </Button>

              <p className="text-center text-xs text-stone-500 mt-4">
                Don't have an account?{' '}
                <Link href="/register" className="text-emerald-700 font-medium hover:underline dark:text-emerald-400">
                  Register as Studio Owner or Teacher
                </Link>
              </p>
            </form>
          ) : !otpSent ? (
            <form onSubmit={(e) => handleRequestStudentOtp(e)} className="space-y-4">
              <div className="space-y-1">
                <label className="text-xs font-medium text-stone-700 dark:text-stone-300">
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
                  className="w-full rounded border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-emerald-500 focus:outline-none dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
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
                        handleRequestStudentOtp(e as any, s.slug);
                      }}
                      className="w-full rounded border border-stone-200 bg-stone-50 px-3 py-2 text-left text-xs hover:border-emerald-500 dark:border-stone-700 dark:bg-stone-900 cursor-pointer"
                    >
                      <div className="font-semibold text-stone-900 dark:text-stone-100">{s.name}</div>
                      <div className="text-stone-500 dark:text-stone-400">Student: {s.studentName}</div>
                    </button>
                  ))}
                </div>
              )}

              <Button variant="primary" type="submit" className="w-full" disabled={loading}>
                {loading ? 'Sending OTP...' : 'Send Login OTP'}
              </Button>

              <p className="text-center text-xs text-stone-500 mt-3">
                Have a class join token instead?{' '}
                <Link href="/portal" className="text-emerald-700 font-medium hover:underline dark:text-emerald-400">
                  Open Student Portal with Token
                </Link>
              </p>
            </form>
          ) : (
            <form onSubmit={handleVerifyStudentOtp} className="space-y-4">
              {devOtpHint && (
                <div className="rounded border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                  Dev OTP Code: <span className="font-mono font-bold text-sm">{devOtpHint}</span>
                </div>
              )}

              <div className="space-y-1">
                <label className="text-xs font-medium text-stone-700 dark:text-stone-300">
                  Enter 6-Digit OTP *
                </label>
                <input
                  type="text"
                  required
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  placeholder="123456"
                  className="w-full rounded border border-stone-300 bg-white px-3 py-2 text-center font-mono text-base tracking-widest text-stone-900 focus:border-emerald-500 focus:outline-none dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                />
              </div>

              <Button variant="primary" type="submit" className="w-full" disabled={loading}>
                {loading ? 'Verifying...' : 'Verify & Open Student Dashboard'}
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
                Use a different mobile number
              </button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
