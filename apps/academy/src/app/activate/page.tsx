'use client';

import { signInStorage } from '../../lib/owner-view';
import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { getApiClient } from '@yogaos/api-client';
import { saveJourney } from '../../lib/journey';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Button } from '@yogaos/ui';

function ActivateForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [token, setToken] = useState(searchParams.get('token') || '');
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (token.trim().length < 16) {
      setError('Please enter a valid activation link or token.');
      return;
    }
    if (pin.trim().length < 4) {
      setError('Choose a PIN or password with at least 4 characters.');
      return;
    }
    if (pin !== confirmPin) {
      setError('PIN / password confirmation does not match.');
      return;
    }

    setBusy(true);
    try {
      const res = await getApiClient().completeStudentActivation({
        token: token.trim(),
        pinOrPassword: pin.trim(),
      });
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
      router.replace(`/${journey}`);
    } catch (err: any) {
      setError(
        err?.message || 'This activation link is invalid, expired, or has already been used.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-md py-12 px-4">
      <Card>
        <CardHeader>
          <p className="text-xs font-semibold uppercase tracking-widest text-emerald-600">
            Student Portal
          </p>
          <CardTitle className="text-2xl mt-1">Activate your login</CardTitle>
          <CardDescription className="text-xs">
            Set your private Portal PIN to access your batches, class calendar, and attendance.
            Your studio cannot see your PIN.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form method="post" onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200"
              >
                {error}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                Activation Token
              </label>
              <input
                type="text"
                required
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="Paste your activation token"
                className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm font-mono dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                Choose Portal PIN or Password
              </label>
              <input
                type="password"
                required
                minLength={4}
                maxLength={64}
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="Minimum 4 characters"
                className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                Confirm PIN or Password
              </label>
              <input
                type="password"
                required
                minLength={4}
                maxLength={64}
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value)}
                placeholder="Re-enter your PIN"
                className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
              />
            </div>

            <Button type="submit" variant="primary" className="w-full" disabled={busy}>
              {busy ? 'Activating…' : 'Set PIN & Open Student Dashboard'}
            </Button>

            <div className="text-center text-xs text-stone-500">
              Already activated?{' '}
              <Link
                href="/login?mode=student&method=mobile"
                className="font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
              >
                Sign in with Mobile &amp; PIN
              </Link>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

export default function StudentActivatePage() {
  return (
    <Suspense
      fallback={
        <div className="py-12 text-center text-sm text-stone-500">Loading activation form…</div>
      }
    >
      <ActivateForm />
    </Suspense>
  );
}
