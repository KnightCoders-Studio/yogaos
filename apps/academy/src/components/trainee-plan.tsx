'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Award, BookOpen, Check, CheckCircle2, ChevronDown, Dumbbell, ExternalLink, FileText, Flame, LockKeyhole, Presentation, Target, XCircle } from 'lucide-react';
import { getApiClient } from '@yogaos/api-client';
import { buttonStyle, cardStyle, instituteRequest, secondaryStyle } from '../lib/institute-api';

type Kind = 'THEORY' | 'PRACTICAL' | 'TEACHING';
type Lesson = {
  id: string; dayNumber: number; date: string | null; startTime: string | null; kind: Kind; title: string; minutes: number; open: boolean; attendance: 'PRESENT' | 'ABSENT' | null; attendedOn: string | null;
  notes: string | null; linkUrl: string | null; media: { title: string; type: string; url: string | null } | null; sequence: { title: string; steps: { title: string; durationMs: number }[] } | null;
};
type Plan = {
  enrollmentId: string; courseName: string; status: string; certificateNumber: string | null; requiredMinutes: number; verifiedMinutes: number; plannedMinutes: number; missedMinutes: number; attendancePercent: number;
  currentDay: number | null; streak: { current: number; best: number }; attendedToday: number; canClaimCertificate: boolean;
  checks: { key: string; label: string; done: boolean; detail: string }[]; lessons: Lesson[];
};
const PATH = '/public/institute/student/plan';
const KINDS: Record<Kind, { label: string; icon: typeof BookOpen; tone: string; bar: string }> = {
  THEORY: { label: 'Theory', icon: BookOpen, tone: 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200', bar: 'bg-sky-600' },
  PRACTICAL: { label: 'Practical', icon: Dumbbell, tone: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200', bar: 'bg-emerald-600' },
  TEACHING: { label: 'Teaching practice', icon: Presentation, tone: 'bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-200', bar: 'bg-violet-600' },
};
const h = (minutes: number) => `${Math.round(minutes / 6) / 10}`;
const pct = (n: number, d: number) => d > 0 ? Math.min(100, Math.floor((n * 100) / d)) : 0;
const clock = (minutes: number) => new Date(2000, 0, 1, 0, minutes).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
const classTime = (start: string, minutes: number) => { const [hh, mm] = start.split(':').map(Number), from = hh! * 60 + mm!; return `${clock(from)} – ${clock(from + minutes)}`; };
/** Date of a course day, from its next class: "Mon, 28 Dec". Empty once the day is over. */
const dayDate = (rows: Lesson[]) => { const d = rows.find((l) => l.date && !l.attendance)?.date; return d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) : ''; };
const total = (rows: Lesson[]) => rows.reduce((n, l) => n + l.minutes, 0);
const mmss = (ms: number) => ms >= 60000 ? `${Math.round(ms / 6000) / 10} min` : `${Math.round(ms / 1000)} sec`;

/** Course progress, today's lessons, full syllabus and certificate of an enrolled YTTC trainee. */
export function TraineePlan({ token }: { token: string }) {
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { setPlans(await instituteRequest<Plan[]>(PATH, token)); setError(''); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not load your course'); }
  }, [token]);
  useEffect(() => {
    void load();
    const refresh = () => void load();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [load]);
  if (error && !plans) return <p role="alert" className={`${cardStyle} text-sm text-rose-700`}>{error} <button type="button" className="font-semibold underline" onClick={() => void load()}>Try again</button></p>;
  return <>{plans?.map((plan) => <CoursePlan key={plan.enrollmentId} plan={plan} token={token} reload={load} />)}</>;
}

function CoursePlan({ plan, token, reload }: { plan: Plan; token: string; reload: () => Promise<void> }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const act = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key); setError('');
    try { await fn(); await reload(); } catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong'); } finally { setBusy(''); }
  };
  const openFile = (l: Lesson) => {
    // Open the tab now: browsers block pop-ups opened after a wait.
    const tab = window.open('', '_blank');
    void act(`file${l.id}`, async () => {
      const res = await fetch(`${getApiClient().getBaseUrl()}${PATH}/lessons/${l.id}/file`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
      if (!res.ok) { tab?.close(); throw new Error('This file could not be opened. Please tell your studio.'); }
      const url = URL.createObjectURL(await res.blob());
      if (tab) tab.location.href = url; else window.location.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    });
  };

  const { lessons } = plan;
  const attended = lessons.filter((l) => l.attendance === 'PRESENT'), missed = lessons.filter((l) => l.attendance === 'ABSENT'), percent = pct(plan.verifiedMinutes, plan.requiredMinutes);
  const today = lessons.filter((l) => l.dayNumber === plan.currentDay), left = today.filter((l) => !l.attendance);
  const dayNumbers = [...new Set(lessons.map((l) => l.dayNumber))];
  const weeks = [...new Set(dayNumbers.map((d) => Math.ceil(d / 7)))];
  const daysDone = dayNumbers.filter((d) => lessons.every((l) => l.dayNumber !== d || l.attendance)).length;
  const row = (l: Lesson) => <LessonRow key={l.id} lesson={l} busy={busy} onFile={() => openFile(l)} />;

  return <section id="course-plan" aria-label={plan.courseName} className="space-y-5 scroll-mt-28">
    <div className="flex flex-wrap items-end justify-between gap-2"><div><p className="text-xs font-semibold uppercase tracking-widest text-emerald-700 dark:text-emerald-300">My course</p><h2 className="mt-1 font-serif text-3xl">{plan.courseName}</h2></div>{lessons.length > 0 && <p className="text-sm text-stone-500">Day {daysDone} of {dayNumbers.length} complete</p>}</div>
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}

    {!lessons.length ? <p className={`${cardStyle} text-sm text-stone-600 dark:text-stone-300`}>You are enrolled. Your studio is preparing the syllabus; your lessons will appear here.</p> : <>
      <div id="rewards" className="grid gap-4 scroll-mt-28 lg:grid-cols-[1.3fr_1fr_1fr]">
        <article className={cardStyle}>
          <div className="flex items-center gap-5">
            <div role="progressbar" aria-label="Training hours attended" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="grid h-28 w-28 shrink-0 place-items-center rounded-full" style={{ background: `conic-gradient(#059669 ${percent}%, rgba(120,113,108,.2) 0)` }}><span className="grid h-20 w-20 place-items-center rounded-full bg-white text-2xl font-bold tabular-nums dark:bg-stone-900">{percent}%</span></div>
            <dl className="grid flex-1 gap-2 text-sm"><div><dt className="text-xs text-stone-500">Attended</dt><dd className="text-xl font-semibold">{h(plan.verifiedMinutes)} h</dd></div><div><dt className="text-xs text-stone-500">Remaining</dt><dd className="text-xl font-semibold">{h(Math.max(0, plan.requiredMinutes - plan.verifiedMinutes))} h</dd></div></dl>
          </div>
          <p className="mt-4 text-xs leading-5 text-stone-500">{attended.length} class{attended.length === 1 ? '' : 'es'} attended · {missed.length} missed{missed.length > 0 ? ` (${h(plan.missedMinutes)} h not counted)` : ''}{attended.length + missed.length > 0 ? ` · ${plan.attendancePercent}% attendance` : ''}. Your teacher takes attendance in each class; ask them about making up a missed one.</p>
        </article>
        <article className={cardStyle}><p className="flex items-center gap-2 text-sm font-semibold"><Target size={18} className="text-emerald-600" aria-hidden />{plan.currentDay === null ? 'All classes held' : `Day ${plan.currentDay} classes`}</p>
          {plan.currentDay === null ? <p className="mt-3 text-sm text-stone-600 dark:text-stone-300">Attendance is complete for every class.</p> : <><p className="mt-3 text-3xl font-bold tabular-nums">{today.length - left.length}/{today.length}</p><p className="text-xs text-stone-500">{h(total(left))} h still to attend</p><div className="mt-3 h-2 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-800"><div className="h-full rounded-full bg-emerald-600" style={{ width: `${pct(today.length - left.length, today.length)}%` }} /></div></>}</article>
        <article className={cardStyle}><p className="flex items-center gap-2 text-sm font-semibold"><Flame size={18} className="text-amber-600" aria-hidden />Streak</p><p className="mt-3 text-3xl font-bold tabular-nums">{plan.streak.current} day{plan.streak.current === 1 ? '' : 's'}</p><p className="text-xs text-stone-500">Best: {plan.streak.best} · {plan.attendedToday ? `${plan.attendedToday} class${plan.attendedToday === 1 ? '' : 'es'} attended today` : 'Attend a class today to continue'}</p></article>
      </div>

      <article className={cardStyle}><h3 className="text-lg font-semibold">Hours by part</h3><div className="mt-4 grid gap-4 sm:grid-cols-3">{(Object.keys(KINDS) as Kind[]).map((k) => { const rows = lessons.filter((l) => l.kind === k), did = total(rows.filter((l) => l.attendance === 'PRESENT')), all = total(rows); return all ? <div key={k}><div className="mb-1.5 flex justify-between gap-2 text-sm"><span>{KINDS[k].label}</span><strong className="tabular-nums">{h(did)}/{h(all)} h</strong></div><div className="h-2 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-800"><div className={`h-full rounded-full ${KINDS[k].bar}`} style={{ width: `${pct(did, all)}%` }} /></div></div> : null; })}</div></article>

      {plan.currentDay !== null && <article className={cardStyle}><h3 className="text-lg font-semibold">Day {plan.currentDay} lessons{dayDate(today) && ` · ${dayDate(today)}`}</h3><p className="mt-1 text-xs text-stone-500">Your teacher marks you present in each class, and its hours are added here. The next day opens when this day is complete. If a class day is not held, the dates after it move.</p><ul className="mt-3 divide-y divide-stone-100 dark:divide-stone-800">{today.map(row)}</ul></article>}

      <article className={cardStyle}><h3 className="text-lg font-semibold">Full syllabus</h3><div className="mt-3 space-y-2">{weeks.map((w) => {
        const rows = lessons.filter((l) => Math.ceil(l.dayNumber / 7) === w), did = rows.filter((l) => l.attendance === 'PRESENT').length;
        return <details key={w} className="rounded-xl border border-stone-200 dark:border-stone-800"><summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 text-sm"><strong>Week {w}</strong><span className="text-stone-500">{did}/{rows.length} attended · {h(total(rows))} h</span><ChevronDown size={16} className="ml-auto text-stone-400" aria-hidden /></summary>
          <div className="space-y-4 border-t border-stone-200 p-4 dark:border-stone-800">{dayNumbers.filter((d) => Math.ceil(d / 7) === w).map((d) => <div key={d}><h4 className="flex items-center gap-2 text-sm font-bold">Day {d}{dayDate(rows.filter((l) => l.dayNumber === d)) && <span className="font-normal text-stone-500">{dayDate(rows.filter((l) => l.dayNumber === d))}</span>}{!lessons.find((l) => l.dayNumber === d)!.open && <span className="inline-flex items-center gap-1 text-xs font-normal text-stone-500"><LockKeyhole size={12} aria-hidden />Opens after the earlier days</span>}</h4><ul className="divide-y divide-stone-100 dark:divide-stone-800">{rows.filter((l) => l.dayNumber === d).map(row)}</ul></div>)}</div>
        </details>;
      })}</div></article>
    </>}

    <article className={`rounded-2xl border p-5 sm:p-6 ${plan.certificateNumber || plan.canClaimCertificate ? 'border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/30' : 'border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900'}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-lg font-semibold">{plan.certificateNumber || plan.canClaimCertificate ? <Award size={20} className="text-amber-700" aria-hidden /> : <LockKeyhole size={18} className="text-stone-500" aria-hidden />}Certificate {plan.certificateNumber ? 'ready' : plan.canClaimCertificate ? 'unlocked' : 'locked'}</h3>
        {plan.certificateNumber ? <Link className={buttonStyle} href={`/certificate/${encodeURIComponent(plan.certificateNumber)}`}>View certificate</Link>
          : plan.canClaimCertificate ? <button type="button" disabled={!!busy} className={buttonStyle} onClick={() => void act('certificate', () => instituteRequest(`${PATH}/certificate/${plan.enrollmentId}`, token, null, 'POST', {}))}>Get my certificate</button>
            : <span className="text-sm text-stone-500">{plan.checks.filter((c) => c.done).length}/{plan.checks.length} complete</span>}
      </div>
      {!plan.certificateNumber && <ul className="mt-4 grid gap-2 sm:grid-cols-2">{plan.checks.map((c) => <li key={c.key} className="flex items-start gap-2 text-sm"><span className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full ${c.done ? 'bg-emerald-600 text-white' : 'border border-stone-300 dark:border-stone-600'}`}>{c.done && <Check size={13} aria-hidden />}</span><span><strong className="font-medium">{c.label}</strong><span className="sr-only">{c.done ? ' (complete)' : ' (not complete)'}</span><span className="block text-xs text-stone-500">{c.detail}</span></span></li>)}</ul>}
    </article>
  </section>;
}

