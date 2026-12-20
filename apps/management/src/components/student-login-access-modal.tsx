'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { getApiClient } from '@yogaos/api-client';
import type {
  StudentActivationActionResponse,
  StudentLoginAccessSummary,
} from '@yogaos/contracts';
import { Badge, Button } from '@yogaos/ui';
import { AlertCircle, CheckCircle2, Copy, KeyRound, Loader2, Shield, X } from 'lucide-react';

interface StudentLoginAccessModalProps {
  studentId: string;
  studentName: string;
  onClose: () => void;
  onStatusChanged?: () => void;
}

const STATUS_BADGE: Record<
  string,
  { label: string; variant: 'success' | 'default' | 'outline' }
> = {
  ACTIVE: { label: 'Active', variant: 'success' },
  ACTIVATION_PENDING: { label: 'Activation Pending', variant: 'default' },
  NOT_ACTIVATED: { label: 'Not Activated', variant: 'outline' },
};

export function StudentLoginAccessModal({
  studentId,
  studentName,
  onClose,
  onStatusChanged,
}: StudentLoginAccessModalProps) {
  const client = getApiClient();
  const [summary, setSummary] = useState<StudentLoginAccessSummary | null>(null);
  const [actionResult, setActionResult] = useState<StudentActivationActionResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'ACTIVATE' | 'PIN_RESET' | 'TEST_LOGIN' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [testEmail, setTestEmail] = useState('');
  const [testLoginResult, setTestLoginResult] = useState<{
    email: string;
    testPassword: string;
    message: string;
  } | null>(null);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await client.getStudentLoginAccess(studentId);
      setSummary(data);
      setTestEmail((prev) => prev || data.email || '');
    } catch (err: any) {
      setError(err?.message || 'Failed to load student login access status.');
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const handleAction = async (purpose: 'ACTIVATE' | 'PIN_RESET') => {
    if (busy) return;
    setBusy(purpose);
    setError(null);
    setActionResult(null);
    setCopied(false);
    try {
      const res =
        purpose === 'PIN_RESET'
          ? await client.initiateStudentPinReset(studentId)
          : await client.startStudentActivation(studentId);
      setActionResult(res);
      await loadSummary();
      onStatusChanged?.();
    } catch (err: any) {
      setError(err?.message || 'Action failed.');
    } finally {
      setBusy(null);
    }
  };

  const handleEnableTestLogin = async () => {
    if (busy) return;
    setBusy('TEST_LOGIN');
    setError(null);
    setTestLoginResult(null);
    try {
      const emailToSend = testEmail.trim() || summary?.email || undefined;
      const res = await client.provisionLocalTestStudentLogin(
        studentId,
        emailToSend ? { email: emailToSend } : undefined
      );
      setTestLoginResult({
        email: res.email,
        testPassword: res.testPassword,
        message: res.message,
      });
      await loadSummary();
      onStatusChanged?.();
    } catch (err: any) {
      setError(err?.message || 'Unable to enable local test login.');
    } finally {
      setBusy(null);
    }
  };

  const devOrigin =
    typeof window !== 'undefined'
      ? process.env.NEXT_PUBLIC_ACADEMY_URL ||
        window.location.origin.replace(':3001', ':3000')
      : 'http://localhost:3000';
  const devActivationUrl = actionResult?.devActivationPath
    ? `${devOrigin}${actionResult.devActivationPath}`
    : null;

  const copyLink = async () => {
    if (!devActivationUrl) return;
    try {
      await navigator.clipboard.writeText(devActivationUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be blocked in some contexts
    }
  };

  const statusMeta = STATUS_BADGE[summary?.status ?? 'NOT_ACTIVATED'] ?? STATUS_BADGE.NOT_ACTIVATED;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="login-access-title"
    >
      <div className="w-full max-w-md rounded-xl border border-stone-200 bg-white p-5 shadow-2xl space-y-4 dark:border-stone-800 dark:bg-stone-900">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2
              id="login-access-title"
              className="text-base font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2"
            >
              <KeyRound className="h-4 w-4 text-emerald-600" />
              Manage Login Access
            </h2>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">{studentName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700 cursor-pointer dark:hover:bg-stone-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200"
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {loading ? (
          <div className="py-8 text-center text-xs text-stone-500">
            Loading login access status...
          </div>
        ) : summary ? (
          <div className="space-y-3 text-xs">
            <div className="rounded-lg border border-stone-200 bg-stone-50/70 p-3 space-y-2 dark:border-stone-800 dark:bg-stone-950/60">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-stone-600 dark:text-stone-400">
                  Login Access Status
                </span>
                <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-stone-500">Mobile</span>
                <span className="font-medium text-stone-800 dark:text-stone-200">
                  {summary.mobilePhone || '—'}
                </span>
              </div>
              {summary.email && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-stone-500">Email</span>
                  <span className="font-medium text-stone-800 dark:text-stone-200 truncate">
                    {summary.email}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="text-stone-500">Auth Method</span>
                <span className="font-medium text-stone-800 dark:text-stone-200">
                  {summary.hasAcademyAccount
                    ? 'Academy Account'
                    : summary.hasPortalPin
                    ? 'Portal PIN configured'
                    : 'No credentials yet'}
                </span>
              </div>
              {summary.pendingActivationExpiresAt && (
                <div className="flex items-center justify-between gap-2 text-[11px] text-stone-500">
                  <span>Pending ({summary.pendingActivationPurpose})</span>
                  <span>
                    Expires {new Date(summary.pendingActivationExpiresAt).toLocaleString()}
                  </span>
                </div>
              )}
            </div>

            {summary.hasAcademyAccount ? (
              <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sky-900 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-200">
                This student signs in with their linked Academy account. Password resets are handled
                from the Academy sign-in page.
              </div>
            ) : (
              <>
                <div className="flex items-start gap-2 rounded-lg border border-stone-200 p-2.5 text-[11px] text-stone-600 dark:border-stone-800 dark:text-stone-400">
                  <Shield className="h-3.5 w-3.5 mt-0.5 shrink-0 text-emerald-600" />
                  <span>
                    Owner cannot view or choose the student&apos;s PIN. Activation uses a
                    single-use, hashed, 24-hour link so the student sets their own PIN securely.
                  </span>
                </div>

                {actionResult && (
                  <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
                    <div className="flex items-center gap-1.5 font-semibold">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                      <span>
                        {actionResult.deliveryStatus === 'DELIVERY_NOT_CONFIGURED'
                          ? 'DELIVERY_NOT_CONFIGURED'
                          : 'Activation Ready (Local Dev)'}
                      </span>
                    </div>
                    <p className="text-[11px] opacity-90">{actionResult.message}</p>
                    {devActivationUrl && (
                      <div className="space-y-1.5 pt-1">
                        <p className="text-[10px] font-semibold uppercase tracking-wide">
                          Local Dev Activation Link (localhost only)
                        </p>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            readOnly
                            value={devActivationUrl}
                            className="flex-1 rounded border border-amber-300 bg-white px-2 py-1 text-[11px] font-mono text-stone-800 dark:border-amber-700 dark:bg-stone-900 dark:text-stone-100"
                          />
                          <Button type="button" size="sm" variant="outline" onClick={() => void copyLink()}>
                            <Copy className="h-3.5 w-3.5" />
                            {copied ? 'Copied' : ''}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    className="flex-1"
                    disabled={busy !== null}
                    onClick={() => void handleAction('ACTIVATE')}
                  >
                    {busy === 'ACTIVATE' && <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />}
                    {summary.status === 'ACTIVATION_PENDING'
                      ? 'Resend Activation'
                      : 'Start Activation'}
                  </Button>
                  {summary.hasPortalPin && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="flex-1"
                      disabled={busy !== null}
                      onClick={() => void handleAction('PIN_RESET')}
                    >
                      {busy === 'PIN_RESET' && (
                        <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                      )}
                      Reset Portal PIN
                    </Button>
                  )}
                </div>

                {/* Local Development Only: Quick Email + Password Test Login */}
                <div className="rounded-lg border border-dashed border-emerald-300 bg-emerald-50/50 p-3 space-y-2 dark:border-emerald-800 dark:bg-emerald-950/30">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-emerald-900 dark:text-emerald-200">
                      Local Dev Test Login (Email + Password)
                    </span>
                    <Badge variant="outline" className="text-[9px]">
                      Dev Only
                    </Badge>
                  </div>
                  {!summary.email && (
                    <div>
                      <label className="block text-[10px] font-medium text-stone-700 dark:text-stone-300">
                        Student Login Email
                      </label>
                      <input
                        type="email"
                        value={testEmail}
                        onChange={(e) => setTestEmail(e.target.value)}
                        placeholder="student@example.com"
                        className="mt-1 w-full rounded border border-stone-300 bg-white px-2.5 py-1.5 text-xs dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
                      />
                    </div>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="w-full h-8 text-xs border-emerald-600 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-600 dark:text-emerald-200"
                    disabled={busy !== null}
                    onClick={() => void handleEnableTestLogin()}
                  >
                    {busy === 'TEST_LOGIN' && (
                      <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                    )}
                    {summary.hasPortalPin ? 'Reset Test Password' : 'Enable Test Login'}
                  </Button>
                  {testLoginResult && (
                    <div className="rounded border border-emerald-300 bg-white p-2.5 text-[11px] space-y-1 dark:border-emerald-800 dark:bg-stone-900">
                      <p className="font-semibold text-emerald-800 dark:text-emerald-300">
                        {testLoginResult.message}
                      </p>
                      <div>
                        Email: <span className="font-mono font-semibold">{testLoginResult.email}</span>
                      </div>
                      <div>
                        Test Password:{' '}
                        <span className="font-mono font-semibold">{testLoginResult.testPassword}</span>
                      </div>
                      <a
                        href={`${devOrigin}/login?mode=student`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-block font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
                      >
                        Open Student Login →
                      </a>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        ) : null}

        <div className="flex justify-end border-t border-stone-100 pt-3 dark:border-stone-800">
          <Button type="button" size="sm" variant="outline" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}
