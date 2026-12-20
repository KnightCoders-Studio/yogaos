'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getApiClient } from '@yogaos/api-client';
import type { StudentLoginAccessSummary } from '@yogaos/contracts';
import { Badge, Button } from '@yogaos/ui';
import { Copy, KeyRound, X } from 'lucide-react';

interface StudentLoginAccessModalProps {
  studentId: string;
  studentName: string;
  onClose: () => void;
  onStatusChanged?: () => void;
}

export function StudentLoginAccessModal({
  studentId, studentName, onClose, onStatusChanged,
}: StudentLoginAccessModalProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [summary, setSummary] = useState<StudentLoginAccessSummary | null>(null);
  const [password, setPassword] = useState('');
  const [generated, setGenerated] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    let active = true;
    getApiClient().getStudentLoginAccess(studentId).then(data => {
      if (active) setSummary(data);
    }).catch(err => { if (active) setError(err.message || 'Unable to load login access.'); });
    return () => { active = false; };
  }, [studentId]);

  async function save(mode: 'manual' | 'generate') {
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    setGenerated(null);
    try {
      const result = await getApiClient().setOwnerStudentPassword(
        studentId, mode === 'generate' ? { mode } : { mode, password },
      );
      setPassword('');
      setGenerated(result.generatedPassword ?? null);
      setSummary(previous => previous && {
        ...previous, status: 'ACTIVE', hasPortalPin: true,
        passwordConfigured: true, ownerPasswordManaged: true, loginId: result.loginId,
      });
      setMessage('Password saved. Previous student sessions have been signed out.');
      onStatusChanged?.();
    } catch (err: any) {
      setError(err.message || 'Unable to save password.');
    } finally {
      setBusy(false);
    }
  }

  const configured = summary?.passwordConfigured ?? summary?.hasPortalPin ?? false;
  const valid = /^[0-9]{8}$/.test(password);

  return createPortal(
    <dialog ref={dialog} aria-labelledby="login-access-title"
      onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
      className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md max-h-[90vh] overflow-y-auto rounded-xl bg-white p-5 shadow-2xl backdrop:bg-black/50 dark:bg-stone-900 dark:text-stone-100">
      <div className="space-y-4">
        <header className="flex items-start justify-between gap-2">
          <div>
            <h2 id="login-access-title" className="flex items-center gap-2 text-base font-bold"><KeyRound size={16} /> Login Access</h2>
            <p className="mt-1 text-sm text-stone-500">{studentName}</p>
          </div>
          <button type="button" disabled={busy} onClick={onClose} aria-label="Close" className="rounded p-1"><X size={18}/></button>
        </header>
        {error && <p role="alert" className="rounded bg-rose-50 p-2 text-sm text-rose-700">{error}</p>}
        {!summary && !error && <p role="status" className="text-sm text-stone-500">Loading login access?</p>}
        {summary && <>
          <dl className="space-y-2 rounded-lg border border-stone-200 p-3 text-sm dark:border-stone-700">
            <div><dt className="text-xs text-stone-500">Login ID</dt><dd className="break-all font-medium">{summary.loginId || summary.email || summary.mobilePhone}</dd></div>
            <div className="flex items-center justify-between"><dt>Password status</dt><dd><Badge variant={configured ? 'success' : 'outline'}>{configured ? 'Configured' : 'Not Configured'}</Badge></dd></div>
          </dl>
          {summary.canManagePassword ? <>
            {configured && !summary.ownerPasswordManaged && <p className="text-xs text-stone-500">This student has a previous login credential. Reset it to an 8-digit studio password.</p>}
            <form onSubmit={event => { event.preventDefault(); if (valid) void save('manual'); }} className="space-y-3">
              <label className="block text-sm font-medium" htmlFor="student-password">{configured ? 'New password' : 'Set password'}</label>
              <input id="student-password" type="password" autoComplete="new-password" inputMode="numeric" pattern="[0-9]{8}" maxLength={8} required value={password}
                onChange={event => setPassword(event.target.value)} placeholder="8 numeric digits" className="w-full rounded-lg border border-stone-300 bg-transparent p-2 text-sm dark:border-stone-700" />
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={busy || !valid}>{configured ? 'Reset Password' : 'Set Password'}</Button>
                <Button type="button" variant="outline" disabled={busy} onClick={() => void save('generate')}>Auto Generate Password</Button>
              </div>
            </form>
            {message && <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">{message}</p>}
            {generated && <div className="rounded-lg border border-emerald-300 p-3">
              <p className="text-xs font-semibold">Generated password</p>
              <div className="mt-2 flex items-center justify-between gap-2">
                <code className="select-all text-xl font-bold tracking-wider">{generated}</code>
                <Button size="sm" variant="outline" onClick={async () => {
                  try { await navigator.clipboard.writeText(generated); setMessage('Password copied.'); }
                  catch { setMessage('Select and copy the displayed password.'); }
                }}><Copy size={14}/> Copy</Button>
              </div>
              <p className="mt-2 text-xs text-stone-500">Available here once. Share it privately with the student.</p>
            </div>}
            <p className="text-xs text-stone-500">Students sign in on the Academy login page using their registered email or mobile and password.</p>
          </> : <p className="text-sm text-stone-500">{summary.hasAcademyAccount ? 'This student signs in with their linked Academy account.' : 'Studio password management is unavailable for this student account.'}</p>}
        </>}
      </div>
    </dialog>, document.body
  );
}
