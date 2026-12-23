'use client';

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock, GraduationCap } from 'lucide-react';
import { getApiClient } from '@yogaos/api-client';

type Course = {
  id: string; name: string; hours: number; durationDays: number; feeMinor: number; syllabus: string; imageUrl: string | null;
  seatsLeft: number; state: 'AVAILABLE' | 'PENDING' | 'ENROLLED';
  purchase: { id: string; invoiceNumber: string | null; amount: number; choice: 'ONLINE' | 'OFFLINE'; onlineTestPaid: boolean } | null;
};

const inr = (rupees: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(rupees);

async function call<T>(path: string, token: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(`${getApiClient().getBaseUrl()}${path}`, {
    method, cache: 'no-store', credentials: 'omit',
    headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error?.message || json?.message || `Request failed (${res.status})`);
  return json.data as T;
}

/**
 * YTTC trainee dashboard: the studio's open YTTC courses. The trainee buys one (pay online or at the studio);
 * the studio confirms the payment, which enrolls them.
 */
export function YttcCoursesPanel({ token, onEnrolled }: { token: string; onEnrolled?: () => void }) {
  const [courses, setCourses] = useState<Course[] | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [buying, setBuying] = useState<string | null>(null);
  const [choice, setChoice] = useState<'ONLINE' | 'OFFLINE'>('ONLINE');

  const load = useCallback(async () => {
    try { setCourses(await call<Course[]>('/public/institute/student/courses', token)); setError(''); }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to load courses'); setCourses([]); }
  }, [token]);
  useEffect(() => { void load(); }, [load]);

  async function act(key: string, fn: () => Promise<{ message?: string; state?: string }>) {
    setBusy(key); setError(''); setNotice('');
    try {
      const r = await fn();
      setNotice(r?.message || 'Done.');
      setBuying(null);
      await load();
      if (r?.state === 'ENROLLED') onEnrolled?.();
    } catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong'); }
    finally { setBusy(''); }
  }

  const available = courses?.filter((c) => c.state !== 'ENROLLED') ?? [];
  const enrolled = courses?.filter((c) => c.state === 'ENROLLED') ?? [];

  return (
    <section id="yttc-courses" aria-labelledby="yttc-courses-title" className="scroll-mt-28 rounded-3xl border border-emerald-200 bg-white p-5 shadow-sm dark:border-emerald-900 dark:bg-stone-900 sm:p-7">
      <div className="flex items-center gap-2">
        <GraduationCap className="h-5 w-5 text-emerald-700 dark:text-emerald-300" aria-hidden />
        <h2 id="yttc-courses-title" className="font-serif text-2xl text-stone-900 dark:text-stone-100">YTTC courses</h2>
      </div>
      <p className="mt-1 text-sm text-stone-600 dark:text-stone-400">Choose a teacher training course and buy it. The studio confirms your payment, then the course opens in your learning.</p>

      {error && <p role="alert" className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {notice && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
      {courses === null && <p className="mt-4 text-sm text-stone-500">Loading courses…</p>}
      {courses && courses.length === 0 && !error && <p className="mt-4 rounded-xl bg-stone-50 p-4 text-sm text-stone-600 dark:bg-stone-800 dark:text-stone-300">No YTTC course is open right now. Check back soon or ask the studio.</p>}

      {enrolled.length > 0 && (
        <ul className="mt-4 space-y-2">
          {enrolled.map((c) => (
            <li key={c.id} className="flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden /> <span><strong>{c.name}</strong> · Enrolled · see it under My learning</span>
            </li>
          ))}
        </ul>
      )}

      {available.length > 0 && (
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          {available.map((c) => (
            <article key={c.id} className="flex flex-col rounded-2xl border border-stone-200 p-4 dark:border-stone-700">
              <h3 className="text-lg font-semibold text-stone-900 dark:text-stone-100">{c.name}</h3>
              <p className="mt-1 text-xs text-stone-500">{c.hours} hours · {c.durationDays} days{c.state === 'AVAILABLE' ? ` · ${c.seatsLeft} seat${c.seatsLeft === 1 ? '' : 's'} left` : ''}</p>
              {c.syllabus && <p className="mt-2 line-clamp-3 text-sm text-stone-600 dark:text-stone-300">{c.syllabus}</p>}
              <p className="mt-3 text-xl font-bold text-emerald-800 dark:text-emerald-300">{c.feeMinor ? inr(c.feeMinor / 100) : 'Free'}</p>

              {c.state === 'PENDING' && c.purchase && (
                <div className="mt-3 space-y-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                  <p className="flex items-center gap-1.5 font-semibold"><Clock className="h-4 w-4" aria-hidden /> Waiting for the studio to confirm your payment</p>
                  <p className="text-xs">{c.purchase.invoiceNumber ? `Invoice ${c.purchase.invoiceNumber} · ` : ''}{inr(c.purchase.amount)} · {c.purchase.choice === 'ONLINE' ? (c.purchase.onlineTestPaid ? 'Paid online (test)' : 'Pay online') : 'Pay at the studio'}</p>
                  {c.purchase.choice === 'ONLINE' && !c.purchase.onlineTestPaid && (
                    <div className="rounded-lg border border-dashed border-amber-400 bg-white/70 p-2.5 dark:bg-stone-900/50">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-700">Test checkout · no real money</p>
                      <button type="button" disabled={!!busy} onClick={() => void act('pay' + c.id, () => call(`/public/institute/student/purchases/${c.purchase!.id}/pay-test`, token, 'POST'))}
                        className="mt-1.5 w-full rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60">Pay {inr(c.purchase.amount)}</button>
                    </div>
                  )}
                  <button type="button" disabled={!!busy} onClick={() => void act('cancel' + c.id, () => call(`/public/institute/student/purchases/${c.purchase!.id}/cancel`, token, 'POST'))}
                    className="text-xs font-semibold underline disabled:opacity-60">Cancel purchase</button>
                </div>
              )}

              {c.state === 'AVAILABLE' && buying !== c.id && (
                <button type="button" disabled={!!busy || c.seatsLeft <= 0} onClick={() => { setBuying(c.id); setChoice('ONLINE'); setNotice(''); setError(''); }}
                  className="mt-auto pt-3 disabled:opacity-60">
                  <span className="block w-full rounded-xl bg-emerald-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-900">{c.seatsLeft <= 0 ? 'Course full' : c.feeMinor ? 'Buy this course' : 'Enroll for free'}</span>
                </button>
              )}

              {c.state === 'AVAILABLE' && buying === c.id && (
                <div className="mt-3 space-y-2">
                  {c.feeMinor > 0 && (
                    <fieldset>
                      <legend className="text-xs font-semibold text-stone-700 dark:text-stone-300">How will you pay?</legend>
                      <div className="mt-1 grid grid-cols-2 gap-2">
                        {([['ONLINE', 'Pay online now'], ['OFFLINE', 'Pay at the studio']] as const).map(([v, label]) => (
                          <label key={v} className={`cursor-pointer rounded-lg border px-3 py-2 text-center text-sm font-semibold ${choice === v ? 'border-emerald-700 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200' : 'border-stone-300 text-stone-600 dark:border-stone-600 dark:text-stone-300'}`}>
                            <input type="radio" className="sr-only" name={`pay-${c.id}`} checked={choice === v} onChange={() => setChoice(v)} />{label}
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  )}
                  <div className="flex gap-2">
                    <button type="button" disabled={!!busy} onClick={() => void act('buy' + c.id, () => call(`/public/institute/student/courses/${c.id}/purchase`, token, 'POST', { paymentChoice: c.feeMinor ? choice : 'OFFLINE' }))}
                      className="flex-1 rounded-xl bg-emerald-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-900 disabled:opacity-60">{busy === 'buy' + c.id ? 'Please wait…' : c.feeMinor ? `Confirm · ${inr(c.feeMinor / 100)}` : 'Confirm enrollment'}</button>
                    <button type="button" onClick={() => setBuying(null)} className="rounded-xl border border-stone-300 px-4 py-2.5 text-sm dark:border-stone-600">Back</button>
                  </div>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
