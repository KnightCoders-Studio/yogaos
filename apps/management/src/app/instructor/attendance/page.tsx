'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { getApiClient } from '@yogaos/api-client';
import type { SessionAttendanceRosterResponse } from '@yogaos/contracts';
import { Check, ChevronDown, ChevronUp, ClipboardCheck, ExternalLink, RefreshCw, ScanFace, X } from 'lucide-react';
import { useAuth } from '../../../context/auth-context';
import { YttcAttendance } from '../../../components/yttc-attendance';

type ClassRow = Awaited<ReturnType<ReturnType<typeof getApiClient>['getMyAttendanceClasses']>>[number];
type Mark = 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED';

function dayLabel(key: string, isToday: boolean) {
  if (isToday) return 'Today';
  const d = new Date(`${key}T12:00:00Z`);
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (d.toISOString().slice(0, 10) === y.toISOString().slice(0, 10)) return 'Yesterday';
  return d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' });
}
const time = (iso: string, tz: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: tz });

/** Quick attendance for teachers: every class of their assigned batches, tick Present / Absent. */
export default function TeacherAttendancePage() {
  const { token, activeTenantId } = useAuth();
  const [rows, setRows] = useState<ClassRow[] | null>(null);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const tz = 'Asia/Kolkata';

  const client = useCallback(() => {
    const c = getApiClient();
    if (token) c.setAuthToken(token);
    if (activeTenantId) c.setTenantId(activeTenantId);
    return c;
  }, [token, activeTenantId]);

  const load = useCallback(async () => {
    if (!token || !activeTenantId) return;
    try {
      setError('');
      const data = await client().getMyAttendanceClasses(7);
      setRows(data);
      setOpenId((current) => current ?? data.find((r) => r.isToday && r.unmarked > 0)?.sessionId ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your classes.');
      setRows([]);
    }
  }, [client, token, activeTenantId]);

  useEffect(() => { void load(); }, [load]);

  const groups = useMemo(() => {
    const map = new Map<string, ClassRow[]>();
    for (const r of rows ?? []) {
      const list = map.get(r.sessionDate) ?? [];
      list.push(r);
      map.set(r.sessionDate, list);
    }
    for (const list of map.values()) list.sort((a, b) => a.startTimestamp.localeCompare(b.startTimestamp));
    return [...map.entries()].sort(([a], [b]) => b.localeCompare(a));
  }, [rows]);
  const pending = (rows ?? []).filter((r) => r.unmarked > 0).length;

  return (
    <div className="mx-auto max-w-4xl space-y-5 pb-16">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-stone-900 dark:text-stone-100">
            <ClipboardCheck className="h-6 w-6 text-emerald-600" /> Attendance
          </h1>
          <p className="text-sm text-stone-500">Tick who came to each class. Students see ✓ Attended or ✗ Missed on their calendar.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/face-attendance" className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-800">
            <ScanFace className="h-4 w-4" /> Face attendance
          </Link>
          <button type="button" onClick={() => void load()} className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 px-3 py-2 text-sm dark:border-stone-700">
            <RefreshCw className="h-4 w-4" /> Refresh
          </button>
        </div>
      </div>

      {token && activeTenantId && <YttcAttendance token={token} tenantId={activeTenantId} />}

      {rows && rows.length > 0 && (
        <div className={`rounded-xl px-4 py-3 text-sm font-medium ${pending ? 'bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200' : 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200'}`}>
          {pending ? `${pending} class${pending === 1 ? '' : 'es'} still need attendance.` : 'All attendance is up to date for the last 7 days.'}
        </div>
      )}
      {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {!rows ? (
        <div className="h-32 animate-pulse rounded-2xl bg-stone-100 dark:bg-stone-800" />
      ) : rows.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-stone-300 p-8 text-center text-sm text-stone-500 dark:border-stone-700">
          No classes in your batches in the last 7 days.
        </p>
      ) : (
        groups.map(([key, items]) => (
          <section key={key} className="space-y-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-stone-500">{dayLabel(key, items[0]!.isToday)}</h2>
            {items.map((r) => (
              <ClassAttendanceCard
                key={r.sessionId}
                row={r}
                tz={tz}
                open={openId === r.sessionId}
                onToggle={() => setOpenId(openId === r.sessionId ? null : r.sessionId)}
                client={client}
                onSaved={() => void load()}
              />
            ))}
          </section>
        ))
      )}
    </div>
  );
}

function ClassAttendanceCard({ row, tz, open, onToggle, client, onSaved }: {
  row: ClassRow; tz: string; open: boolean; onToggle: () => void;
  client: () => ReturnType<typeof getApiClient>; onSaved: () => void;
}) {
  const [roster, setRoster] = useState<SessionAttendanceRosterResponse | null>(null);
  const [marks, setMarks] = useState<Record<string, Mark>>({});
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setErr(''); setMsg('');
    client().getSessionAttendanceRoster(row.sessionId)
      .then((r) => {
        if (!alive) return;
        setRoster(r);
        setMarks(Object.fromEntries(r.eligibleStudents.filter((s) => s.attendance).map((s) => [s.studentId, s.attendance!.status as Mark])));
      })
      .catch((e) => alive && setErr(e instanceof Error ? e.message : 'Could not load students.'));
    return () => { alive = false; };
  }, [open, row.sessionId, client]);

  const saved = useMemo(() => Object.fromEntries((roster?.eligibleStudents ?? []).filter((s) => s.attendance).map((s) => [s.studentId, s.attendance!.status])), [roster]);
  const changed = Object.entries(marks).filter(([id, m]) => saved[id] !== m);
  const students = roster?.eligibleStudents ?? [];
  const notStarted = row.status === 'SCHEDULED' && new Date(row.startTimestamp) > new Date();

  async function save(complete: boolean) {
    setSaving(true); setErr(''); setMsg('');
    try {
      const next = { ...marks };
      if (complete) for (const s of students) if (!next[s.studentId]) next[s.studentId] = 'ABSENT';
      const records = Object.entries(next).filter(([id, m]) => saved[id] !== m).map(([studentId, status]) => ({ studentId, status }));
      if (records.length) await client().bulkMarkSessionAttendance(row.sessionId, { records });
      if (complete && row.status !== 'COMPLETED') await client().updateSession(row.sessionId, { status: 'COMPLETED' });
      const fresh = await client().getSessionAttendanceRoster(row.sessionId);
      setRoster(fresh);
      setMarks(Object.fromEntries(fresh.eligibleStudents.filter((s) => s.attendance).map((s) => [s.studentId, s.attendance!.status as Mark])));
      setMsg(complete ? 'Attendance saved and class completed.' : 'Attendance saved.');
      onSaved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save attendance.');
    } finally { setSaving(false); }
  }

  const statusChip = row.status === 'COMPLETED' ? 'Completed' : row.status === 'IN_PROGRESS' ? 'In progress' : notStarted ? 'Upcoming' : 'Scheduled';
  return (
    <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full flex-wrap items-center gap-3 p-4 text-left">
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-stone-900 dark:text-stone-100">{row.batchName}</p>
          <p className="text-xs text-stone-500">
            {time(row.startTimestamp, tz)} – {time(row.endTimestamp, tz)} · {row.branchName} · {row.deliveryMode} · {statusChip}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200">✓ {row.present}</span>
          <span className="rounded-full bg-rose-100 px-2 py-0.5 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200">✗ {row.absent}</span>
          {row.unmarked > 0 && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200">{row.unmarked} to mark</span>}
          {open ? <ChevronUp className="h-4 w-4 text-stone-400" /> : <ChevronDown className="h-4 w-4 text-stone-400" />}
        </div>
      </button>

      {open && (
        <div className="space-y-3 border-t border-stone-100 p-4 dark:border-stone-800">
          {err && <p role="alert" className="rounded-lg bg-rose-50 p-2.5 text-sm text-rose-700">{err}</p>}
          {msg && <p role="status" className="rounded-lg bg-emerald-50 p-2.5 text-sm text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200">{msg}</p>}
          {!roster ? (
            <div className="h-20 animate-pulse rounded-xl bg-stone-100 dark:bg-stone-800" />
          ) : students.length === 0 ? (
            <p className="text-sm text-stone-500">No students are enrolled in this batch for this date.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-stone-500">{students.length} student{students.length === 1 ? '' : 's'}</p>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setMarks(Object.fromEntries(students.map((s) => [s.studentId, 'PRESENT' as Mark])))} className="rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-200">
                    Mark all present
                  </button>
                  <Link href={`/classes/sessions/${row.sessionId}/attendance`} className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-3 py-1.5 text-xs dark:border-stone-700">
                    Full page <ExternalLink className="h-3 w-3" />
                  </Link>
                </div>
              </div>
              <ul className="divide-y divide-stone-100 dark:divide-stone-800">
                {students.map((s) => {
                  const m = marks[s.studentId];
                  return (
                    <li key={s.studentId} className="flex items-center gap-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-stone-900 dark:text-stone-100">{s.studentName}{s.hasHealthAlert ? ' ⚕️' : ''}</p>
                        <p className="text-xs text-stone-500">{m === 'LATE' ? 'Late' : m === 'EXCUSED' ? 'Excused' : s.studentPhone}</p>
                      </div>
                      <button
                        type="button"
                        aria-pressed={m === 'PRESENT' || m === 'LATE'}
                        onClick={() => setMarks({ ...marks, [s.studentId]: 'PRESENT' })}
                        className={`inline-flex h-10 items-center gap-1 rounded-xl px-3 text-sm font-semibold transition ${m === 'PRESENT' || m === 'LATE' ? 'bg-emerald-600 text-white' : 'border border-stone-300 text-stone-600 hover:border-emerald-500 dark:border-stone-700 dark:text-stone-300'}`}
                      >
                        <Check className="h-4 w-4" /> Present
                      </button>
                      <button
                        type="button"
                        aria-pressed={m === 'ABSENT'}
                        onClick={() => setMarks({ ...marks, [s.studentId]: 'ABSENT' })}
                        className={`inline-flex h-10 items-center gap-1 rounded-xl px-3 text-sm font-semibold transition ${m === 'ABSENT' ? 'bg-rose-600 text-white' : 'border border-stone-300 text-stone-600 hover:border-rose-500 dark:border-stone-700 dark:text-stone-300'}`}
                      >
                        <X className="h-4 w-4" /> Absent
                      </button>
                    </li>
                  );
                })}
              </ul>
              <div className="flex flex-wrap justify-end gap-2 pt-1">
                <button type="button" disabled={saving || changed.length === 0} onClick={() => void save(false)} className="rounded-xl border border-stone-300 px-4 py-2 text-sm font-semibold disabled:opacity-50 dark:border-stone-700">
                  {saving ? 'Saving…' : `Save${changed.length ? ` (${changed.length})` : ''}`}
                </button>
                {row.status !== 'COMPLETED' && !notStarted && (
                  <button type="button" disabled={saving} onClick={() => void save(true)} className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">
                    Save & complete class
                  </button>
                )}
              </div>
              {row.status !== 'COMPLETED' && !notStarted && (
                <p className="text-right text-[11px] text-stone-500">Save & complete marks anyone left unticked as Absent.</p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
