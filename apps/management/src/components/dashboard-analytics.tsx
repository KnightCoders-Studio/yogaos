'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, CalendarCheck, PiggyBank, Users, Wallet, type LucideIcon } from 'lucide-react';
import { getApiClient } from '@yogaos/api-client';
import type { DashboardAnalytics, DashboardAnalyticsQuery } from '@yogaos/contracts';
import { Bars, CHART, ChartCard, ChartEmpty, Columns, Donut, type ChartColor, type Series } from './dashboard-charts';

export type AnalyticsRange = NonNullable<DashboardAnalyticsQuery['range']>;
export const RANGES: Array<[AnalyticsRange, string, string]> = [['7d', '7 days', 'the 7 days before'], ['month', 'This month', 'last month by this date'], ['6m', '6 months', 'the 6 months before'], ['12m', '12 months', 'the 12 months before']];
// Neighbouring colours on a ring are pairs that stay apart for colour-blind readers.
const SOURCE: Record<NonNullable<DashboardAnalytics['sources']>[number]['key'], [string, ChartColor]> = { CLASSES: ['Class fees', 'green'], YTTC: ['YTTC courses', 'orange'], SHOP: ['Shop', 'blue'], OTHER: ['Other fees', 'pink'] };
const LEADS: Array<[string, string, ChartColor]> = [['NEW', 'New', 'blue'], ['CONTACTED', 'Contacted', 'pink'], ['TRIAL_BOOKED', 'Trial booked', 'violet'], ['CONVERTED', 'Joined', 'green'], ['LOST', 'Lost', 'orange']];

const count = (n: number) => n.toLocaleString('en-IN');
const rateOf = (t: { present: number; absent: number }) => (t.present + t.absent ? Math.round((t.present / (t.present + t.absent)) * 100) : null);
/** Bucket key (YYYY-MM-DD or YYYY-MM) as an axis label and as a full name. */
const show = (key: string, options: Intl.DateTimeFormatOptions) => new Date(`${key.length === 7 ? `${key}-01` : key}T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', ...options });

/** The first figure is solid green, the rest carry a light tint of their own colour. */
function Tile({ label, value, Icon, change, hint, href, color, solid = false, loss = false }: { label: string; value: string; Icon: LucideIcon; change?: { up: boolean; text: string } | null; hint: string; href: string; color: ChartColor; solid?: boolean; loss?: boolean }) {
  const soft = solid ? 'text-emerald-50' : 'text-stone-600 dark:text-stone-300';
  return <Link href={href} className="rounded-2xl border min-w-0 p-4 transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 motion-reduce:transition-none sm:p-5"
    style={solid ? { background: '#047857', borderColor: '#047857' } : { background: `color-mix(in srgb, ${CHART[color]} 12%, var(--yoga-surface))`, borderColor: `color-mix(in srgb, ${CHART[color]} 30%, var(--yoga-surface))` }}>
    <div className="flex items-center justify-between gap-2"><p className={`text-sm font-semibold ${soft}`}>{label}</p><span className="rounded-xl p-2" style={solid ? { background: 'rgb(255 255 255 / 0.18)', color: '#fff' } : { background: CHART[color], color: '#fff' }}><Icon aria-hidden className="h-5 w-5" /></span></div>
    <p className={`mt-2 truncate text-xl font-extrabold tracking-tight sm:text-3xl ${solid ? 'text-white' : loss ? 'text-rose-700 dark:text-rose-400' : 'text-stone-900 dark:text-stone-100'}`} title={value}>{value}</p>
    <p className={`mt-1.5 text-xs ${soft}`}>
      {change && <span className={`mr-1.5 inline-flex items-center gap-0.5 font-bold ${solid ? 'text-white' : change.up ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>{change.up ? <ArrowUpRight aria-hidden className="h-3.5 w-3.5" /> : <ArrowDownRight aria-hidden className="h-3.5 w-3.5" />}{change.text}</span>}{hint}
    </p>
  </Link>;
}

