'use client';
import { Toast } from '@yogaos/ui';

import { useCallback, useEffect, useState } from 'react';
import { GraduationCap } from 'lucide-react';
import { instituteRequest } from '../lib/institute-api';
import { useAuth } from '../context/auth-context';

type Course = { id: string; name: string; kind: string };
type Enrollment = { id: string; courseId: string; studentId: string; status: string };

/**
 * Turn a studio student into a YTTC (teacher training) trainee. No course is assigned here:
 * the trainee buys one on their own dashboard and the studio confirms the payment.
 */
export function YttcEnrollCard({ studentId, trainee }: { studentId: string; trainee: boolean }) {
  const { token, activeTenantId, activeRole } = useAuth();
  const allowed = ['OWNER', 'MANAGER'].includes(activeRole || '');
  const [enrolled, setEnrolled] = useState<string[]>([]);
  const [marked, setMarked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!token || !activeTenantId || !allowed) return;
    try {
      const [courses, rows] = await Promise.all([
        instituteRequest<Course[]>('/institute/courses?page=1', token, activeTenantId),
        instituteRequest<Enrollment[]>('/institute/enrollments?page=1', token, activeTenantId),
      ]);
      setEnrolled(rows.filter((r) => r.studentId === studentId && r.status !== 'WITHDRAWN').flatMap((r) => {
        const c = courses.find((x) => x.id === r.courseId && x.kind === 'YTTC');
        return c ? [`${c.name} (${r.status.toLowerCase()})`] : [];
      }));
    } catch { /* the course names are extra information; the card works without them */ }
  }, [token, activeTenantId, allowed, studentId]);
  useEffect(() => { void load(); }, [load]);

  if (!allowed) return null;
  const isTrainee = trainee || marked;

  async function markTrainee() {
    setBusy(true); setError('');
    try { await instituteRequest(`/institute/trainees/${studentId}/mark`, token, activeTenantId, 'POST'); setMarked(true); }
    catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong.'); }
    finally { setBusy(false); }
  }

  return (
    <section className="mb-8 rounded-2xl border border-violet-200 bg-violet-50/50 p-5 dark:border-violet-900 dark:bg-violet-950/20" aria-labelledby="yttc-card-title">
      <div className="flex items-center gap-2">
        <GraduationCap className="h-5 w-5 text-violet-700 dark:text-violet-300" />
        <h2 id="yttc-card-title" className="text-base font-bold text-stone-900 dark:text-stone-100">YTTC · Teacher training</h2>
        {isTrainee && <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">YTTC trainee</span>}
      </div>
      {isTrainee ? (
        <p role="status" className="mt-2 text-sm text-stone-700 dark:text-stone-300">
          {enrolled.length > 0
            ? `Enrolled in ${enrolled.join(', ')}.`
            : 'No course yet. They choose and buy a YTTC course on their dashboard, then you confirm the payment.'}
        </p>
      ) : (
        <>
          <p className="mt-1 text-xs text-stone-600 dark:text-stone-400">Their PIN login will open the YTTC dashboard instead of regular classes. No course is assigned: they choose and buy one there, and you confirm the payment.</p>
          <button type="button" disabled={busy} onClick={() => void markTrainee()} className="mt-3 rounded-lg bg-violet-700 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-800 disabled:opacity-60">{busy ? 'Please wait…' : 'Make YTTC trainee'}</button>
        </>
      )}
      {error && <Toast variant="error" onClose={() => setError('')}>{error}</Toast>}
    </section>
  );
}
