'use client';

import { useCallback, useEffect, useState, FormEvent } from 'react';
import Link from 'next/link';
import { useAuth } from '../../context/auth-context';
import {
  instituteRequest,
  cardStyle,
  inputStyle,
  buttonStyle,
  secondaryStyle,
} from '../../lib/institute-api';

type Row = Record<string, any>;

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function TeachingPage() {
  const { token, activeTenantId, isLoading } = useAuth();
  if (isLoading) return <p>Loading session…</p>;
  if (!token || !activeTenantId) {
    return (
      <p>
        Sign in as an assigned teacher. <Link href="/login">Sign in</Link>
      </p>
    );
  }
  return <TeacherWorkspace key={activeTenantId + token} token={token} tenant={activeTenantId} />;
}

function TeacherWorkspace({ token, tenant }: { token: string; tenant: string }) {
  const [data, setData] = useState<Row | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState('');

  const load = useCallback(async () => {
    try {
      const result = await instituteRequest<Row>('/institute/teaching', token, tenant);
      setData(result);
      setError('');
      setSelected((old) =>
        (result.courses || []).some((c: Row) => c.id === old)
          ? old
          : result.courses?.[0]?.id ?? ''
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Request failed');
    }
  }, [token, tenant]);

  useEffect(() => {
    void load();
  }, [load]);

  const send = async (action: string, body: Row) => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await instituteRequest(`/institute/teaching/${action}`, token, tenant, 'POST', {
        ...body,
        courseId: selected,
      });
      setMessage('Saved.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Request failed');
    } finally {
      setBusy(false);
    }
  };

  const batches: Row[] = data?.batches ?? [];
  const courses: Row[] = data?.courses ?? [];
  const course = courses.find((c: Row) => c.id === selected);
  const handle =
    (action: string, convert: (f: FormData) => Row) => (ev: FormEvent<HTMLFormElement>) => {
      ev.preventDefault();
      void send(action, convert(new FormData(ev.currentTarget)));
    };

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <header className="rounded-2xl bg-emerald-900 p-6 text-white">
        <Link href="/instructor" className="text-sm text-emerald-200 hover:underline">
          ← Instructor workspace
        </Link>
        <h1 className="mt-2 text-3xl font-bold">Assigned courses &amp; batches</h1>
        <p className="mt-2 text-sm text-emerald-100">
          View your assigned studio batches, schedules, study materials, assignments and student
          progress.
        </p>
      </header>

      {error && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
          {message}
        </p>
      )}

      {!data ? (
        !error ? <p>Loading assigned courses…</p> : null
      ) : (
        <>
          {/* Assigned Studio Batches (Batch V2) */}
          {batches.length > 0 && (
            <section className={cardStyle}>
              <h2 className="text-xl font-bold mb-3">Assigned Batches ({batches.length})</h2>
              <div className="grid gap-4 md:grid-cols-2">
                {batches.map((b: Row) => (
                  <div
                    key={b.id}
                    className="rounded-xl border border-stone-200 p-4 flex flex-col justify-between gap-3 dark:border-stone-700"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-semibold text-base">{b.name}</h3>
                        <span className="rounded-full border px-2 py-0.5 text-[11px] font-medium">
                          {b.deliveryMode}
                        </span>
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-900">
                          {b.status}
                        </span>
                      </div>
                      <p className="text-xs text-stone-500">
                        {b.branchName} · {b.activeEnrollmentCount} active student
                        {b.activeEnrollmentCount === 1 ? '' : 's'}
                      </p>
                      {Array.isArray(b.weeklySlots) && b.weeklySlots.length > 0 && (
                        <p className="text-xs text-stone-600 dark:text-stone-300">
                          Schedule:{' '}
                          {b.weeklySlots
                            .map((s: Row) => `${DAY_NAMES[s.dayOfWeek] ?? ''} ${s.startTime}–${s.endTime}`)
                            .join(' · ')}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2 pt-2 border-t border-stone-100 dark:border-stone-800">
                      <Link href={`/classes/batches/${b.id}`} className={secondaryStyle}>
                        View Batch
                      </Link>
                      <Link
                        href={`/classes/batches/${b.id}?tab=calendar`}
                        className={secondaryStyle}
                      >
                        View Calendar
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Empty state when neither batches nor academy courses are assigned */}
          {batches.length === 0 && !course && (
            <div className={cardStyle}>No assigned batches or academy courses yet.</div>
          )}

          {/* Assigned Academy Courses (YTTC / InstituteCourse) */}
          {course && (
            <>
              <div className={cardStyle}>
                <label className="text-sm font-semibold">
                  Select academy course
                  <select
                    value={selected}
                    onChange={(e) => setSelected(e.target.value)}
                    className={`${inputStyle} mt-2`}
                  >
                    {courses.map((c: Row) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <section key={course.id} className="grid gap-5 lg:grid-cols-2">
                <form
                  className={cardStyle}
                  onSubmit={handle('material', (f) => ({
                    materialUrl: f.get('materialUrl') || null,
                  }))}
                >
                  <h2 className="text-lg font-bold">Study material link</h2>
                  <input
                    name="materialUrl"
                    type="url"
                    defaultValue={course.materialUrl ?? ''}
                    placeholder="https://…"
                    className={`${inputStyle} mt-3`}
                  />
                  <button disabled={busy} className={`${buttonStyle} mt-3`}>
                    Update link
                  </button>
                </form>
                <form
                  className={`${cardStyle} space-y-3`}
                  onSubmit={handle('assignment', (f) => ({
                    title: f.get('title'),
                    instructions: f.get('instructions'),
                    dueDate: f.get('dueDate'),
                  }))}
                >
                  <h2 className="text-lg font-bold">New assignment</h2>
                  <input required name="title" placeholder="Title" className={inputStyle} />
                  <textarea
                    required
                    name="instructions"
                    placeholder="Instructions"
                    className={inputStyle}
                  />
                  <input required name="dueDate" type="date" className={inputStyle} />
                  <button disabled={busy} className={buttonStyle}>
                    Create assignment
                  </button>
                </form>
              </section>
              <section className={cardStyle}>
                <h2 className="text-xl font-bold">Student progress &amp; exam results</h2>
                {(data.enrollments || [])
                  .filter((e: Row) => e.courseId === selected)
                  .map((e: Row) => {
                    const st = (data.students || []).find((s: Row) => s.id === e.studentId);
                    return (
                      <div key={e.id} className="mt-4 rounded-xl border p-4 dark:border-stone-700">
                        <p className="font-semibold">
                          {st?.fullName ?? e.studentId} · {e.status}
                        </p>
                        {course.hasSyllabus ? (
                          <p className="mt-2 text-sm text-stone-600 dark:text-stone-300">
                            {Math.round(e.trainingMinutes / 6) / 10} h attended ·{' '}
                            {e.attendancePercent}% attendance ·{' '}
                            <Link href="/instructor/attendance" className="font-semibold underline">
                              Take attendance
                            </Link>
                          </p>
                        ) : (
                        <form
                          key={`${e.id}:${e.trainingMinutes}:${e.attendancePercent}`}
                          className="mt-3 flex flex-wrap items-end gap-3"
                          onSubmit={handle('progress', (f) => ({
                            enrollmentId: e.id,
                            trainingMinutes: Number(f.get('minutes')),
                            attendancePercent: Number(f.get('attendance')),
                          }))}
                        >
                          <label className="text-xs">
                            Verified minutes
                            <input
                              className={inputStyle}
                              type="number"
                              name="minutes"
                              min="0"
                              max="300000"
                              required
                              defaultValue={e.trainingMinutes}
                            />
                          </label>
                          <label className="text-xs">
                            Attendance %
                            <input
                              className={inputStyle}
                              type="number"
                              name="attendance"
                              min="0"
                              max="100"
                              required
                              defaultValue={e.attendancePercent}
                            />
                          </label>
                          <button
                            disabled={busy || e.status !== 'ACTIVE'}
                            className={secondaryStyle}
                          >
                            Save progress
                          </button>
                        </form>
                        )}
                        {(data.exams || [])
                          .filter((x: Row) => x.courseId === selected)
                          .map((x: Row) => {
                            const r = (data.results || []).find(
                              (r: Row) => r.examId === x.id && r.enrollmentId === e.id
                            );
                            return (
                              <form
                                key={`${x.id}:${r?.score ?? ''}`}
                                className="mt-3 flex flex-wrap items-end gap-2 border-t pt-3"
                                onSubmit={handle('examResult', (f) => ({
                                  enrollmentId: e.id,
                                  examId: x.id,
                                  score: Number(f.get('score')),
                                  remarks: f.get('remarks') || null,
                                }))}
                              >
                                <label className="text-xs">
                                  {x.title} · {x.kind}
                                  <input
                                    required
                                    type="number"
                                    name="score"
                                    min="0"
                                    max="100"
                                    defaultValue={r?.score ?? ''}
                                    placeholder="Score %"
                                    className={inputStyle}
                                  />
                                </label>
                                <label className="text-xs">
                                  Remarks
                                  <input
                                    name="remarks"
                                    defaultValue={r?.remarks ?? ''}
                                    className={inputStyle}
                                  />
                                </label>
                                <button
                                  disabled={busy || e.status !== 'ACTIVE'}
                                  className={secondaryStyle}
                                >
                                  Save result
                                </button>
                              </form>
                            );
                          })}
                      </div>
                    );
                  })}
              </section>
              <section className={cardStyle}>
                <h2 className="text-xl font-bold">Assignment reviews</h2>
                {(data.submissions || [])
                  .filter((s: Row) =>
                    (data.enrollments || []).some(
                      (e: Row) => e.id === s.enrollmentId && e.courseId === selected
                    )
                  )
                  .map((s: Row) => {
                    const a = (data.assignments || []).find((x: Row) => x.id === s.assignmentId);
                    const e = (data.enrollments || []).find((x: Row) => x.id === s.enrollmentId);
                    const st = (data.students || []).find((x: Row) => x.id === e?.studentId);
                    return (
                      <div className="mt-4 rounded-xl border p-4 dark:border-stone-700" key={s.id}>
                        <p className="font-semibold">
                          {a?.title} · {st?.fullName}
                        </p>
                        <p className="mt-2 whitespace-pre-line text-sm">{s.answer}</p>
                        <form
                          key={`${s.id}:${s.score}:${s.status}`}
                          onSubmit={handle('grade', (f) => ({
                            submissionId: s.id,
                            score: Number(f.get('score')),
                            status: f.get('status'),
                          }))}
                          className="mt-3 flex flex-wrap items-end gap-2"
                        >
                          <label className="text-xs">
                            Score %
                            <input
                              required
                              type="number"
                              name="score"
                              min="0"
                              max="100"
                              defaultValue={s.score}
                              className={inputStyle}
                            />
                          </label>
                          <label className="text-xs">
                            Review
                            <select
                              name="status"
                              defaultValue={s.status}
                              className={inputStyle}
                            >
                              <option value="SUBMITTED">Submitted</option>
                              <option value="PASSED">Passed</option>
                              <option value="NEEDS_REVISION">Needs revision</option>
                            </select>
                          </label>
                          <button
                            disabled={busy || e?.status !== 'ACTIVE'}
                            className={secondaryStyle}
                          >
                            Save review
                          </button>
                        </form>
                      </div>
                    );
                  })}
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