/** Key figures and charts of the chosen period. `refresh` changes when the user presses Refresh. */
export function DashboardAnalyticsView({ range, branchId, refresh, showMoneyLinks }: { range: AnalyticsRange; branchId: string; refresh: number; showMoneyLinks: boolean }) {
  const [data, setData] = useState<DashboardAnalytics | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    let alive = true;
    setBusy(true); setError('');
    getApiClient().getDashboardAnalytics({ range, branchId: branchId || undefined })
      .then((d) => { if (alive) setData(d); })
      .catch((e) => { if (alive) { setData(null); setError(e instanceof Error ? e.message : 'Could not load the charts.'); } })
      .finally(() => { if (alive) setBusy(false); });
    return () => { alive = false; };
  }, [range, branchId, refresh]);

  if (error) return <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">{error}</p>;
  if (!data) return <div role="status" aria-label="Loading charts" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-32 animate-pulse rounded-2xl bg-stone-100 dark:bg-stone-900" />)}<div className="h-72 animate-pulse rounded-2xl bg-stone-100 sm:col-span-2 xl:col-span-4 dark:bg-stone-900" /></div>;

  const { totals, previous, buckets, sources, classes } = data, before = RANGES.find(([key]) => key === data.range)![2];
  const money = (n: number) => n.toLocaleString('en-IN', { style: 'currency', currency: data.currency, maximumFractionDigits: Number.isInteger(n) ? 0 : 2 });
  const monthly = buckets[0]?.key.length === 7;
  const labels = buckets.map(({ key }) => show(key, monthly ? { month: 'short' } : data.range === 'month' ? { day: 'numeric' } : { weekday: 'short' }));
  const names = buckets.map(({ key }) => show(key, monthly ? { month: 'long', year: 'numeric' } : { weekday: 'short', day: 'numeric', month: 'short' }));
  /** Percent against the stretch before; left out when that was zero or too small to compare with. */
  const versus = (now: number, then: number) => (then > 0 && now !== then && now <= then * 5 ? { up: now > then, text: `${Math.round((Math.abs(now - then) / then) * 100)}%` } : null);
  const vsHint = (now: number, then: number) => (then > 0 ? (now === then ? `Same as ${before}` : now > then * 5 ? `${money(then)} in ${before}` : `vs ${before}`) : `Nothing in ${before}`);
  const left = totals.moneyIn !== null && totals.moneyOut !== null ? totals.moneyIn - totals.moneyOut : null;
  const rate = rateOf(totals), oldRate = rateOf(previous);

  const flow: Series[] = [{ name: 'Money in', color: 'green', values: buckets.map((b) => b.moneyIn ?? 0) }, ...(totals.moneyOut !== null ? [{ name: 'Money out', color: 'orange' as const, values: buckets.map((b) => b.moneyOut ?? 0) }] : [])];
  const attendance: Series[] = [{ name: 'Present', color: 'green', values: buckets.map((b) => b.present) }, { name: 'Absent', color: 'orange', values: buckets.map((b) => b.absent) }];
  const joined: Series[] = [{ name: 'New students', color: 'blue', values: buckets.map((b) => b.newStudents) }];
  const table = (series: Series[], format: (n: number) => string) => ({ head: [monthly ? 'Month' : 'Day', ...series.map((s) => s.name)], rows: buckets.flatMap((_, i) => (series.some((s) => s.values[i]) ? [[names[i]!, ...series.map((s) => format(s.values[i]!))]] : [])) });
  const leads = LEADS.map(([key, name, color]) => ({ key, name, color, value: data.leads.find((l) => l.status === key)?.count ?? 0 })), leadTotal = leads.reduce((n, l) => n + l.value, 0);
  const anyFlow = buckets.some((b) => b.moneyIn || b.moneyOut);
  const financeHref = showMoneyLinks ? '/finance' : '/billing/invoices';

  return <div aria-busy={busy} className={`space-y-4 transition-opacity ${busy ? 'opacity-60' : ''}`}>
    <div className={`grid grid-cols-2 gap-3 sm:gap-4 ${left !== null ? 'xl:grid-cols-4' : totals.moneyIn !== null ? 'xl:grid-cols-3' : ''}`}>
      {totals.moneyIn !== null && <Tile solid color="green" label="Money in" value={money(totals.moneyIn)} Icon={Wallet} change={versus(totals.moneyIn, previous.moneyIn ?? 0)} hint={vsHint(totals.moneyIn, previous.moneyIn ?? 0)} href={financeHref} />}
      {left !== null && <Tile color="orange" loss={left < 0} label={left < 0 ? 'Loss' : 'Money left'} value={money(Math.abs(left))} Icon={PiggyBank} hint={`After ${money(totals.moneyOut!)} salary and expenses`} href={financeHref} />}
      <Tile color="blue" label="Active students" value={count(data.activeStudents)} Icon={Users} hint={totals.newStudents ? `${count(totals.newStudents)} new in this period` : 'No new students in this period'} href="/students" />
      <Tile color="violet" label="Attendance" value={rate === null ? 'No data' : `${rate}%`} Icon={CalendarCheck} change={rate !== null && oldRate !== null && rate !== oldRate ? { up: rate > oldRate, text: `${Math.abs(rate - oldRate)} points` } : null}
        hint={rate === null ? 'No attendance taken in this period' : oldRate !== null ? `${rate === oldRate ? 'Same as' : 'vs'} ${before}` : `${count(totals.present)} present, ${count(totals.absent)} absent`} href="/classes/schedule" />
    </div>

    {/* Phone: the two money and attendance rings share a row, every other card has its own. Desktop: two or three to a row. */}
    <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-6 [&>*]:min-w-0 [&>*>*]:h-full">
      {totals.moneyIn !== null && <>
        <div className="col-span-2 xl:col-span-4"><ChartCard title={flow.length > 1 ? 'Money in and out' : 'Fees received'} note={flow.length > 1 ? 'Confirmed payments against salary paid and expenses' : 'This branch only. Shop, salary and expenses are for the whole studio.'} legend={flow.length > 1 && anyFlow ? flow : undefined} table={table(flow, money)}>
          {anyFlow ? <Columns labels={labels} names={names} series={flow} format={money} /> : <ChartEmpty>No payments or expenses in this period.</ChartEmpty>}
        </ChartCard></div>
        <div className="xl:col-span-2"><ChartCard title="Money by source" note="After refunds">
          {sources?.some((s) => s.amount) ? <Donut format={money} center={money(totals.moneyIn)} caption="Total money in" parts={sources.filter((s) => s.amount || s.key !== 'OTHER').map((s) => ({ key: s.key, name: SOURCE[s.key][0], color: SOURCE[s.key][1], value: s.amount }))} /> : <ChartEmpty>No money received in this period.</ChartEmpty>}
        </ChartCard></div>
      </>}
      <div className={`xl:col-span-2 ${totals.moneyIn === null ? 'max-sm:col-span-2' : ''}`}><ChartCard title="Attendance" note="YTTC included">
        {rate !== null ? <Donut format={count} center={`${rate}%`} caption="Present" parts={[{ key: 'present', name: 'Present', color: 'green', value: totals.present }, { key: 'absent', name: 'Absent', color: 'orange', value: totals.absent }]} /> : <ChartEmpty>No attendance yet.</ChartEmpty>}
      </ChartCard></div>
      <div className="max-sm:col-span-2 xl:col-span-2"><ChartCard title="New students" note="Added to the studio" table={table(joined, count)}>
        {totals.newStudents ? <Columns labels={labels} names={names} series={joined} format={count} /> : <ChartEmpty>No new students in this period.</ChartEmpty>}
      </ChartCard></div>
      <div className={`xl:col-span-2 ${totals.moneyIn === null ? 'max-xl:col-span-2' : 'max-sm:col-span-2'}`}><ChartCard title="Enquiries" note={leadTotal ? 'Where they are now' : 'People who asked about a class or course'}>
        {leadTotal ? <Donut format={count} center={count(leadTotal)} caption="Enquiries" parts={leads} /> : <ChartEmpty>No enquiries in this period.</ChartEmpty>}
      </ChartCard></div>
      <div className="col-span-2 xl:col-span-3"><ChartCard title={monthly ? 'Attendance by month' : 'Attendance by day'} note="Students marked present or absent" legend={rate !== null ? attendance : undefined} table={table(attendance, count)}>
        {rate !== null ? <Columns stacked labels={labels} names={names} series={attendance} format={count} /> : <ChartEmpty>It fills up when the camera or a teacher marks a class.</ChartEmpty>}
      </ChartCard></div>
      <div className="col-span-2 xl:col-span-3"><ChartCard title="Busiest classes" note="Times students were present">
        {classes.length ? <Bars color="violet" format={count} rows={classes.map((c) => ({ key: c.key, name: c.name, value: c.present, note: `${rateOf(c)}% attendance` }))} /> : <ChartEmpty>Classes show up here once attendance is taken.</ChartEmpty>}
      </ChartCard></div>
    </div>
  </div>;
}
