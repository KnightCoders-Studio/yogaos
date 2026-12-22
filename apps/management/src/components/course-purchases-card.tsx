'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { GraduationCap } from 'lucide-react';
import { instituteRequest } from '../lib/institute-api';
import { useAuth } from '../context/auth-context';

type Purchase = {
  id: string; amount: number; createdAt: string; choice: 'ONLINE' | 'OFFLINE'; onlineTestPaid: boolean; utrReference: string | null;
  student: { id: string; fullName: string; mobilePhone: string; email: string | null };
  invoice: { id: string; invoiceNumber: string } | null;
  course: { id: string; name: string };
};
const MODES = [['CASH', 'Cash'], ['UPI', 'UPI'], ['CARD', 'Card'], ['BANK_TRANSFER', 'Bank transfer']] as const;
const inr = (n: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n);

/** YTTC trainees who bought a course on their dashboard and are waiting for the owner to confirm payment. */
export function CoursePurchasesCard({ hideWhenEmpty = true }: { hideWhenEmpty?: boolean }) {
  const { token, activeTenantId, activeRole } = useAuth();
  const [rows, setRows] = useState<Purchase[] | null>(null);
  const [open, setOpen] = useState<Purchase | null>(null);
  const [mode, setMode] = useState('UPI');
  const [utr, setUtr] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const allowed = ['OWNER', 'MANAGER'].includes(activeRole || '');

  const load = useCallback(async () => {
    if (!token || !activeTenantId || !allowed) return;
    try { setRows(await instituteRequest<Purchase[]>('/institute/course-purchases', token, activeTenantId)); } catch { setRows([]); }
  }, [token, activeTenantId, allowed]);
  useEffect(() => { void load(); }, [load]);

  if (!allowed || rows === null || (hideWhenEmpty && rows.length === 0 && !notice)) return null;

  async function run(fn: () => Promise<{ message?: string }>) {
    setBusy(true); setError('');
    try { const r = await fn(); setNotice(r?.message || 'Done.'); setOpen(null); setUtr(''); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong'); }
    finally { setBusy(false); }
  }
  const openConfirm = (p: Purchase) => { setOpen(p); setMode(p.choice === 'ONLINE' ? 'UPI' : 'CASH'); setUtr(p.utrReference ?? ''); setError(''); };

  return (
    <section className="rounded-2xl border border-violet-200 bg-violet-50/60 p-5 dark:border-violet-900 dark:bg-violet-950/20" aria-labelledby="course-purchases-title">
      <div className="flex items-center gap-2">
        <GraduationCap className="h-5 w-5 text-violet-700" aria-hidden />
        <h2 id="course-purchases-title" className="text-base font-bold text-stone-900 dark:text-stone-100">YTTC course purchases</h2>
        {rows.length > 0 && <span className="rounded-full bg-violet-700 px-2 py-0.5 text-xs font-bold text-white">{rows.length}</span>}
      </div>
      <p className="mt-1 text-xs text-stone-600 dark:text-stone-400">Trainees who bought a course on their YTTC dashboard. Confirm the payment to enroll them.</p>
      {notice && <p role="status" className="mt-3 rounded-lg bg-emerald-50 p-2.5 text-sm text-emerald-800">{notice}</p>}
      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-stone-500">No purchases waiting.</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {rows.map((p) => (
            <li key={p.id} className="flex flex-col gap-2 rounded-xl bg-white p-3 text-sm shadow-sm dark:bg-stone-900 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="font-semibold text-stone-900 dark:text-stone-100"><Link className="hover:underline" href={`/students/${p.student.id}`}>{p.student.fullName}</Link> · {p.course.name}</p>
                <p className="text-xs text-stone-500">
                  {inr(p.amount)} · {p.invoice?.invoiceNumber ?? 'No invoice'} ·{' '}
                  <span className={`font-semibold ${p.choice === 'ONLINE' ? 'text-sky-700' : 'text-amber-700'}`}>{p.choice === 'ONLINE' ? (p.onlineTestPaid ? 'PAID ONLINE (TEST)' : 'ONLINE · NOT PAID YET') : 'PAY AT STUDIO'}</span>
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
                <button type="button" onClick={() => openConfirm(p)} className="rounded-lg bg-violet-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-800">Confirm payment & enroll</button>
                <button type="button" disabled={busy} onClick={() => { if (window.confirm(`Reject ${p.student.fullName}'s purchase of ${p.course.name}? Its invoice will be voided.`)) void run(() => instituteRequest(`/institute/course-purchases/${p.id}/reject`, token, activeTenantId, 'POST')); }}
                  className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-60">Reject</button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-labelledby="confirm-purchase-title">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl dark:bg-stone-900">
            <h3 id="confirm-purchase-title" className="text-lg font-bold text-stone-900 dark:text-stone-100">Confirm payment</h3>
            <p className="mt-1 text-sm text-stone-600 dark:text-stone-400">{open.student.fullName} · {open.course.name} · <strong>{inr(open.amount)}</strong></p>
            <p className="mt-3 text-xs font-semibold text-stone-700 dark:text-stone-300">How was it paid?</p>
            <div className="mt-1 grid grid-cols-2 gap-2">
              {MODES.map(([v, label]) => (
                <button key={v} type="button" onClick={() => setMode(v)} className={`rounded-lg border px-3 py-2 text-sm font-semibold ${mode === v ? 'border-violet-600 bg-violet-50 text-violet-800' : 'border-stone-300 text-stone-600'}`}>{label}</button>
              ))}
            </div>
            {mode !== 'CASH' && (
              <input value={utr} onChange={(e) => setUtr(e.target.value)} maxLength={64} placeholder="UTR / reference (optional)" aria-label="UTR or reference"
                className="mt-3 block w-full rounded-lg border border-stone-300 px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-800" />
            )}
            {error && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-2 text-sm text-rose-700">{error}</p>}
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(null)} className="rounded-lg border border-stone-300 px-3 py-2 text-sm">Cancel</button>
              <button type="button" disabled={busy} onClick={() => void run(() => instituteRequest(`/institute/course-purchases/${open.id}/confirm`, token, activeTenantId, 'POST', { paymentMode: mode, utrReference: utr || undefined }))}
                className="rounded-lg bg-violet-700 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-800 disabled:opacity-60">{busy ? 'Saving…' : 'Confirm & enroll'}</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
