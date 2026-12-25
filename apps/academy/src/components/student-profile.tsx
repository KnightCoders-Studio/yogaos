'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import type { StudentAttendanceView } from '@yogaos/contracts';
import { Award, Camera, Check, ChevronRight, Flame, Pencil, Trophy } from 'lucide-react';
import { getApiClient } from '@yogaos/api-client';
import { Loader, Toast, type StudentV2DashboardData } from '@yogaos/ui';
import { useAuth } from '../context/auth-context';
import { buttonStyle, cardStyle, inputStyle, instituteRequest, secondaryStyle } from '../lib/institute-api';
import { readOwnerView } from '../lib/owner-view';
import { dateShift, studioDate } from '../lib/practice-analytics';
import { smallCopy } from '../lib/small-photo';
import { profileChanged, useStudentProfile } from '../lib/student-profile';
import { useAcademyAccess } from './academy-access';
import { AttendanceCard } from './attendance-card';
import { StudentAvatar } from './student-avatar';

type Course = { id: string; name: string; detail: string; status: string; percent?: number };
type Progress = { current: number; best: number; classes: number; days: Set<string>; badges: string[]; courses: Course[] };
type Plan = { enrollmentId: string; courseName: string; status: string; requiredMinutes: number; verifiedMinutes: number; streak: { current: number; best: number }; lessons: { attendance: 'PRESENT' | 'ABSENT' | null; attendedOn: string | null }[] };

const STATUS: Record<string, string> = { ACTIVE: 'Active', PAUSED: 'Paused', COMPLETED: 'Completed', CANCELLED: 'Ended', WITHDRAWN: 'Ended' };
const hours = (minutes: number) => `${Math.round(minutes / 6) / 10}`;
const monthYear = (iso: string, timeZone: string) => new Date(iso).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone });

async function loadProgress(token: string, trainee: boolean): Promise<Progress> {
  if (trainee) {
    const plans = await instituteRequest<Plan[]>('/public/institute/student/plan', token);
    const attended = plans.flatMap((p) => p.lessons).filter((l) => l.attendance === 'PRESENT');
    return {
      current: Math.max(0, ...plans.map((p) => p.streak.current)), best: Math.max(0, ...plans.map((p) => p.streak.best)), classes: attended.length,
      days: new Set(attended.flatMap((l) => l.attendedOn ? [l.attendedOn.slice(0, 10)] : [])), badges: [],
      courses: plans.map((p) => ({ id: p.enrollmentId, name: p.courseName, detail: `${hours(p.verifiedMinutes)} of ${hours(p.requiredMinutes)} hours done`, status: p.status, percent: p.requiredMinutes > 0 ? Math.min(100, Math.floor((p.verifiedMinutes * 100) / p.requiredMinutes)) : 0 })),
    };
  }
  const [{ practice, rewards }, dashboard] = await Promise.all([
    getApiClient().getStudentEngagementBundle(token),
    getApiClient().getStudentV2Dashboard(token) as Promise<StudentV2DashboardData>,
  ]);
  return {
    current: practice.currentStreakDays, best: practice.bestStreakDays, classes: practice.completedClassesCount,
    days: new Set(practice.entries.map((e) => e.practiceDate.slice(0, 10))), badges: rewards.map((r) => r.badgeTitle),
    courses: dashboard.enrollments.map((e) => ({ id: e.id, name: e.batchName, detail: [e.pricingPackageLabel, e.defaultTeacherName && `Teacher: ${e.defaultTeacherName}`, e.branchName].filter(Boolean).join(' · '), status: e.status })),
  };
}

