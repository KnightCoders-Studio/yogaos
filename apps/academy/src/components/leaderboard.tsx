'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Award, Flame, Gift, Medal, Trophy, X } from 'lucide-react';
import { getApiClient } from '@yogaos/api-client';
import type { ClassmateProfile, LeaderboardEntry, StudentLeaderboards } from '@yogaos/contracts';
import { Loader } from '@yogaos/ui';
import { cardStyle, secondaryStyle } from '../lib/institute-api';
import { useStudentProfile } from '../lib/student-profile';
import { AttendanceCard, timeText } from './attendance-card';
import { StudentAvatar } from './student-avatar';

const PLACE = ['', '1st', '2nd', '3rd'];
const placeText = (rank: number) => PLACE[rank] ?? `${rank}th`;
/** Gold, silver and bronze for places 1, 2 and 3. */
const MEDAL = ['', 'bg-amber-400 text-amber-950', 'bg-stone-300 text-stone-800', 'bg-orange-400 text-orange-950'];
const RING = ['', 'ring-amber-400', 'ring-stone-300 dark:ring-stone-500', 'ring-orange-400'];
const STEP = ['', 'h-20', 'h-14', 'h-10'];
const monthText = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const monthBefore = (month: string) => new Date(Date.parse(`${month}-01T00:00:00Z`) - 86_400_000).toISOString().slice(0, 7);
const pill = (on: boolean) => `min-h-10 cursor-pointer rounded-full px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 ${on ? 'bg-emerald-700 text-white' : 'bg-white text-stone-700 ring-1 ring-stone-200 hover:bg-stone-100 dark:bg-stone-900 dark:text-stone-200 dark:ring-stone-700 dark:hover:bg-stone-800'}`;

