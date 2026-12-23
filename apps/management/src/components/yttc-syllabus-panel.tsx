'use client';

import Link from 'next/link';
import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, Check, Dumbbell, Pencil, Plus, Presentation, Trash2 } from 'lucide-react';
import { buttonStyle, cardStyle, inputStyle, instituteRequest, secondaryStyle } from '../lib/institute-api';

type Kind = 'THEORY' | 'PRACTICAL' | 'TEACHING';
type Lesson = { id: string; dayNumber: number; startTime: string | null; kind: Kind; title: string; notes: string | null; minutes: number; linkUrl: string | null; sequenceId: string | null; sequenceTitle: string | null; mediaAssetId: string | null; mediaTitle: string | null };
type Trainee = { enrollmentId: string; studentName: string; status: string; verifiedMinutes: number; certificateNumber: string | null; checks: { key: string; label: string; done: boolean; detail: string }[]; records: { lessonId: string; done: boolean; doneAt: string | null; verified: boolean }[] };
type Workspace = { course: { id: string; name: string; hours: number; durationDays: number }; lessons: Lesson[]; sequences: { id: string; title: string }[]; media: { id: string; title: string; mediaType: string }[]; trainees: Trainee[] };

const KINDS: Record<Kind, { label: string; icon: typeof BookOpen; tone: string }> = {
  THEORY: { label: 'Theory', icon: BookOpen, tone: 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200' },
  PRACTICAL: { label: 'Practical', icon: Dumbbell, tone: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200' },
  TEACHING: { label: 'Teaching practice', icon: Presentation, tone: 'bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-200' },
};
const hours = (minutes: number) => `${Math.round(minutes / 6) / 10} h`;
const time = (t: string | null) => t ? new Date(`2000-01-01T${t}:00`).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : 'Any time';
const sum = (rows: Lesson[]) => rows.reduce((n, l) => n + l.minutes, 0);

function KindBadge({ kind }: { kind: Kind }) {
  const { label, icon: Icon, tone } = KINDS[kind];
  return <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${tone}`}><Icon size={12} aria-hidden />{label}</span>;
}

/** Plan a YTTC course day by day (theory, practical, teaching practice) and verify each trainee's lessons. */
export function YttcSyllabusPanel({ token, tenantId }: { token: string; tenantId: string }) {
  // Every YTTC course, also those closed for admissions: their trainees still need a syllabus.
  const [courses, setCourses] = useState<{ id: string; name: string }[] | null>(null);
  const [courseId, setCourseId] = useState('');
  const [data, setData] = useState<Workspace | null>(null);
  const [tab, setTab] = useState<'plan' | 'trainees'>('plan');
  const [editing, setEditing] = useState<Partial<Lesson> | null>(null);
  const [openTrainee, setOpenTrainee] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    let alive = true;
    instituteRequest<{ id: string; name: string; kind: string; status: string }[]>('/institute/courses?page=1', token, tenantId)
      .then((rows) => {
        if (!alive) return;
        const list = rows.filter((c) => c.kind === 'YTTC').sort((a, b) => Number(b.status === 'OPEN') - Number(a.status === 'OPEN'));
        setCourses(list);
        setCourseId(list[0]?.id ?? '');
      })
      .catch((e) => { if (alive) { setCourses([]); setError(e instanceof Error ? e.message : 'Could not load courses'); } });
    return () => { alive = false; };
  }, [token, tenantId]);

  const load = useCallback(async () => {
    if (!courseId) return;
    try { setData(await instituteRequest<Workspace>(`/institute/syllabus/${courseId}`, token, tenantId)); setError(''); }
    catch (e) { setData(null); setError(e instanceof Error ? e.message : 'Could not load the syllabus'); }
  }, [courseId, token, tenantId]);
  useEffect(() => { setData(null); setEditing(null); void load(); }, [load]);

  const run = async (path: string, method: string, body: unknown, done: string) => {
    setBusy(true); setError(''); setMessage('');
    try { await instituteRequest(`/institute/syllabus/${path}`, token, tenantId, method, body); setMessage(done); await load(); return true; }
    catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong'); return false; }
    finally { setBusy(false); }
  };

  const days = useMemo(() => {
    const map = new Map<number, Lesson[]>();
    for (const l of data?.lessons ?? []) map.set(l.dayNumber, [...(map.get(l.dayNumber) ?? []), l]);
    return [...map];
  }, [data]);
  const weeks = useMemo(() => {
    const map = new Map<number, [number, Lesson[]][]>();
    for (const d of days) { const w = Math.ceil(d[0] / 7); map.set(w, [...(map.get(w) ?? []), d]); }
    return [...map];
  }, [days]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget), v = (k: string) => String(f.get(k) ?? '');
    const body = { dayNumber: Number(v('dayNumber')), minutes: Math.round(Number(v('hours')) * 60), kind: v('kind'), title: v('title'), startTime: v('startTime'), notes: v('notes'), sequenceId: v('sequenceId'), mediaAssetId: v('mediaAssetId'), linkUrl: v('linkUrl') };
    const saved = editing?.id
      ? await run(`lessons/${editing.id}`, 'PATCH', body, 'Lesson updated.')
      : await run(`${courseId}/lessons`, 'POST', body, `Lesson added to day ${body.dayNumber}.`);
    if (saved) setEditing(null);
  }

  if (!courses) return <section className={cardStyle}><p className="text-sm text-stone-500">Loading syllabus…</p></section>;
  if (!courses.length && error) return <section className={cardStyle}><p role="alert" className="text-sm text-red-700">{error}</p></section>;
  if (!courses.length) return <section className={cardStyle}><p className="text-sm text-stone-600">Create a YTTC course first, then plan its syllabus here. <Link className="font-semibold underline" href="/institute">Open Institute Management</Link></p></section>;

  const planned = sum(data?.lessons ?? []), required = (data?.course.hours ?? 0) * 60;
  const lastDay = days.at(-1)?.[0] ?? 0;
  const waiting = (t: Trainee) => t.records.filter((r) => r.done && !r.verified).length;
  const totalWaiting = data?.trainees.reduce((n, t) => n + waiting(t), 0) ?? 0;

  const form = editing && <form key={editing.id ?? `new-${editing.dayNumber}`} onSubmit={(e) => void save(e)} className="grid gap-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 sm:grid-cols-2 lg:grid-cols-4 dark:border-emerald-900 dark:bg-emerald-950/20">
    <h3 className="font-semibold sm:col-span-2 lg:col-span-4">{editing.id ? 'Edit lesson' : 'New lesson'}</h3>
    <label className="text-sm font-medium">Type<select name="kind" defaultValue={editing.kind ?? 'THEORY'} className={`${inputStyle} mt-1`}>{Object.entries(KINDS).map(([k, x]) => <option key={k} value={k}>{x.label}</option>)}</select></label>
    <label className="text-sm font-medium">Course day<input name="dayNumber" type="number" min={1} max={400} required defaultValue={editing.dayNumber ?? 1} className={`${inputStyle} mt-1`} /></label>
    <label className="text-sm font-medium">Start time<input name="startTime" type="time" defaultValue={editing.startTime ?? ''} className={`${inputStyle} mt-1`} /></label>
    <label className="text-sm font-medium">Hours<input name="hours" type="number" min={0.25} max={12} step={0.25} required defaultValue={(editing.minutes ?? 60) / 60} className={`${inputStyle} mt-1`} /></label>
    <label className="text-sm font-medium sm:col-span-2">Topic<input name="title" required minLength={2} maxLength={200} autoFocus defaultValue={editing.title ?? ''} placeholder="e.g. Bones and joints" className={`${inputStyle} mt-1`} /></label>
    <label className="text-sm font-medium">Practice sequence<select name="sequenceId" defaultValue={editing.sequenceId ?? ''} className={`${inputStyle} mt-1`}><option value="">None</option>{data?.sequences.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</select></label>
    <label className="text-sm font-medium">PDF, video or audio<select name="mediaAssetId" defaultValue={editing.mediaAssetId ?? ''} className={`${inputStyle} mt-1`}><option value="">None</option>{data?.media.map((m) => <option key={m.id} value={m.id}>{m.title} · {m.mediaType.toLowerCase()}</option>)}</select></label>
    <label className="text-sm font-medium sm:col-span-2">Notes for the trainee<textarea name="notes" rows={2} maxLength={4000} defaultValue={editing.notes ?? ''} className={`${inputStyle} mt-1`} /></label>
    <label className="text-sm font-medium sm:col-span-2">Web link (optional)<input name="linkUrl" type="url" defaultValue={editing.linkUrl ?? ''} placeholder="https://" className={`${inputStyle} mt-1`} /></label>
    <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-4">
      <button type="submit" disabled={busy} className={buttonStyle}>{editing.id ? 'Save changes' : 'Add lesson'}</button>
      <button type="button" onClick={() => setEditing(null)} className={secondaryStyle}>Cancel</button>
      <p className="text-xs text-stone-500">Sequences come from the Sequence Studio (publish them first). Files come from your <Link href="/media-library" className="underline">Media library</Link>.</p>
    </div>
  </form>;

  return <section className={`${cardStyle} space-y-5 animate-tab-enter`}>
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h2 className="text-xl font-bold">Syllabus & progress</h2><p className="mt-1 text-sm text-stone-500">Plan each course day, then verify what trainees complete. Verified hours count towards the certificate.</p></div>
      {courses.length > 1 && <label className="text-sm font-medium">Course<select value={courseId} onChange={(e) => setCourseId(e.target.value)} className={`${inputStyle} mt-1`}>{courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
    </div>
    <div className="flex gap-2" role="tablist" aria-label="Syllabus sections">
      {([['plan', 'Course plan'], ['trainees', totalWaiting ? `Trainees · ${totalWaiting} to verify` : `Trainees (${data?.trainees.length ?? 0})`]] as const).map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => { setTab(id); setMessage(''); }} className={`rounded-full px-4 py-2 text-sm font-semibold ${tab === id ? 'bg-emerald-700 text-white' : 'bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-200'}`}>{label}</button>)}
    </div>
    {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    {message && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">{message}</p>}
    {!data && !error && <p className="text-sm text-stone-500">Loading syllabus…</p>}

    {data && tab === 'plan' && <>
      <div className="rounded-xl bg-stone-50 p-4 dark:bg-stone-800/60">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><strong>{hours(planned)} planned of {data.course.hours} h</strong><span className="text-stone-500">{days.length} teaching days · {data.lessons.length} lessons</span></div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-700"><div className="h-full rounded-full bg-emerald-600" style={{ width: `${required ? Math.min(100, (planned * 100) / required) : 0}%` }} /></div>
        <div className="mt-3 flex flex-wrap gap-3 text-xs">{(Object.keys(KINDS) as Kind[]).map((k) => <span key={k} className="inline-flex items-center gap-1.5"><KindBadge kind={k} />{hours(sum(data.lessons.filter((l) => l.kind === k)))}</span>)}</div>
        {planned > 0 && planned < required && <p className="mt-3 text-xs font-medium text-amber-800 dark:text-amber-300">Add {hours(required - planned)} more. The certificate needs all {data.course.hours} hours.</p>}
      </div>

      {!data.lessons.length && !editing && <div className="rounded-xl border border-dashed border-stone-300 p-6 text-center dark:border-stone-700">
        <p className="font-semibold">No syllabus yet</p>
        <p className="mx-auto mt-1 max-w-lg text-sm text-stone-500">{data.course.hours === 200 ? 'Start with a ready-made 200-hour plan (25 days, 8 hours a day: practical, theory and teaching practice) and change anything you like.' : 'Add the first lesson. Each day can have theory, practical and teaching practice.'}</p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          {data.course.hours === 200 && <button type="button" disabled={busy} className={buttonStyle} onClick={() => void run(`${courseId}/template`, 'POST', {}, 'The 200-hour syllabus is ready. Edit any lesson to suit your course.')}>Use the 200-hour syllabus</button>}
          <button type="button" className={secondaryStyle} onClick={() => setEditing({ dayNumber: 1 })}>Add my own lesson</button>
        </div>
      </div>}
      {editing && !editing.id && form}
      {data.lessons.length > 0 && !editing && <button type="button" className={buttonStyle} onClick={() => setEditing({ dayNumber: lastDay + 1 })}><Plus size={16} aria-hidden />Add a day</button>}

      {weeks.map(([week, list], i) => <details key={week} open={i === 0} className="rounded-xl border border-stone-200 dark:border-stone-800">
        <summary className="cursor-pointer px-4 py-3 font-semibold">Week {week} <span className="ml-1 text-xs font-normal text-stone-500">Day {list[0]![0]}–{list.at(-1)![0]} · {hours(sum(list.flatMap((d) => d[1])))}</span></summary>
        <div className="space-y-4 border-t border-stone-200 p-4 dark:border-stone-800">{list.map(([day, lessons]) => <div key={day}>
          <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-bold">Day {day} <span className="font-normal text-stone-500">· {hours(sum(lessons))}</span></h3><button type="button" onClick={() => setEditing({ dayNumber: day })} className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300"><Plus size={13} aria-hidden />Add to day {day}</button></div>
          <ul className="mt-2 divide-y divide-stone-100 rounded-lg border border-stone-100 dark:divide-stone-800 dark:border-stone-800">{lessons.map((l) => <li key={l.id} className="p-3">
            {editing?.id === l.id ? form : <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="w-20 shrink-0 text-xs tabular-nums text-stone-500">{time(l.startTime)}</span><KindBadge kind={l.kind} />
              <span className="min-w-0 basis-full text-sm font-medium sm:flex-1 sm:basis-0">{l.title}{(l.sequenceTitle || l.mediaTitle || l.linkUrl) && <span className="block text-xs font-normal text-stone-500">{[l.sequenceTitle && `Sequence: ${l.sequenceTitle}`, l.mediaTitle && `File: ${l.mediaTitle}`, l.linkUrl && 'Web link'].filter(Boolean).join(' · ')}</span>}</span>
              <span className="text-xs text-stone-500">{hours(l.minutes)}</span>
              <button type="button" aria-label={`Edit ${l.title}`} onClick={() => setEditing(l)} className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"><Pencil size={15} /></button>
              <button type="button" aria-label={`Delete ${l.title}`} disabled={busy} onClick={() => { if (window.confirm(`Delete "${l.title}" from day ${day}?`)) void run(`lessons/${l.id}`, 'DELETE', undefined, 'Lesson deleted.'); }} className="rounded-lg p-1.5 text-stone-500 hover:bg-rose-50 hover:text-rose-700"><Trash2 size={15} /></button>
            </div>}
          </li>)}</ul>
        </div>)}</div>
      </details>)}
    </>}

    {data && tab === 'trainees' && (data.trainees.length ? <div className="space-y-3">{data.trainees.map((t) => {
      const rec = new Map(t.records.map((r) => [r.lessonId, r])), ready = data.lessons.filter((l) => rec.get(l.id)?.done && !rec.get(l.id)?.verified);
      const doneCount = data.lessons.filter((l) => rec.get(l.id)?.done).length, open = openTrainee === t.enrollmentId, locked = !!t.certificateNumber || t.status !== 'ACTIVE';
      const verify = (ids: string[], verified: boolean, done: string) => void run(`enrollments/${t.enrollmentId}/verify`, 'POST', { lessonIds: ids, verified }, done);
      return <article key={t.enrollmentId} className="rounded-xl border border-stone-200 p-4 dark:border-stone-800">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div><h3 className="font-semibold">{t.studentName}</h3><p className="text-xs text-stone-500">{doneCount}/{data.lessons.length} lessons done · {hours(t.verifiedMinutes)} of {data.course.hours} h verified</p></div>
          <span className={`rounded-full px-2 py-1 text-xs font-semibold ${t.certificateNumber ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900'}`}>{t.certificateNumber ? 'Certified' : 'In training'}</span>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-700"><div className="h-full rounded-full bg-emerald-600" style={{ width: `${required ? Math.min(100, (t.verifiedMinutes * 100) / required) : 0}%` }} /></div>
        <ul className="mt-3 grid gap-1.5 text-xs sm:grid-cols-2 lg:grid-cols-3">{t.checks.map((c) => <li key={c.key} className="flex items-center gap-2"><span className={`grid h-4 w-4 shrink-0 place-items-center rounded-full ${c.done ? 'bg-emerald-600 text-white' : 'border border-stone-300'}`}>{c.done && <Check size={11} aria-hidden />}</span><span><strong>{c.label}</strong> · {c.detail}<span className="sr-only">{c.done ? ' (met)' : ' (not met)'}</span></span></li>)}</ul>
        <div className="mt-4 flex flex-wrap gap-2">
          {!locked && ready.length > 0 && <button type="button" disabled={busy} className={buttonStyle} onClick={() => verify(ready.map((l) => l.id), true, `${ready.length} lesson${ready.length === 1 ? '' : 's'} verified for ${t.studentName}.`)}>Verify {ready.length} done</button>}
          <button type="button" aria-expanded={open} className={secondaryStyle} onClick={() => setOpenTrainee(open ? '' : t.enrollmentId)}>{open ? 'Hide lessons' : 'Check lesson by lesson'}</button>
          <Link href={`/institute?section=enrollments&courseId=${data.course.id}&enrollmentId=${t.enrollmentId}`} className={secondaryStyle}>Exams & assignments</Link>
        </div>
        {open && <div className="mt-4 max-h-96 space-y-3 overflow-y-auto border-t border-stone-200 pt-3 dark:border-stone-800">{days.map(([day, lessons]) => <div key={day}>
          <h4 className="text-xs font-bold text-stone-500">Day {day}</h4>
          <ul>{lessons.map((l) => { const r = rec.get(l.id); return <li key={l.id} className="flex flex-wrap items-center gap-2 py-1.5 text-sm"><KindBadge kind={l.kind} /><span className="min-w-0 flex-1">{l.title}</span><span className="text-xs text-stone-500">{r?.verified ? 'Verified' : r?.done ? 'Marked done' : 'Not done'}</span>
            {!locked && !r?.verified && <button type="button" disabled={busy} onClick={() => verify([l.id], true, 'Lesson verified.')} className="rounded-lg bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-800">Verify</button>}
            {!locked && r?.done && <button type="button" disabled={busy} onClick={() => verify([l.id], false, 'Lesson sent back to the trainee.')} className="rounded-lg bg-rose-50 px-2 py-1 text-xs font-semibold text-rose-700">Not done</button>}
          </li>; })}</ul>
        </div>)}</div>}
      </article>;
    })}</div> : <p className="py-6 text-center text-sm text-stone-500">No trainee is enrolled in this course yet. They appear here once you confirm their course payment.</p>)}
  </section>;
}