function LessonRow({ lesson: l, busy, onFile }: { lesson: Lesson; busy: string; onFile: () => void }) {
  const { label, icon: Icon, tone } = KINDS[l.kind];
  return <li className={`py-3 ${l.open ? '' : 'opacity-60'}`}>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <div className="min-w-0 flex-1 basis-52"><p className="text-sm font-medium">{l.title}</p><p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-stone-500"><span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold ${tone}`}><Icon size={12} aria-hidden />{label}</span>{l.startTime ? `${classTime(l.startTime, l.minutes)} · ` : ''}{h(l.minutes)} h</p></div>
      {l.attendance ? <span className={`inline-flex items-center gap-1 text-xs font-semibold ${l.attendance === 'PRESENT' ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'}`}>{l.attendance === 'PRESENT' ? <CheckCircle2 size={15} aria-hidden /> : <XCircle size={15} aria-hidden />}{l.attendance === 'PRESENT' ? 'Present' : 'Absent'}{l.attendedOn && <span className="font-normal text-stone-500">{l.attendedOn.split('-').reverse().join('/')}</span>}</span>
        : l.open ? <span className="text-xs text-stone-500">Not marked yet</span>
          : <LockKeyhole size={15} className="text-stone-400" aria-label="Locked" />}
    </div>
    {l.notes && <p className="mt-2 whitespace-pre-line text-sm text-stone-600 dark:text-stone-300">{l.notes}</p>}
    {(l.media || l.linkUrl) && <div className="mt-2 flex flex-wrap gap-2">
      {l.media && !l.media.url && <button type="button" className={secondaryStyle} disabled={!!busy} onClick={onFile}><FileText size={15} aria-hidden />{l.media.title}</button>}
      {l.linkUrl && <a className={secondaryStyle} href={l.linkUrl} target="_blank" rel="noreferrer"><ExternalLink size={15} aria-hidden />Open link</a>}
    </div>}
    {l.media?.url && (l.media.type === 'VIDEO' ? <video controls preload="none" src={l.media.url} aria-label={l.media.title} className="mt-3 max-h-80 w-full rounded-xl bg-black" /> : l.media.type === 'AUDIO' ? <audio controls preload="none" src={l.media.url} aria-label={l.media.title} className="mt-3 w-full" /> : <img src={l.media.url} alt={l.media.title} loading="lazy" className="mt-3 max-h-80 rounded-xl" />)}
    {l.sequence && <details className="mt-3 rounded-xl bg-stone-50 px-4 py-3 text-sm dark:bg-stone-800/60"><summary className="cursor-pointer font-medium">Practice sequence: {l.sequence.title}</summary>{l.sequence.steps.length ? <ol className="mt-2 max-h-72 list-decimal space-y-1 overflow-y-auto pl-5">{l.sequence.steps.map((s, i) => <li key={i}>{s.title}{s.durationMs > 0 && <span className="text-xs text-stone-500"> · {mmss(s.durationMs)}</span>}</li>)}</ol> : <p className="mt-2 text-stone-500">No steps listed.</p>}</details>}
  </li>;
}
