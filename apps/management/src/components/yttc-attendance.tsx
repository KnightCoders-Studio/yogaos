'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, ChevronDown, GraduationCap, X } from 'lucide-react';
import { buttonStyle, cardStyle, inputStyle, instituteRequest, secondaryStyle } from '../lib/institute-api';

type Status = 'PRESENT' | 'ABSENT';
type Lesson = { id: string; dayNumber: number; startTime: string | null; kind: 'THEORY' | 'PRACTICAL' | 'TEACHING'; title: string; minutes: number };
type Trainee = { enrollmentId: string; name: string; batchId: string | null; batchName: string | null; attendedMinutes: number; marks: Record<string, { status: Status; on: string | null } | undefined> };
type Sheet = { today: string; lessons: Lesson[]; trainees: Trainee[] };

const KIND = { THEORY: 'Theory', PRACTICAL: 'Practical', TEACHING: 'Teaching practice' } as const;
const hours = (minutes: number) => `${Math.round(minutes / 6) / 10} h`;
const clock = (minutes: number) => new Date(2000, 0, 1, 0, minutes).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
export function classTime(l: { startTime: string | null; minutes: number }) {
  if (!l.startTime) return 'Any time';
  const [h, m] = l.startTime.split(':').map(Number), start = h! * 60 + m!;
  return `${clock(start)} – ${clock(start + l.minutes)}`;
}

/** The course day the class has reached: the last day with attendance, or the next one once that day is complete. */
export function currentCourseDay(lessons: Lesson[], trainees: Trainee[]) {
  const taken = (l: Lesson) => trainees.some((t) => t.marks[l.id]);
  const last = Math.max(0, ...lessons.filter(taken).map((l) => l.dayNumber));
  if (lessons.some((l) => l.dayNumber === last && !taken(l))) return last;
  return lessons.find((l) => l.dayNumber > last)?.dayNumber ?? last;
}

