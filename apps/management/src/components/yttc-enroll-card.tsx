'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { GraduationCap } from 'lucide-react';
import { instituteRequest } from '../lib/institute-api';
import { useAuth } from '../context/auth-context';

type Course = { id: string; name: string; kind: string; status: string; feeMinor: number };
type Enrollment = { id: string; courseId: string; studentId: string; status: string };
type Invoice = { id: string; invoiceNumber: string; status: string; totalAmount: number; balanceDue: number };

const money = (minor: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(minor / 100);

/**
 * Put a student the studio added on a YTTC (teacher training) course: fee invoice → payment → enroll.
 * Once enrolled, their PIN login opens the YTTC dashboard on the website.
 */
export function YttcEnrollCard({ studentId }: { studentId: string }) {
  const { token, activeTenantId, activeRole } = useAuth();
  const [courses, setCourses] = useState<Course[]>([]);
  const [enrolled, setEnrolled] = useState<Enrollment[]>([]);
  const [courseId, setCourseId] = useState('');
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [hidden, setHidden] = useState(false);
  const req = useCallback(<T,>(path: string, method = 'GET', body?: unknown) => instituteRequest<T>(path, token, activeTenantId, method, body), [token, activeTenantId]);

  const load = useCallback(async () => {
    if (!token || !activeTenantId) return;
    try {
      const [c, e] = await Promise.all([req<Course[]>('/institute/courses?page=1'), req<Enrollment[]>('/institute/enrollments?page=1')]);
      const yttc = c.filter((x) => x.kind === 'YTTC');
      setCourses(yttc);
      setEnrolled(e.filter((x) => x.studentId === studentId && x.status !== 'WITHDRAWN'));
      setCourseId((cur) => cur || yttc.find((x) => x.status === 'OPEN')?.id || '');
    } catch {
      setHidden(true); // no institute permission: nothing to show
    }
  }, [req, token, activeTenantId, studentId]);
  useEffect(() => { void load(); }, [load]);

  const course = courses.find((c) => c.id === courseId) ?? null;
  const loadInvoices = useCallback(async () => {
    if (!course || course.feeMinor <= 0) { setInvoices([]); return; }
    try { setInvoices(await req<Invoice[]>(`/institute/academics/training-invoices?courseId=${course.id}&studentId=${studentId}`)); } catch { setInvoices([]); }
  }, [course, req, studentId]);
  useEffect(() => { void loadInvoices(); }, [loadInvoices]);

  if (hidden || !['OWNER', 'MANAGER'].includes(activeRole || '')) return null;
  const current = enrolled.map((e) => ({ e, c: courses.find((c) => c.id === e.courseId) })).filter((x) => x.c);
  const paid = invoices.find((i) => i.status === 'PAID' && i.balanceDue === 0);
  const unpaid = invoices.find((i) => i.status !== 'PAID');
  const alreadyOnThis = enrolled.some((e) => e.courseId === courseId);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true); setError(''); setMessage('');
    try { await fn(); setMessage(ok); await load(); await loadInvoices(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong.'); }
    finally { setBusy(false); }
  }
  const enroll = () => run(() => req(`/institute/academics/courses/${courseId}/trainees`, 'POST', { studentId }),
    'Now a YTTC trainee. Their next PIN sign-in opens the YTTC dashboard (only this course, no regular batches).');

  return (
    <section className="mb-8 rounded-2xl border border-violet-200 bg-violet-50/50 p-5 dark:border-violet-900 dark:bg-violet-950/20" aria-labelledby="yttc-card-title">
      <div className="flex items-center gap-2">
        <GraduationCap className="h-5 w-5 text-violet-700 dark:text-violet-300" />
        <h2 id="yttc-card-title" className="text-base font-bold text-stone-900 dark:text-stone-100">YTTC · Teacher training</h2>
      </div>
      {current.length > 0 ? (
        <p className="mt-2 text-sm text-stone-700 dark:text-stone-300">
          Enrolled in {current.map((x) => `${x.c!.name} (${x.e.status.toLowerCase()})`).join(', ')}. Their PIN login opens the YTTC dashboard.
        </p>
      ) : (
        <p className="mt-1 text-xs text-stone-600 dark:text-stone-400">Add this student to a YTTC course. Their PIN login then opens the YTTC dashboard (classes, assignments, exams, certificate).</p>
      )}

      {courses.length === 0 ? (
        <p className="mt-3 text-sm text-stone-600">No YTTC course yet. <Link className="font-semibold underline" href="/institute">Create one in Institute Management</Link>.</p>
      ) : (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <select value={courseId} onChange={(e) => setCourseId(e.target.value)} className="rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-900">
              {courses.map((c) => <option key={c.id} value={c.id} disabled={c.status !== 'OPEN'}>{c.name} · {c.feeMinor ? money(c.feeMinor) : 'Free'}{c.status !== 'OPEN' ? ' (admissions closed)' : ''}</option>)}
            </select>
            {alreadyOnThis ? (
              <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800">Already enrolled</span>
            ) : (
              <button type="button" disabled={busy || !course || course.status !== 'OPEN'} onClick={() => void enroll()} className="rounded-lg bg-violet-700 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-800 disabled:opacity-60">Make YTTC trainee</button>
            )}
            {unpaid && <Link href={`/billing/invoices/${unpaid.id}`} className="rounded-lg border border-amber-400 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">Fee due · {unpaid.invoiceNumber} ({money(Math.round(unpaid.balanceDue * 100))}) · Record payment</Link>}
            {paid && <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">Fee paid · {paid.invoiceNumber}</span>}
          </div>
        </div>
      )}
      {error && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-2.5 text-sm text-rose-700">{error}</p>}
      {message && <p role="status" className="mt-3 rounded-lg bg-emerald-50 p-2.5 text-sm text-emerald-800">{message}</p>}
    </section>
  );
}
