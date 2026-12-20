'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../context/auth-context';
import { getApiClient } from '@yogaos/api-client';
import {type Journey,readJourney,saveJourney,safeApplication,journeyPath} from '../../lib/journey';
import {instituteRequest} from '../../lib/institute-api';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Button } from '@yogaos/ui';

export default function LoginPage() {
  const router = useRouter();
  const { login, logout, user } = useAuth();
  const [journey,setJourney]=useState<Journey>('student');
  useEffect(()=>{const j=readJourney();setJourney(j);if(j==='student'&&new URLSearchParams(window.location.search).get('method')==='mobile')setLoginMode('student')},[]);
  const [loginMode, setLoginMode] = useState<'staff' | 'student'>('staff');
  const [studentMethod, setStudentMethod] = useState<'otp' | 'pin'>('otp');

  // Staff / Teacher Email & Password State
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Student Mobile State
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

  const handleStaffSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const oldStudent=localStorage.getItem('yogaos_student_token');
      if(oldStudent)await getApiClient().logoutStudentPortal(oldStudent).catch(()=>{});
      if(user)await logout();
      localStorage.removeItem('yogaos_student_token');
      localStorage.removeItem('yogaos_student_profile');
      window.dispatchEvent(new Event('yogaos-student-auth-changed'));
      await login(email, password,journey);
      saveJourney(journey);
      const next=safeApplication(new URLSearchParams(window.location.search).get('next'));
      if(next){router.replace(next);return;}
      // Open the existing student portal automatically when the confirmed enrollment is unambiguous.
      if(journey!=='careers'){
        try{
          const token=localStorage.getItem('yogaos_academy_token');
          const mine=await instituteRequest<{courses:Array<{id:string;status:string;offering:{course:{kind:string}}}>}>('/academy/admissions/mine',token);
          const confirmed=mine.courses.filter(a=>a.status==='CONFIRMED'&&(journey==='training'?a.offering.course.kind==='YTTC':a.offering.course.kind!=='YTTC'));
          if(confirmed.length===1){
            const res=await instituteRequest<{token:string}>(`/academy/admissions/course/${confirmed[0].id}/portal`,token,null,'POST');
            localStorage.setItem('yogaos_student_token',res.token);
            window.dispatchEvent(new Event('yogaos-student-auth-changed'));
            
          }
        }catch{/* The journey dashboard offers a retry and shows admission status. */}
      }
      router.replace(journeyPath(journey));
    } catch (err: any) {
      setError(err?.message || 'Login failed. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  const persistStudentAndRedirect = async (res: {
    token: string;
    student: { fullName: string };
    studio: { name: string };
  }) => {
    if(user) await logout();
    saveJourney('student');
    localStorage.setItem('yogaos_student_token', res.token);
    localStorage.setItem(
      'yogaos_student_profile',
      JSON.stringify({
        fullName: res.student.fullName,
        studioName: res.studio.name,
      })
    );
    window.dispatchEvent(new Event('yogaos-student-auth-changed'));
    router.push('/student');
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
      await persistStudentAndRedirect(res);
    } catch (err: any) {
      setError(err?.message || 'Invalid or expired OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleStudentPinLogin = async (e: React.FormEvent, chosenSlug?: string) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const client = getApiClient();
      const res = await client.loginStudentWithPin({
        mobilePhone: mobilePhone.trim(),
        pinOrPassword: studentPin,
        studioSlug: chosenSlug || studioSlug || undefined,
      });
      if (res.requiresStudioSelection && res.studios) {
        setStudioChoices(res.studios);
        return;
      }
      if (res.token && res.student && res.studio) {
        await persistStudentAndRedirect({
          token: res.token,
          student: res.student,
          studio: res.studio,
        });
      }
    } catch (err: any) {
      setError(err?.message || 'Invalid mobile number or PIN/password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-[70vh] items-center justify-center">
      <Card className="w-full max-w-lg">
        <CardHeader className="space-y-3">
          <p className="text-xs font-semibold uppercase tracking-widest text-emerald-600">Choose your journey</p>
          <div className="grid grid-cols-3 gap-2">{([['student','Student'],['training','YTTC training'],['careers','Teacher career']] as const).map(([j,label])=><button key={j} type="button" onClick={()=>{setJourney(j);setLoginMode('staff');setError(null)}} className={`rounded-xl border px-2 py-3 text-xs font-semibold ${journey===j?'border-emerald-600 bg-emerald-700 text-white':'dark:border-stone-700'}`}>{label}</button>)}</div>
          <div className={`${journey==='student'?'grid':'hidden'} grid-cols-2 gap-1.5 rounded-lg bg-stone-100 p-1 dark:bg-stone-800`}>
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
              Email & password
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
              Mobile / PIN
            </button>
          </div>

          <div>
            <CardTitle>
              {journey==='training'?'YTTC trainee sign in':journey==='careers'?'Teacher career sign in':loginMode==='staff'?'Student sign in':'Student mobile sign in'}
            </CardTitle>
            <CardDescription className="mt-1">
              {loginMode === 'staff'
                ? 'Sign in to explore courses, track applications and continue learning.'
                : 'Sign in using your registered mobile number (OTP or PIN) — email is optional.'}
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
                Don&apos;t have an account?{' '}
                <Link href={`/register?mode=${journey}${typeof window!=='undefined'&&safeApplication(new URLSearchParams(window.location.search).get('next'))?'&next='+encodeURIComponent(safeApplication(new URLSearchParams(window.location.search).get('next'))!):''}`} className="text-emerald-700 font-medium hover:underline dark:text-emerald-400">
                  Create an Email & password
                </Link>
              </p>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="flex gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setStudentMethod('otp');
                    setError(null);
                  }}
                  className={`flex-1 rounded border py-1.5 font-semibold cursor-pointer ${
                    studentMethod === 'otp'
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                      : 'border-stone-200 text-stone-600 dark:border-stone-700 dark:text-stone-400'
                  }`}
                >
                  Mobile OTP
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStudentMethod('pin');
                    setOtpSent(false);
                    setError(null);
                  }}
                  className={`flex-1 rounded border py-1.5 font-semibold cursor-pointer ${
                    studentMethod === 'pin'
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                      : 'border-stone-200 text-stone-600 dark:border-stone-700 dark:text-stone-400'
                  }`}
                >
                  Mobile + PIN / Password
                </button>
              </div>

              {studentMethod === 'pin' ? (
                <form onSubmit={(e) => handleStudentPinLogin(e)} className="space-y-4">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-stone-700 dark:text-stone-300">
                      Registered Mobile Number *
                    </label>
                    <input inputMode="tel" maxLength={32} pattern="\+?[0-9 \(\)\.\-]{8,32}" title="Enter a valid phone number: 8–15 digits, optional + country code"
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
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-stone-700 dark:text-stone-300">
                      Portal PIN / Password *
                    </label>
                    <input
                      type="password"
                      required
                      value={studentPin}
                      onChange={(e) => setStudentPin(e.target.value)}
                      placeholder="••••"
                      className="w-full rounded border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-emerald-500 focus:outline-none dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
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
                            handleStudentPinLogin(e as any, s.slug);
                          }}
                          className="w-full rounded border border-stone-200 bg-stone-50 px-3 py-2 text-left text-xs hover:border-emerald-500 dark:border-stone-700 dark:bg-stone-900 cursor-pointer"
                        >
                          <div className="font-semibold">{s.name}</div>
                          <div className="text-stone-500">{s.studentName}</div>
                        </button>
                      ))}
                    </div>
                  )}

                  <Button variant="primary" type="submit" className="w-full" disabled={loading}>
                    {loading ? 'Signing In...' : 'Sign In with PIN'}
                  </Button>
                </form>
              ) : !otpSent ? (
                <form onSubmit={(e) => handleRequestStudentOtp(e)} className="space-y-4">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-stone-700 dark:text-stone-300">
                      Registered Mobile Number *
                    </label>
                    <input inputMode="tel" maxLength={32} pattern="\+?[0-9 \(\)\.\-]{8,32}" title="Enter a valid phone number: 8–15 digits, optional + country code"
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

              <p className="text-center text-xs text-stone-500 mt-3">
                Class passes open the specific class, not your account.{' '}
                <Link href="/portal" className="text-emerald-700 font-medium hover:underline dark:text-emerald-400">
                  Open Student Portal
                </Link>
              </p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
