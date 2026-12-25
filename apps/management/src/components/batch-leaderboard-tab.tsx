'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Gift } from 'lucide-react';
import { getApiClient } from '@yogaos/api-client';
import type { BatchLeaderboard } from '@yogaos/contracts';
import { Button, Loader, Toast } from '@yogaos/ui';

const time = (minutes: number) => { const h = Math.floor(minutes / 60), m = minutes % 60; return [h && `${h} h`, (m || !h) && `${m} min`].filter(Boolean).join(' '); };
const monthText = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const monthBefore = (month: string) => new Date(Date.parse(`${month}-01T00:00:00Z`) - 86_400_000).toISOString().slice(0, 7);
const PLACES = ['1st place', '2nd place', '3rd place'];
const card = 'rounded-2xl border border-stone-200 bg-white p-5 dark:border-stone-800 dark:bg-stone-900';

/** Hours attended by each student of the batch, and the discounts the studio gives for the first three places. */
export function BatchLeaderboardTab({ batchId, canManage, canOpenStudents }: { batchId: string; canManage: boolean; canOpenStudents: boolean }) {
  const [data, setData] = useState<(BatchLeaderboard & { thisMonth: string }) | null>(null);
  const [month, setMonth] = useState<string | undefined>();
  const [percents, setPercents] = useState(['', '', '']);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setData(null); setError('');
    try { const d = await getApiClient().getBatchLeaderboard(batchId, month); setData(d); setPercents([0, 1, 2].map((i) => (d.percents[i] ? String(d.percents[i]) : ''))); }
    catch (e) { setError(e instanceof Error ? e.message : 'The leaderboard could not be loaded.'); }
  }, [batchId, month]);
  useEffect(() => { void load(); }, [load]);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setMessage(null);
    try {
      const saved = (await getApiClient().setLeaderboardPrizes(batchId, percents.map((p) => Number(p) || 0))).percents;
      setData((d) => (d ? { ...d, percents: saved } : d));
      setMessage({ ok: true, text: saved.length ? 'Prizes saved. They count from this month.' : 'Prizes are off for this batch.' });
    } catch (err) { setMessage({ ok: false, text: err instanceof Error ? err.message : 'Prizes could not be saved.' }); }
    finally { setBusy(false); }
  }

  if (error) return <p role="alert" className={`${card} text-sm`}>{error} <button type="button" className="font-semibold text-emerald-700 underline dark:text-emerald-400" onClick={() => void load()}>Try again</button></p>;
  if (!data) return <Loader label="Loading the leaderboard…" page />;
  const last = data.month !== data.thisMonth;

  return <div className="space-y-5">
    {message && <Toast variant={message.ok ? 'success' : 'error'} onClose={() => setMessage(null)}>{message.text}</Toast>}
    {data.training ? <p className={`${card} text-sm text-stone-600 dark:text-stone-300`}>Hours come from the course attendance. A YTTC course is paid once, so there is no fee discount here.</p> : !last && (canManage || data.percents.length > 0) && <section aria-labelledby="prizes" className={card}>
      <h2 id="prizes" className="flex items-center gap-2 font-semibold"><Gift className="h-4 w-4 text-emerald-600" aria-hidden />Prizes: discount on the next fee</h2>
      <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">When a month ends, the first three get this much off their next fee. You see the discount when you record the fee. Students with the same hours and late arrivals share a place, and each of them gets it.</p>
      <form onSubmit={save} className="mt-4 flex flex-wrap items-end gap-3">
        {PLACES.map((label, i) => <label key={label} className="w-[calc(33.333%-0.5rem)] text-xs font-medium text-stone-600 sm:w-28 dark:text-stone-300">{label}
          <span className="relative mt-1 block"><input type="number" inputMode="numeric" min={0} max={100} step={1} placeholder="0" disabled={!canManage || busy} value={percents[i]} onChange={(e) => setPercents((p) => p.map((v, n) => (n === i ? e.target.value : v)))} className="h-10 w-full rounded-lg border border-stone-300 bg-white pl-3 pr-8 text-sm text-stone-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100" /><span aria-hidden className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-stone-500">%</span></span>
        </label>)}
        {canManage && <Button type="submit" disabled={busy} className="h-10">{busy ? 'Saving…' : 'Save prizes'}</Button>}
      </form>
    </section>}

    <section aria-label="Leaderboard" className={card}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">{monthText(data.month)}</h2>
        <div role="group" aria-label="Month" className="flex gap-2">{([['This month', false], ['Last month', true]] as const).map(([label, value]) => <button key={label} type="button" aria-pressed={last === value} onClick={() => setMonth(value ? monthBefore(data.thisMonth) : undefined)} className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${last === value ? 'bg-emerald-700 text-white' : 'bg-stone-100 text-stone-700 hover:bg-stone-200 dark:bg-stone-800 dark:text-stone-300'}`}>{label}</button>)}</div>
      </div>
      {!data.entries.length ? <p className="py-8 text-center text-sm text-stone-500">No students in this batch yet.</p> : <ol className="mt-3 divide-y divide-stone-100 dark:divide-stone-800">{data.entries.map((e) => <li key={e.studentId} className="flex items-center gap-3 py-3 text-sm">
        <span className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${e.rank === 1 ? 'bg-amber-400 text-amber-950' : e.rank === 2 ? 'bg-stone-300 text-stone-800' : e.rank === 3 ? 'bg-orange-400 text-orange-950' : 'bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300'}`}>{e.rank ?? '–'}</span>
        <span className="min-w-0 flex-1">{canOpenStudents ? <Link href={`/students/${e.studentId}`} className="block truncate font-semibold hover:underline">{e.name}</Link> : <span className="block truncate font-semibold">{e.name}</span>}<span className="text-xs text-stone-500">{e.classes} {e.classes === 1 ? 'class' : 'classes'}</span></span>
        {e.rank && (data.percents[e.rank - 1] ?? 0) > 0 && <span className="shrink-0 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-200">{data.percents[e.rank - 1]}% off</span>}
        <span className="shrink-0 font-semibold">{time(e.minutes)}</span>
      </li>)}</ol>}
    </section>
  </div>;
}