/** The student's own page: photo and name they can change, streak, and the courses they are in. */
export function StudentProfile() {
  const { user } = useAuth();
  const { role } = useAcademyAccess();
  const { token, profile } = useStudentProfile();
  const [progress, setProgress] = useState<Progress | null>(null);
  const [attendance, setAttendance] = useState<StudentAttendanceView | null>(null);
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const trainee = role === 'training';

  useEffect(() => { setCanEdit(!readOwnerView()); }, []);
  useEffect(() => {
    setProgress(null); setAttendance(null); setLoadError('');
    if (!token || !role) return;
    let alive = true;
    Promise.all([loadProgress(token, trainee), getApiClient().getStudentAttendance(token)]).then(([p, a]) => { if (alive) { setProgress(p); setAttendance(a); } }).catch((e) => { if (alive) setLoadError(e instanceof Error ? e.message : 'Your progress could not be loaded.'); });
    return () => { alive = false; };
  }, [token, role, trainee, attempt]);

  if (token === undefined || (token && !profile && !user)) return <Loader label="Loading your profile…" page />;

  const fullName = profile?.fullName || user?.fullName || 'Student';
  const save = async (work: () => Promise<unknown>, done: string) => {
    if (busy) return false;
    setBusy(true); setMessage(null);
    try { await work(); profileChanged(); setMessage({ ok: true, text: done }); return true; }
    catch (e) { setMessage({ ok: false, text: e instanceof Error ? e.message : 'This could not be saved. Try again.' }); return false; }
    finally { setBusy(false); }
  };
  const choosePhoto = async (chosen: File | undefined) => {
    if (!chosen || !token) return;
    const copy = await smallCopy(chosen, 400, true).catch(() => null);
    if (!copy) { setMessage({ ok: false, text: 'This photo could not be opened. Try a JPG or PNG photo.' }); return; }
    await save(() => getApiClient().setStudentPhoto(token, copy), 'Photo saved.');
  };
  const saveName = async (e: FormEvent) => {
    e.preventDefault();
    if (token && await save(() => getApiClient().updateStudentSelfProfile({ fullName: name.trim() }, token), 'Name saved.')) setEditing(false);
  };
  const editable = canEdit && !!token && !!profile;
  const zone = profile?.timezone ?? 'Asia/Kolkata', today = studioDate(new Date(), zone);
  const week = Array.from({ length: 7 }, (_, i) => dateShift(today, i - 6));

  return <div className="mx-auto w-full max-w-3xl space-y-4">
    {message && <Toast variant={message.ok ? 'success' : 'error'} onClose={() => setMessage(null)}>{message.text}</Toast>}

    <section aria-label="Profile" className="overflow-hidden rounded-3xl border border-stone-200/90 bg-white dark:border-stone-800 dark:bg-stone-900">
      <div className="h-24 bg-gradient-to-br from-emerald-600 to-emerald-900 sm:h-28" />
      <div className="-mt-14 flex flex-col items-center px-5 pb-6 text-center">
        <div className="relative rounded-full bg-white p-1 dark:bg-stone-900">
          <StudentAvatar name={fullName} photo={profile?.photo ?? null} className="h-28 w-28 text-3xl" />
          {editable && <>
            <input ref={file} type="file" accept="image/*" className="hidden" aria-label="Choose a photo" onChange={(e) => { const chosen = e.target.files?.[0]; e.target.value = ''; void choosePhoto(chosen); }} />
            <button type="button" disabled={busy} onClick={() => file.current?.click()} aria-label={profile?.photo ? 'Change photo' : 'Add a photo'} className="absolute bottom-1 right-1 inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border-2 border-white bg-emerald-700 text-white hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-60 dark:border-stone-900"><Camera size={18} aria-hidden="true" /></button>
          </>}
        </div>
        {editing ? <form onSubmit={saveName} className="mt-3 flex w-full max-w-xs flex-col gap-2">
          <label htmlFor="profile-name" className="sr-only">Your name</label>
          <input id="profile-name" autoFocus required minLength={2} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} className={`${inputStyle} text-center !text-base`} />
          <div className="grid grid-cols-2 gap-2"><button type="button" className={secondaryStyle} disabled={busy} onClick={() => setEditing(false)}>Cancel</button><button type="submit" className={buttonStyle} disabled={busy || name.trim().length < 2}>{busy ? 'Saving…' : 'Save name'}</button></div>
        </form> : <div className={`mt-3 flex max-w-full items-center justify-center gap-1 ${editable ? 'pl-11' : ''}`}>
          <h1 className="min-w-0 break-words font-serif text-2xl font-semibold text-stone-900 dark:text-stone-100">{fullName}</h1>
          {editable && <button type="button" aria-label="Edit name" onClick={() => { setName(fullName); setEditing(true); }} className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full text-stone-500 hover:bg-stone-100 hover:text-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 dark:hover:bg-stone-800 dark:hover:text-emerald-300"><Pencil size={16} aria-hidden="true" /></button>}
        </div>}
        <p className="mt-1 text-sm text-stone-600 dark:text-stone-300">{trainee ? 'YTTC trainee' : 'Yoga student'}{profile ? ` · ${profile.studioName}` : ''}</p>
        {profile && <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">Member since {monthYear(profile.joinedAt, zone)}</p>}
        {editable && profile.photo && !editing && <button type="button" disabled={busy} onClick={() => void save(() => getApiClient().setStudentPhoto(token, null), 'Photo removed.')} className="mt-2 cursor-pointer rounded px-2 py-1 text-xs font-medium text-stone-500 underline underline-offset-2 hover:text-rose-700 disabled:opacity-60 dark:hover:text-rose-300">Remove photo</button>}
      </div>
    </section>

    {loadError && <p role="alert" className={`${cardStyle} text-sm`}>{loadError} <button type="button" className="cursor-pointer font-semibold text-emerald-800 underline dark:text-emerald-300" onClick={() => setAttempt((n) => n + 1)}>Try again</button></p>}
    {token && !progress && !loadError && <Loader label="Loading your progress…" />}
    {!token && <p className={`${cardStyle} text-sm text-stone-600 dark:text-stone-300`}>Your photo, streak and courses show here once your studio has confirmed your admission.</p>}

    {progress && <>
      <section aria-label="Streak" className={cardStyle}>
        <div className="flex items-center gap-4">
          <span className="inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-600 dark:bg-amber-950 dark:text-amber-300"><Flame size={28} aria-hidden="true" /></span>
          <div><p className="text-2xl font-bold leading-tight text-stone-900 dark:text-stone-100">{progress.current} day streak</p><p className="text-sm text-stone-500 dark:text-stone-400">{progress.current ? 'Keep it going with your next class.' : 'Your next class starts a new streak.'}</p></div>
        </div>
        <ol aria-label="Last 7 days" className="mt-5 grid grid-cols-7 gap-1">{week.map((d) => { const done = progress.days.has(d); return <li key={d} className="flex flex-col items-center gap-1.5 text-[11px] font-medium text-stone-500 dark:text-stone-400">
          <span aria-hidden="true">{new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' })}</span>
          <span className={`inline-flex h-9 w-9 items-center justify-center rounded-full text-xs font-semibold ${done ? 'bg-emerald-700 text-white dark:bg-emerald-600' : 'bg-stone-100 text-stone-500 dark:bg-stone-800 dark:text-stone-400'} ${d === today ? 'ring-2 ring-emerald-500 ring-offset-2 ring-offset-white dark:ring-offset-stone-900' : ''}`}>{done ? <Check size={16} strokeWidth={3} aria-hidden="true" /> : Number(d.slice(-2))}</span>
          <span className="sr-only">{d}: {done ? 'practised' : 'no practice'}</span>
        </li>; })}</ol>
        <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-stone-100 pt-4 dark:border-stone-800">
          <div className="flex items-center gap-3"><Trophy size={20} aria-hidden="true" className="shrink-0 text-amber-600 dark:text-amber-300" /><div><dt className="text-xs text-stone-500 dark:text-stone-400">Best streak</dt><dd className="font-bold">{progress.best} {progress.best === 1 ? 'day' : 'days'}</dd></div></div>
          <div className="flex items-center gap-3"><Check size={20} aria-hidden="true" className="shrink-0 text-emerald-700 dark:text-emerald-300" /><div><dt className="text-xs text-stone-500 dark:text-stone-400">Classes attended</dt><dd className="font-bold">{progress.classes}</dd></div></div>
        </dl>
        {progress.badges.length > 0 && <ul aria-label="Badges" className="mt-4 flex flex-wrap gap-2">{progress.badges.map((b) => <li key={b} className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-200"><Award size={13} aria-hidden="true" />{b}</li>)}</ul>}
      </section>

      {attendance && <AttendanceCard stats={attendance} recent={attendance.recent} />}

      <Link href="/leaderboard" className="flex items-center gap-4 rounded-2xl bg-gradient-to-r from-emerald-700 to-emerald-900 p-5 text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50"><Trophy size={24} aria-hidden="true" className="shrink-0" /><span className="min-w-0 flex-1"><span className="block font-semibold">Batch leaderboard</span><span className="block text-sm text-emerald-100">See your place by hours attended</span></span><ChevronRight size={18} aria-hidden="true" className="shrink-0" /></Link>

      <section aria-labelledby="profile-courses" className={cardStyle}>
        <h2 id="profile-courses" className="text-lg font-semibold">My courses</h2>
        {progress.courses.length ? <ul className="mt-2 divide-y divide-stone-100 dark:divide-stone-800">{progress.courses.map((c) => <li key={c.id} className="py-3.5">
          <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="break-words font-semibold">{c.name}</p><p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">{c.detail}</p></div><span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${c.status === 'ACTIVE' ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200' : 'bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300'}`}>{STATUS[c.status] ?? c.status}</span></div>
          {c.percent !== undefined && <div role="progressbar" aria-label={`${c.name} progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={c.percent} className="mt-3 h-2 overflow-hidden rounded-full bg-stone-100 dark:bg-stone-800"><div className="h-full rounded-full bg-emerald-600" style={{ width: `${c.percent}%` }} /></div>}
        </li>)}</ul> : <p className="mt-2 text-sm text-stone-500 dark:text-stone-400">You have not joined a course yet.</p>}
        <Link href={trainee ? '/training' : '/student#v2-classes'} className={`${secondaryStyle} mt-3`}>{trainee ? 'See YTTC courses' : 'See all classes'}</Link>
      </section>
    </>}

    {(profile || user) && <section aria-labelledby="profile-contact" className={cardStyle}>
      <h2 id="profile-contact" className="text-lg font-semibold">Contact details</h2>
      <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">{([['Mobile', profile?.mobilePhone], ['Email', profile?.email ?? user?.email], ['Branch', profile?.branchName]] as const).filter(([, v]) => v).map(([label, v]) => <div key={label} className="min-w-0"><dt className="text-xs text-stone-500 dark:text-stone-400">{label}</dt><dd className="break-words">{v}</dd></div>)}</dl>
      {token && !trainee && <Link href="/student#v2-account" className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-emerald-800 hover:underline dark:text-emerald-300">{canEdit ? 'See or change all details' : 'See all details'}<ChevronRight size={16} aria-hidden="true" /></Link>}
    </section>}
  </div>;
}