/** Who attended the most hours in the student's own batch, month by month. */
export function Leaderboard() {
  const router = useRouter();
  const { token } = useStudentProfile();
  const [data, setData] = useState<StudentLeaderboards | null>(null);
  const [last, setLast] = useState(false);
  const [thisMonth, setThisMonth] = useState('');
  const [batchId, setBatchId] = useState('');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    let alive = true;
    setData(null); setError('');
    getApiClient().getStudentLeaderboards(token, last ? monthBefore(thisMonth) : undefined)
      .then((d) => { if (alive) { setData(d); setThisMonth(d.thisMonth); } })
      .catch((e) => { if (alive) setError(e instanceof Error ? e.message : 'The leaderboard could not be loaded.'); });
    return () => { alive = false; };
    // `thisMonth` is known before "Last month" can be chosen.
  }, [token, last, attempt]);

  if (token === undefined) return <Loader page />;
  if (!token) return <p className={cardStyle}>The leaderboard opens with the login your studio gave you when you joined.</p>;

  const board = data?.boards.find((b) => b.batchId === batchId) ?? data?.boards[0];
  const ranked = board?.entries.filter((e) => e.rank !== null) ?? [];
  const podium = ranked.slice(0, 3), rest = board?.entries.slice(podium.length) ?? [];
  const mine = board?.entries.find((e) => e.isMe);
  const show = (e: LeaderboardEntry) => (e.isMe ? router.push('/profile') : setOpen(e.studentId));

  return <div className="mx-auto w-full max-w-3xl space-y-4">
    <header className="overflow-hidden rounded-3xl bg-gradient-to-br from-emerald-700 to-emerald-950 p-5 text-white sm:p-7">
      <div className="flex items-center gap-3"><span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/15"><Trophy size={22} aria-hidden="true" /></span><div className="min-w-0"><h1 className="font-serif text-2xl font-semibold sm:text-3xl">Leaderboard</h1><p className="text-sm text-emerald-100">{board ? board.batchName : 'Your batch, by hours attended'}</p></div></div>
      {mine && board && <p className="mt-4 rounded-2xl bg-white/10 px-4 py-3 text-sm">{mine.rank ? <>You are <b>{placeText(mine.rank)}</b> of {board.entries.length} with <b>{timeText(mine.minutes)}</b> in {monthText(board.month)}.</> : last ? `You attended no class in ${monthText(board.month)}.` : 'Attend your next class to get on the board.'}</p>}
    </header>

    {data && data.boards.length > 1 && <div role="group" aria-label="Your batches" className="flex flex-wrap gap-2">{data.boards.map((b) => <button key={b.batchId} type="button" aria-pressed={b.batchId === board?.batchId} onClick={() => setBatchId(b.batchId)} className={pill(b.batchId === board?.batchId)}>{b.batchName}</button>)}</div>}
    {(data || thisMonth) && !(data && !data.boards.length) && <div role="group" aria-label="Month" className="flex gap-2">{[['This month', false], ['Last month', true]].map(([label, value]) => <button key={String(label)} type="button" aria-pressed={last === value} onClick={() => setLast(value as boolean)} className={pill(last === value)}>{label}</button>)}</div>}

    {error && <p role="alert" className={`${cardStyle} text-sm`}>{error} <button type="button" className="cursor-pointer font-semibold text-emerald-800 underline dark:text-emerald-300" onClick={() => setAttempt((n) => n + 1)}>Try again</button></p>}
    {!data && !error && <Loader label="Loading the leaderboard…" page />}
    {data && !board && <p className={`${cardStyle} text-sm text-stone-600 dark:text-stone-300`}>You are not in a batch yet. The leaderboard shows here once the studio adds you to one.</p>}

    {board?.myPrize && <p className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100"><Gift size={20} className="mt-0.5 shrink-0" aria-hidden="true" /><span><b>You won {board.myPrize.percent}% off your next fee</b> for finishing {placeText(board.myPrize.rank)} in {monthText(board.myPrize.month)}. The studio takes it off when you pay.</span></p>}

    {board && <section aria-label={`Leaderboard of ${board.batchName}`} className={cardStyle}>
      {!podium.length ? <p className="py-6 text-center text-sm text-stone-500 dark:text-stone-400">Nobody has attended a class in {monthText(board.month)} yet.</p>
        : <ol aria-label="First places" className="grid grid-cols-3 items-end gap-2 sm:gap-4">{podium.map((e, i) => {
          const rank = e.rank!, off = board.percents[rank - 1] ?? 0, medal = Math.min(rank, 3);
          return <li key={e.studentId} className={['order-2', 'order-1', 'order-3'][i]}>
            <button type="button" onClick={() => show(e)} aria-label={`${placeText(rank)}: ${e.name}, ${timeText(e.minutes)}. Open profile`} className="flex w-full cursor-pointer flex-col items-center rounded-2xl text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50">
              <span className="relative"><StudentAvatar name={e.name} photo={e.photo} className={`${i === 0 ? 'h-20 w-20 text-2xl' : 'h-16 w-16 text-lg'} ring-4 ${RING[medal]}`} /><span className={`absolute -bottom-2 left-1/2 inline-flex h-7 w-7 -translate-x-1/2 items-center justify-center rounded-full border-2 border-white text-xs font-bold dark:border-stone-900 ${MEDAL[medal]}`}>{rank}</span></span>
              <span className="mt-4 line-clamp-2 w-full break-words text-sm font-semibold leading-tight">{e.isMe ? 'You' : e.name}</span>
              <span className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">{timeText(e.minutes)}</span>
              <span className={`mt-2 flex w-full items-center justify-center rounded-t-xl bg-emerald-50 px-1 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 ${STEP[medal]}`}>{off > 0 ? `${off}% off` : <Medal size={18} aria-hidden="true" />}</span>
            </button>
          </li>;
        })}</ol>}
      {rest.length > 0 && <ul aria-label="Everyone else" className="mt-4 divide-y divide-stone-100 border-t border-stone-100 dark:divide-stone-800 dark:border-stone-800">{rest.map((e) => <li key={e.studentId}>
        <button type="button" onClick={() => show(e)} className={`flex w-full cursor-pointer items-center gap-3 rounded-xl px-2 py-2.5 text-left hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 dark:hover:bg-stone-800/60 ${e.isMe ? 'bg-emerald-50 dark:bg-emerald-950/50' : ''}`}>
          <span className="w-7 shrink-0 text-center text-sm font-bold text-stone-500 dark:text-stone-400">{e.rank ?? '–'}</span>
          <StudentAvatar name={e.name} photo={e.photo} className="h-9 w-9 text-xs" />
          <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{e.name}{e.isMe ? ' (you)' : ''}</span><span className="block text-xs text-stone-500 dark:text-stone-400">{e.classes} {e.classes === 1 ? 'class' : 'classes'}</span></span>
          <span className="shrink-0 text-sm font-semibold">{timeText(e.minutes)}</span>
        </button>
      </li>)}</ul>}
    </section>}

    {board && <p className="px-1 text-xs leading-relaxed text-stone-500 dark:text-stone-400">{board.percents.some((p) => p > 0) && <>Prizes for this month&apos;s places: {board.percents.map((p, i) => (p > 0 ? `${placeText(i + 1)} ${p}% off` : '')).filter(Boolean).join(', ')} the next fee. </>}Only classes you were marked present or late in count. Online classes count the time you were really in the class. With equal hours, fewer late arrivals go first.</p>}
    {open && <ClassmateDialog token={token} studentId={open} onClose={() => setOpen(null)} />}
  </div>;
}