/** Teachers tick who was in each YTTC class. A present trainee gets the hours of that class, an absent one does not. */
export function YttcAttendance({ token, tenantId, courseId, onSaved }: { token: string; tenantId: string; courseId?: string; onSaved?: () => void }) {
  const [courses, setCourses] = useState<{ id: string; name: string }[] | null>(null);
  const [chosen, setChosen] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (courseId) return;
    let alive = true;
    instituteRequest<{ id: string; name: string }[]>('/institute/syllabus/attendance', token, tenantId)
      .then((rows) => { if (alive) { setCourses(rows); setChosen(rows[0]?.id ?? ''); } })
      .catch((e) => { if (alive) setError(e instanceof Error ? e.message : 'Could not load YTTC classes'); });
    return () => { alive = false; };
  }, [courseId, token, tenantId]);

  if (courseId) return <AttendanceSheet key={courseId} courseId={courseId} token={token} tenantId={tenantId} onSaved={onSaved} />;
  if (error) return <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>;
  if (!courses?.length) return null;
  return <section aria-label="Teacher training attendance" className={`${cardStyle} space-y-4`}>
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h2 className="flex items-center gap-2 text-lg font-bold"><GraduationCap className="h-5 w-5 text-emerald-600" aria-hidden />Teacher training (YTTC)</h2>{courses.length === 1 && <p className="text-sm text-stone-500">{courses[0]!.name}</p>}</div>
      {courses.length > 1 && <label className="text-sm font-medium">Course<select value={chosen} onChange={(e) => setChosen(e.target.value)} className={`${inputStyle} mt-1`}>{courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
    </div>
    <AttendanceSheet key={chosen} courseId={chosen} token={token} tenantId={tenantId} />
  </section>;
}

function AttendanceSheet({ courseId, token, tenantId, onSaved }: { courseId: string; token: string; tenantId: string; onSaved?: () => void }) {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [error, setError] = useState('');
  const [day, setDay] = useState(0);
  const [batch, setBatch] = useState('');
  const [openId, setOpenId] = useState('');
  const load = useCallback(async () => {
    try {
      const data = await instituteRequest<Sheet>(`/institute/syllabus/attendance/${courseId}`, token, tenantId);
      setSheet(data); setError('');
      return data;
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load the classes'); return null; }
  }, [courseId, token, tenantId]);
  useEffect(() => {
    let alive = true;
    void load().then((data) => {
      if (!alive || !data) return;
      const current = currentCourseDay(data.lessons, data.trainees);
      setDay(current);
      setOpenId(data.lessons.find((l) => l.dayNumber === current && !data.trainees.some((t) => t.marks[l.id]))?.id ?? '');
    });
    return () => { alive = false; };
  }, [load]);

  if (!sheet) return error ? <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error} <button type="button" className="font-semibold underline" onClick={() => void load()}>Try again</button></p> : <p className="text-sm text-stone-500">Loading classes…</p>;
  if (!sheet.lessons.length) return <p className="text-sm text-stone-500">Add lessons to the course plan first. Each lesson becomes a class here.</p>;
  if (!sheet.trainees.length) return <p className="text-sm text-stone-500">No trainee needs attendance in this course.</p>;
  const days = [...new Set(sheet.lessons.map((l) => l.dayNumber))];
  const batches = [...new Map(sheet.trainees.map((t) => [t.batchId ?? 'none', t.batchName ?? 'No batch']))];
  const trainees = sheet.trainees.filter((t) => !batch || (t.batchId ?? 'none') === batch);
  return <div className="space-y-4">
    <div className="flex flex-wrap items-end gap-3">
      <label className="text-sm font-medium">Course day<select value={day} onChange={(e) => { setDay(Number(e.target.value)); setOpenId(''); }} className={`${inputStyle} mt-1`}>{days.map((d) => <option key={d} value={d}>Day {d}</option>)}</select></label>
      {batches.length > 1 && <label className="text-sm font-medium">Batch<select value={batch} onChange={(e) => setBatch(e.target.value)} className={`${inputStyle} mt-1`}><option value="">All trainees</option>{batches.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>}
      <p className="basis-full text-xs text-stone-500 sm:flex-1 sm:basis-60">Present adds the hours of that class. Absent adds nothing. If a trainee makes up a missed class later, change them to Present with the new date.</p>
    </div>
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    {sheet.lessons.filter((l) => l.dayNumber === day).map((l) => <ClassCard key={`${l.id}:${batch}`} lesson={l} trainees={trainees} today={sheet.today} open={openId === l.id} onToggle={() => setOpenId(openId === l.id ? '' : l.id)}
      save={async (date, marks) => { await instituteRequest(`/institute/syllabus/attendance/${courseId}`, token, tenantId, 'POST', { lessonId: l.id, date, marks }); await load(); onSaved?.(); }} />)}
  </div>;
}

function ClassCard({ lesson: l, trainees, today, open, onToggle, save }: { lesson: Lesson; trainees: Trainee[]; today: string; open: boolean; onToggle: () => void; save: (date: string, marks: { enrollmentId: string; status: string }[]) => Promise<void> }) {
  // Only what was changed here; null means the mark was taken away.
  const [edits, setEdits] = useState<Record<string, Status | null>>({});
  const [date, setDate] = useState(() => trainees.map((t) => t.marks[l.id]?.on).find(Boolean) ?? today);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const saved = (t: Trainee) => t.marks[l.id]?.status ?? null;
  const mark = (t: Trainee) => (t.enrollmentId in edits ? edits[t.enrollmentId]! : saved(t));
  const changed = trainees.filter((t) => mark(t) !== saved(t));
  const count = (s: Status | null) => trainees.filter((t) => saved(t) === s).length;
  const set = (t: Trainee, s: Status) => { setMessage(null); setEdits({ ...edits, [t.enrollmentId]: mark(t) === s ? null : s }); };
  async function submit() {
    setBusy(true); setMessage(null);
    try { await save(date, changed.map((t) => ({ enrollmentId: t.enrollmentId, status: mark(t) ?? 'CLEAR' }))); setEdits({}); setMessage({ ok: true, text: 'Attendance saved. Training hours are updated.' }); }
    catch (e) { setMessage({ ok: false, text: e instanceof Error ? e.message : 'Could not save attendance' }); }
    finally { setBusy(false); }
  }
  const choice = (t: Trainee, s: Status) => { const on = mark(t) === s; return <button type="button" aria-pressed={on} aria-label={`${t.name}: ${s === 'PRESENT' ? 'present' : 'absent'}`} disabled={busy} onClick={() => set(t, s)} className={`inline-flex h-10 items-center gap-1 rounded-xl px-3 text-sm font-semibold transition ${on ? (s === 'PRESENT' ? 'bg-emerald-700 text-white' : 'bg-rose-600 text-white') : 'border border-stone-300 text-stone-600 dark:border-stone-700 dark:text-stone-300'}`}>{s === 'PRESENT' ? <Check size={16} aria-hidden /> : <X size={16} aria-hidden />}{s === 'PRESENT' ? 'Present' : 'Absent'}</button>; };
  return <article className="overflow-hidden rounded-xl border border-stone-200 dark:border-stone-800">
    <button type="button" aria-expanded={open} onClick={onToggle} className="flex w-full flex-wrap items-center gap-3 p-4 text-left">
      <span className="min-w-0 flex-1 basis-48"><strong className="block text-sm">{classTime(l)} · {KIND[l.kind]}</strong><span className="block text-sm text-stone-600 dark:text-stone-300">{l.title} · {hours(l.minutes)}</span></span>
      <span className="flex items-center gap-1.5 text-xs font-semibold">
        {count('PRESENT') + count('ABSENT') > 0 && <><span className="rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-900">{count('PRESENT')} present</span><span className="rounded-full bg-rose-100 px-2 py-0.5 text-rose-900">{count('ABSENT')} absent</span></>}
        {count(null) > 0 && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-900">{count(null)} to mark</span>}
        <ChevronDown size={16} className={`text-stone-400 transition ${open ? 'rotate-180' : ''}`} aria-hidden />
      </span>
    </button>
    {open && <div className="space-y-3 border-t border-stone-200 p-4 dark:border-stone-800">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="text-sm font-medium">Date of class<input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} className={`${inputStyle} mt-1`} /></label>
        <button type="button" disabled={busy} className={secondaryStyle} onClick={() => { setMessage(null); setEdits(Object.fromEntries(trainees.map((t) => [t.enrollmentId, 'PRESENT' as const]))); }}>Mark all present</button>
      </div>
      <ul className="divide-y divide-stone-100 dark:divide-stone-800">{trainees.map((t) => <li key={t.enrollmentId} className="flex flex-wrap items-center gap-2 py-2.5"><span className="min-w-0 flex-1 basis-32"><strong className="block truncate text-sm font-medium">{t.name}</strong><span className="text-xs text-stone-500">{hours(t.attendedMinutes)} attended in total</span></span>{choice(t, 'PRESENT')}{choice(t, 'ABSENT')}</li>)}</ul>
      {message && <p role={message.ok ? 'status' : 'alert'} className={`rounded-xl p-3 text-sm ${message.ok ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-700'}`}>{message.text}</p>}
      <div className="flex justify-end"><button type="button" disabled={busy || !changed.length || !date} className={buttonStyle} onClick={() => void submit()}>{busy ? 'Saving…' : `Save attendance${changed.length ? ` (${changed.length})` : ''}`}</button></div>
    </div>}
  </article>;
}
