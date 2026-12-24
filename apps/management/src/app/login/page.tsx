'use client';

import React, { Suspense, useEffect, useRef, useState, FormEvent } from 'react';
import { LoginStatus, useLoginNavigation } from '@yogaos/ui';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { getApiClient } from '@yogaos/api-client';
import type {
  UnifiedAuthenticatedResult,
  UnifiedWorkspaceChoice,
} from '@yogaos/contracts';
import { useAuth } from '../../context/auth-context';
import { cardStyle, inputStyle, buttonStyle } from '../../lib/institute-api';

function isSafePath(path: string | undefined): string {
  if (path && path.startsWith('/') && !path.startsWith('//') && !path.includes('\\')) {
    return path;
  }
  return '/dashboard';
}

function getAcademyOrigin(): string {
  if (process.env.NEXT_PUBLIC_ACADEMY_URL) return process.env.NEXT_PUBLIC_ACADEMY_URL;
  if (typeof window !== 'undefined') {
    return window.location.origin.replace(':3001', ':3000');
  }
  return 'http://localhost:3000';
}

function ManagementUnifiedLoginForm() {
  const { refreshProfile, user, activeRole, logout } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { navigating, startTransition, handoff } = useLoginNavigation();
  const handledHandoff = useRef<string | null>(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [exchanging, setExchanging] = useState(() => !!searchParams.get('handoff'));
  const [selectionToken, setSelectionToken] = useState<string | null>(null);
  const [choices, setChoices] = useState<UnifiedWorkspaceChoice[]>([]);
  const busy = submitting || exchanging || navigating;

  const applyAuthenticatedResult = async (res: UnifiedAuthenticatedResult) => {
    if (res.requiresHandoff && res.handoffCode) {
      const origin = res.app === 'ACADEMY' ? getAcademyOrigin() : window.location.origin;
      handoff(`${origin}/login?handoff=${encodeURIComponent(res.handoffCode)}`);
      return;
    }

    if (res.portal === 'MANAGEMENT' && res.token) {
      localStorage.setItem('yogaos_management_token', res.token);
      if (res.activeTenantId) {
        localStorage.setItem('yogaos_management_tenant_id', res.activeTenantId);
      } else {
        localStorage.removeItem('yogaos_management_tenant_id');
      }
      await refreshProfile();
      startTransition(() => router.replace(isSafePath(res.targetPath)));
      return;
    }

    setError('Unable to complete sign-in for this destination.');
  };

  useEffect(() => {
    const handoffCode = searchParams.get('handoff');
    if (!handoffCode || handledHandoff.current === handoffCode) return;
    handledHandoff.current = handoffCode;

    // Strip handoff param from URL immediately so it cannot linger in history/referrers
    const cleanUrl = window.location.pathname;
    window.history.replaceState({}, '', cleanUrl);

    setExchanging(true);
    setError('');
    getApiClient()
      .exchangeAuthHandoff({ handoffCode, expectedApp: 'MANAGEMENT' })
      .then((res: UnifiedAuthenticatedResult) => applyAuthenticatedResult(res))
      .catch((err: any) => {
        setError(err?.message || 'Sign-in handoff expired or already used. Please sign in again.');
      })
      .finally(() => setExchanging(false));
  }, [searchParams]);

  async function submitCredentials(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await getApiClient().unifiedLogin({
        email: email.trim(),
        password,
        currentApp: 'MANAGEMENT',
      });
      if (res.status === 'SELECTION_REQUIRED') {
        setSelectionToken(res.selectionToken);
        setChoices(res.choices);
        return;
      }
      await applyAuthenticatedResult(res);
    } catch (err: any) {
      setError(err?.message || 'Invalid email or password');
    } finally {
      setSubmitting(false);
    }
  }

  async function pickWorkspace(choiceId: string) {
    if (!selectionToken || busy) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await getApiClient().selectUnifiedWorkspace({
        selectionToken,
        choiceId,
        currentApp: 'MANAGEMENT',
      });
      await applyAuthenticatedResult(res);
    } catch (err: any) {
      setSelectionToken(null);
      setChoices([]);
      setError(err?.message || 'Selection expired. Please sign in again.');
    } finally {
      setSubmitting(false);
    }
  }

  const content = selectionToken && choices.length > 0 ? (
      <div className={`${cardStyle} mx-auto mt-12 max-w-md space-y-4`}>
        <p className="text-xs font-semibold uppercase tracking-widest text-emerald-600">
          Choose Workspace
        </p>
        <h1 className="text-2xl font-semibold">Where would you like to go?</h1>
        <p className="text-xs text-stone-500">
          Your credentials match multiple authorized workspaces. Select one to continue.
        </p>
        {error && (
          <p role="alert" className="text-xs text-red-600">
            {error}
          </p>
        )}
        <div className="space-y-2">
          {choices.map((c) => (
            <button
              key={c.choiceId}
              type="button"
              disabled={busy}
              onClick={() => void pickWorkspace(c.choiceId)}
              className="w-full rounded-xl border border-stone-200 bg-white px-4 py-3 text-left transition-colors hover:border-emerald-600 hover:bg-emerald-50/40 dark:border-stone-700 dark:bg-stone-900 dark:hover:border-emerald-500 cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-sm text-stone-900 dark:text-stone-100">
                  {c.organizationName}
                </span>
                <span className="rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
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
          disabled={busy}
          className="text-xs text-stone-500 underline cursor-pointer"
          onClick={() => {
            setSelectionToken(null);
            setChoices([]);
            setError('');
          }}
        >
          ← Use a different account
        </button>
      </div>
  ) : (
    <form method="post" className={`${cardStyle} mx-auto mt-10 max-w-md space-y-4 rounded-3xl shadow-md animate-section-enter`} onSubmit={submitCredentials}>
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-700 dark:text-emerald-400">
        YogaOS Sign In
      </p>
      <h1 className="font-serif text-3xl font-semibold tracking-tight">Sign in</h1>
      <p className="text-sm text-stone-500">
        Enter your email and password. We&apos;ll automatically open your authorized dashboard.
      </p>

      {user && !busy && (
        <div className="rounded-lg border border-stone-200 bg-stone-50 p-3 text-xs space-y-2 dark:border-stone-700 dark:bg-stone-900">
          <p>
            Currently signed in as <strong>{user.fullName}</strong> ({activeRole || 'Member'}).
          </p>
          <div className="flex flex-wrap gap-2">
            <Link href={activeRole === 'INSTRUCTOR' || activeRole === 'THERAPIST' ? '/instructor' : activeRole === 'ACCOUNTANT' ? '/billing/invoices' : '/dashboard'} className="font-semibold text-emerald-700 underline">
              Continue to Dashboard
            </Link>
            <button type="button" onClick={() => void logout()} className="text-stone-600 underline cursor-pointer">
              Sign out &amp; switch account
            </button>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}
      <label className="block text-sm">
        Email
        <input
          name="email"
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={inputStyle}
        />
      </label>
      <label className="block text-sm">
        Password
        <input
          name="password"
          type="password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={inputStyle}
        />
      </label>
      <button disabled={busy} className={`${buttonStyle} w-full`}>
        {busy ? 'Signing in…' : 'Sign in'}
      </button>
      <div className="flex justify-between text-sm">
        <Link href="/forgot-password">Forgot password?</Link>
        <Link href="/register">Create institute</Link>
      </div>
    </form>
  );

  return (
    <>
      <LoginStatus pending={busy} opening={exchanging || navigating || !!selectionToken} />
      {content}
    </>
  );
}

export default function Login() {
  return (
    <Suspense
      fallback={
        <div className={`${cardStyle} mx-auto mt-12 max-w-md text-center text-sm text-stone-500`}>
          Loading sign in…
        </div>
      }
    >
      <ManagementUnifiedLoginForm />
    </Suspense>
  );
}
