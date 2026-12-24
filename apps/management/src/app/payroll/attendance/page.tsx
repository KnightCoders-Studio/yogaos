'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, ScanFace, UserCheck, Wallet } from 'lucide-react';
import { useAuth } from '../../../context/auth-context';
import { cardStyle, exportCsv, inputStyle, instituteRequest, secondaryStyle } from '../../../lib/institute-api';

type Status = 'PRESENT' | 'LATE' | 'ABSENT' | 'LEAVE';
type Row = { key: string; kind: 'SESSION' | 'YTTC'; title: string; startsAt: string; minutes: number; branchName: string; online: boolean; status: Status | null; byCamera: boolean; seenAt: string | null; paid: boolean; onlineMinutes?: number | null };
type Teacher = {
  teacherId: string; name: string; faceRegistered: boolean; payModel: 'PER_SESSION' | 'HOURLY' | 'FIXED_MONTHLY';
  present: number; late: number; absent: number; leave: number; unmarked: number; paidHours: number; attendanceCut: number; payAmount: number; classes: Row[];
};

const LABEL: Record<Status, string> = { PRESENT: 'Present', LATE: 'Late', ABSENT: 'Absent', LEAVE: 'Paid leave' };
const PAY = { PER_SESSION: 'Per class', HOURLY: 'Per hour', FIXED_MONTHLY: 'Monthly salary' };
const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
/** Same month boundaries as the Payroll page, so both show the same amounts. */
function monthRange(month: string) {
  const [y, m] = month.split('-').map(Number);
  return { from: new Date(Date.UTC(y!, m! - 1, 1)).toISOString(), to: new Date(Date.UTC(y!, m!, 0, 23, 59, 59, 999)).toISOString() };
}
function source(c: Row) {
  if (c.onlineMinutes != null) return `In the online class ${c.onlineMinutes} of ${c.minutes} min`;
  if (c.online && c.status === 'ABSENT' && !c.byCamera) return 'Did not join, or marked by the studio';
  if (!c.status) return c.online ? 'Online class' : c.paid ? 'Not marked, paid until you mark it' : 'Not marked, not paid yet';
  if (!c.byCamera) return 'Marked by the studio';
  if (!c.seenAt) return 'Not seen by the camera';
  return `Camera, ${clock(c.seenAt)}${c.paid ? '' : '. Not paid until a trainee is marked present'}`;
}