/** Another student's profile, to look at only. */
function ClassmateDialog({ token, studentId, onClose }: { token: string; studentId: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [profile, setProfile] = useState<ClassmateProfile | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { const dialog = ref.current; dialog?.showModal(); return () => dialog?.close(); }, []);
  useEffect(() => {
    let alive = true;
    getApiClient().getClassmate(token, studentId).then((p) => { if (alive) setProfile(p); }).catch((e) => { if (alive) setError(e instanceof Error ? e.message : 'This profile could not be opened.'); });
    return () => { alive = false; };
  }, [token, studentId]);

  return <dialog ref={ref} aria-label={profile ? `Profile of ${profile.name}` : 'Profile'} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === ref.current) onClose(); }} className="fixed inset-0 m-auto max-h-[90dvh] w-[min(94vw,28rem)] overflow-y-auto overflow-x-hidden rounded-3xl bg-white p-0 text-stone-900 backdrop:bg-black/50 dark:bg-stone-900 dark:text-stone-100">
    <div className="relative">
      <button type="button" onClick={onClose} aria-label="Close" className="absolute right-3 top-3 z-10 inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-full bg-black/25 text-white hover:bg-black/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"><X size={18} aria-hidden="true" /></button>
      <div className="h-24 bg-gradient-to-br from-emerald-600 to-emerald-900" />
      {error ? <div className="space-y-3 p-6 text-center"><p role="alert" className="text-sm">{error}</p><button type="button" className={secondaryStyle} onClick={onClose}>Close</button></div> : !profile ? <Loader label="Loading the profile…" className="min-h-72" /> : <div className="px-5 pb-6">
        <div className="-mt-14 flex flex-col items-center text-center">
          <span className="relative rounded-full bg-white p-1 dark:bg-stone-900"><StudentAvatar name={profile.name} photo={profile.photo} className="h-24 w-24 text-2xl" /></span>
          <h2 className="mt-2 max-w-full break-words font-serif text-2xl font-semibold">{profile.name}</h2>
          <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">{profile.training ? 'YTTC trainee' : 'Yoga student'} · Member since {new Date(profile.joinedAt).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}</p>
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-2">
          <div className="flex items-center gap-3 rounded-2xl bg-amber-50 p-3 dark:bg-amber-950/40"><Flame size={22} aria-hidden="true" className="shrink-0 text-amber-600 dark:text-amber-300" /><div><dd className="font-bold">{profile.streak.current} {profile.streak.current === 1 ? 'day' : 'days'}</dd><dt className="text-xs text-stone-500 dark:text-stone-400">Streak now</dt></div></div>
          <div className="flex items-center gap-3 rounded-2xl bg-amber-50 p-3 dark:bg-amber-950/40"><Trophy size={22} aria-hidden="true" className="shrink-0 text-amber-600 dark:text-amber-300" /><div><dd className="font-bold">{profile.streak.best} {profile.streak.best === 1 ? 'day' : 'days'}</dd><dt className="text-xs text-stone-500 dark:text-stone-400">Best streak</dt></div></div>
        </dl>
        <AttendanceCard stats={profile.attendance} className="mt-5" />
        <h3 className="mt-5 text-sm font-semibold">Place this month</h3>
        <ul className="mt-1 divide-y divide-stone-100 dark:divide-stone-800">{profile.places.map((p) => <li key={p.batchName} className="flex items-center justify-between gap-3 py-2.5 text-sm"><span className="min-w-0 truncate">{p.batchName}</span><span className="shrink-0 font-semibold">{p.rank ? `${placeText(p.rank)} of ${p.of}` : 'No class yet'}</span></li>)}</ul>
        {profile.badges.length > 0 && <ul aria-label="Badges" className="mt-3 flex flex-wrap gap-2">{profile.badges.map((b) => <li key={b} className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-200"><Award size={13} aria-hidden="true" />{b}</li>)}</ul>}
      </div>}
    </div>
  </dialog>;
}