export default function TeacherAttendancePage() {
  const { token, activeTenantId, activeRole, memberships, user } = useAuth();
  const [month, setMonth] = useState(thisMonth);
  const [teachers, setTeachers] = useState<Teacher[] | null>(null);
  const [openId, setOpenId] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState('');
  const canChange = activeRole === 'OWNER' || !!memberships.find((m) => m.tenantId === activeTenantId)?.effectivePermissions?.includes('payroll:manage');

  const fetchReport = useCallback(() => instituteRequest<{ teachers: Teacher[] }>(`/payroll/attendance?${new URLSearchParams(monthRange(month))}`, token, activeTenantId), [month, token, activeTenantId]);
  useEffect(() => {
    if (!token || !activeTenantId || !month) return;
    let alive = true;
    setTeachers(null); setError('');
    fetchReport().then((r) => { if (alive) setTeachers(r.teachers); }).catch((e) => { if (alive) setError(e instanceof Error ? e.message : 'Could not load the report'); });
    return () => { alive = false; };
  }, [fetchReport, token, activeTenantId, month]);

  const change = async (teacherId: string, c: Row, status: string) => {
    setSaving(`${teacherId}/${c.key}`); setError('');
    try {
      await instituteRequest('/payroll/attendance', token, activeTenantId, 'POST', { teacherId, key: c.key, status });
      setTeachers((await fetchReport()).teachers);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save'); }
    finally { setSaving(''); }
  };
  const download = () => exportCsv(`teacher-attendance-${month}`, ['Teacher', 'Class', 'Date and time', 'Minutes', 'Branch', 'Attendance', 'How', 'Paid'],
    (teachers ?? []).flatMap((t) => t.classes.map((c) => ({ Teacher: t.name, Class: c.title, 'Date and time': when(c.startsAt), Minutes: c.minutes, Branch: c.branchName, Attendance: c.status ? LABEL[c.status] : 'Not marked', How: source(c), Paid: c.paid ? 'Yes' : 'No' }))));

  return <div className="mx-auto max-w-5xl space-y-5 pb-16">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold"><UserCheck className="h-6 w-6 text-emerald-600" aria-hidden />Teacher attendance</h1>
        <p className="text-sm text-stone-500">Who took their classes this month, and what it changes in their pay.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link href="/face-attendance" className={secondaryStyle}><ScanFace className="h-4 w-4" aria-hidden />Camera</Link>
        <Link href="/payroll" className={secondaryStyle}><Wallet className="h-4 w-4" aria-hidden />Payroll</Link>
        <button type="button" disabled={!teachers?.length} onClick={download} className={secondaryStyle}>Download CSV</button>
      </div>
    </div>
    <label className="block max-w-[12rem] text-sm font-medium">Month<input type="month" value={month} max={thisMonth()} onChange={(e) => { if (e.target.value) setMonth(e.target.value); }} className={`${inputStyle} mt-1`} /></label>
    <p className="rounded-xl bg-stone-100 p-3 text-sm text-stone-600 dark:bg-stone-800 dark:text-stone-300">An online class is marked by the time in the video room: less than a quarter of the class is absent. Absent classes are not paid. Late and paid leave are paid in full. For a monthly salary, one absent day cuts one day of that month. A payslip that is already made does not change, so check this page first.</p>
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    {!teachers && !error && <div className="h-40 animate-pulse rounded-2xl bg-stone-100 dark:bg-stone-800" />}
    {teachers?.length === 0 && <p className="text-sm text-stone-500">No teacher had a class in this month.</p>}
    {teachers?.map((t) => {
      const open = openId === t.teacherId, own = t.teacherId === user?.id && activeRole !== 'OWNER';
      return <section key={t.teacherId} aria-label={t.name} className={`${cardStyle} space-y-4`}>
        <button type="button" aria-expanded={open} onClick={() => setOpenId(open ? '' : t.teacherId)} className="flex w-full flex-wrap items-center justify-between gap-3 text-left">
          <span className="min-w-0"><span className="block text-lg font-bold">{t.name}</span><span className="text-sm text-stone-500">{PAY[t.payModel]}, {t.paidHours} h paid{t.faceRegistered ? '' : '. Face not registered'}</span></span>
          <span className="flex items-center gap-4"><span className="text-right"><span className="block font-bold">{inr(t.payAmount)}</span>{t.attendanceCut > 0 && <span className="text-sm text-rose-700 dark:text-rose-400">{inr(t.attendanceCut)} cut</span>}</span><ChevronDown className={`h-5 w-5 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden /></span>
        </button>
        <dl className="grid grid-cols-3 gap-2 text-center sm:grid-cols-5">
          {([['Present', t.present], ['Late', t.late], ['Absent', t.absent], ['Paid leave', t.leave], ['Not marked', t.unmarked]] as const).map(([label, n]) => <div key={label} className={`rounded-xl p-2 ${label === 'Absent' && n ? 'bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-200' : 'bg-stone-50 dark:bg-stone-800'}`}><dt className="text-xs">{label}</dt><dd className="text-lg font-bold">{n}</dd></div>)}
        </dl>
        {open && (t.classes.length ? <ul className="divide-y divide-stone-200 dark:divide-stone-800">{t.classes.map((c) => <li key={c.key} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
          <span className="min-w-0"><span className="block font-semibold">{c.title}</span><span className="block text-stone-500">{when(c.startsAt)}, {c.minutes} min, {c.branchName}</span><span className="block text-stone-500">{source(c)}</span></span>
          {canChange && !own
            ? <select aria-label={`Attendance of ${t.name}, ${c.title}, ${when(c.startsAt)}`} value={c.status ?? ''} disabled={!!saving} onChange={(e) => void change(t.teacherId, c, e.target.value)} className={`${inputStyle} max-w-[9rem]`}>{!c.status && <option value="" disabled>{c.online ? 'Online' : 'Not marked'}</option>}{(Object.keys(LABEL) as Status[]).map((s) => <option key={s} value={s}>{LABEL[s]}</option>)}</select>
            : <span className="font-semibold">{c.status ? LABEL[c.status] : c.online ? 'Online' : 'Not marked'}</span>}
        </li>)}</ul> : <p className="text-sm text-stone-500">No class has ended yet.</p>)}
      </section>;
    })}
  </div>;
}
