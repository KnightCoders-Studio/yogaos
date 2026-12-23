'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Boxes, CalendarCheck, CalendarDays, ChevronRight, Download, GraduationCap, HandCoins, Loader2, MessageCircleQuestion, Receipt, RefreshCw, ShieldAlert, ShoppingBag, UserCheck, Users, Wallet, type LucideIcon } from 'lucide-react';
import { getApiClient } from '@yogaos/api-client';
import type { ReportCard, ReportKey, ReportsOverviewResponse } from '@yogaos/contracts';
import { Button, Card, CardDescription, CardHeader, CardTitle } from '@yogaos/ui';
import { useAuth } from '../../context/auth-context';
import { CHART, type ChartColor } from '../../components/dashboard-charts';

const REPORTS: Record<ReportKey, { title: string; about: string; href: string; Icon: LucideIcon; color: ChartColor }> = {
  students: { title: 'Students', about: 'Everyone, regular and YTTC', href: '/students', Icon: Users, color: 'green' },
  attendance: { title: 'Student attendance', about: 'Who came to which class', href: '/classes/schedule', Icon: CalendarCheck, color: 'green' },
  classes: { title: 'Classes', about: 'Every class with its teacher', href: '/classes/schedule', Icon: CalendarDays, color: 'green' },
  yttc: { title: 'YTTC trainees', about: 'Training hours and certificates', href: '/yttc', Icon: GraduationCap, color: 'violet' },
  enquiries: { title: 'Enquiries', about: 'People who asked about a class', href: '/leads', Icon: MessageCircleQuestion, color: 'blue' },
  payments: { title: 'Payments received', about: 'Class and YTTC fees, and refunds', href: '/billing/invoices', Icon: Wallet, color: 'green' },
  'fees-due': { title: 'Fees due', about: 'Who still has to pay', href: '/billing/invoices?status=due', Icon: Receipt, color: 'orange' },
  expenses: { title: 'Expenses', about: 'Rent, bills and other costs', href: '/institute', Icon: HandCoins, color: 'orange' },
  salary: { title: 'Teacher salary', about: 'Payslips, paid and unpaid', href: '/payroll', Icon: Wallet, color: 'violet' },
  teachers: { title: 'Teacher attendance', about: 'Classes each teacher took', href: '/payroll/attendance', Icon: UserCheck, color: 'violet' },
  'shop-orders': { title: 'Shop orders', about: 'What was sold, and to whom', href: '/inventory?tab=orders', Icon: ShoppingBag, color: 'blue' },
  stock: { title: 'Stock', about: 'Products and units left', href: '/inventory?tab=stock', Icon: Boxes, color: 'blue' },
};
const NOTICE = { CRITICAL: 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200', WARNING: 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200', INFO: 'border-stone-200 bg-white text-stone-700 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-300' };
const FIELD = 'rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-semibold text-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-300';

const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** First and last day of a month; `back` = 1 is last month. */
const monthDays = (back: number) => {
  const now = new Date();
  return { dateFrom: localDay(new Date(now.getFullYear(), now.getMonth() - back, 1)), dateTo: localDay(new Date(now.getFullYear(), now.getMonth() - back + 1, 0)) };
};
const PERIODS = [['this', 'This month'], ['last', 'Last month'], ['all', 'All time'], ['custom', 'Choose dates']] as const;
type Period = (typeof PERIODS)[number][0];

export default function ReportsPage() {
  const { activeRole, activeTenantId, token, isLoading } = useAuth();
  const [period, setPeriod] = useState<Period>('this');
  const [dates, setDates] = useState<{ dateFrom: string; dateTo: string }>(() => monthDays(0));
  const [branchId, setBranchId] = useState('');
  const [branches, setBranches] = useState<{ id: string; name: string }[]>([]);
  const [data, setData] = useState<ReportsOverviewResponse | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState<ReportKey | 'all' | null>(null);
  const latest = useRef(0);
  const allowed = ['OWNER', 'MANAGER', 'ACCOUNTANT'].includes(activeRole || ''), ready = !!token && !!activeTenantId && allowed;

  const load = useCallback(async () => {
    if (!ready) return;
    const turn = ++latest.current;
    setBusy(true); setError('');
    try {
      const overview = await getApiClient().getReportsOverview({ dateFrom: dates.dateFrom || undefined, dateTo: dates.dateTo || undefined, branchId: branchId || undefined });
      if (turn === latest.current) setData(overview);
    } catch (e) {
      if (turn === latest.current) { setData(null); setError(e instanceof Error ? e.message : 'Could not load the reports.'); }
    } finally {
      if (turn === latest.current) setBusy(false);
    }
  }, [ready, dates, branchId, activeTenantId]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!ready) return;
    setBranchId('');
    getApiClient().getBranches().then((list: { id: string; name: string }[]) => setBranches(Array.isArray(list) ? list : []), () => setBranches([]));
  }, [ready, activeTenantId]);

  const choose = (next: Period) => {
    setPeriod(next);
    if (next !== 'custom') setDates(next === 'all' ? { dateFrom: '', dateTo: '' } : monthDays(next === 'this' ? 0 : 1));
  };

  const download = async (key: ReportKey | 'all', dated: boolean) => {
    setSaving(key); setError('');
    try {
      const blob = await getApiClient().getReportCsv(key, { dateFrom: dates.dateFrom || undefined, dateTo: dates.dateTo || undefined, branchId: branchId || undefined });
      const span = !dated ? localDay(new Date()) : dates.dateFrom || dates.dateTo ? `${dates.dateFrom || 'start'}-to-${dates.dateTo || localDay(new Date())}` : 'all-time';
      const url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = `${key === 'all' ? 'all-reports' : key}-${span}.csv`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The file could not be downloaded.');
    } finally {
      setSaving(null);
    }
  };

  if (!isLoading && !allowed) {
    return <Card className="mx-auto mt-10 max-w-xl"><CardHeader>
      <CardTitle className="flex items-center gap-2 text-rose-700"><ShieldAlert className="h-5 w-5" />You cannot open reports</CardTitle>
      <CardDescription>Only the owner, a manager or the accountant can see them.</CardDescription>
    </CardHeader></Card>;
  }

  const show = ({ value, kind }: ReportCard['stats'][number]) => kind === 'money' ? value.toLocaleString('en-IN', { style: 'currency', currency: data!.currency, maximumFractionDigits: Number.isInteger(value) ? 0 : 2 })
    : kind === 'percent' ? `${value}%` : kind === 'hours' ? `${value.toLocaleString('en-IN')} h` : value.toLocaleString('en-IN');

  return <div className="space-y-5 pb-16">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-stone-900 sm:text-3xl dark:text-stone-100">Reports</h1>
        <p className="mt-1 text-sm text-stone-600 dark:text-stone-400">Download any list as a CSV file. It opens in Excel or Google Sheets.</p>
      </div>
      <Button variant="primary" onClick={() => void download('all', true)} disabled={!data || !!saving} className="w-full sm:w-auto">
        {saving === 'all' ? <Loader2 aria-hidden className="mr-2 h-4 w-4 animate-spin" /> : <Download aria-hidden className="mr-2 h-4 w-4" />}{saving === 'all' ? 'Preparing…' : 'Download all CSV'}
      </Button>
    </div>

    <div className="flex flex-wrap items-center gap-3">
      <div role="group" aria-label="Period" className="flex flex-wrap gap-1 rounded-xl border border-stone-200 bg-white p-1 dark:border-stone-800 dark:bg-stone-900">
        {PERIODS.map(([key, label]) => <button key={key} type="button" aria-pressed={period === key} onClick={() => choose(key)}
          className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors sm:px-3 ${period === key ? 'bg-emerald-700 text-white' : 'text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800'}`}>{label}</button>)}
      </div>
      {period === 'custom' && <div className="flex items-center gap-2 text-xs text-stone-500">
        <input type="date" aria-label="From" value={dates.dateFrom} max={dates.dateTo || undefined} onChange={(e) => setDates((d) => ({ ...d, dateFrom: e.target.value }))} className={FIELD} />to
        <input type="date" aria-label="To" value={dates.dateTo} min={dates.dateFrom || undefined} onChange={(e) => setDates((d) => ({ ...d, dateTo: e.target.value }))} className={FIELD} />
      </div>}
      {branches.length > 1 && <select aria-label="Branch" value={branchId} onChange={(e) => setBranchId(e.target.value)} className={`${FIELD} min-w-0 max-w-52`}>
        <option value="">All branches</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select>}
      <button type="button" onClick={() => void load()} aria-label="Refresh" title="Refresh" className={FIELD}><RefreshCw aria-hidden className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} /></button>
    </div>

    {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">{error}</p>}

    {!!data?.notifications.length && <section aria-label="Needs your attention" className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
      {data.notifications.map((n) => <Link key={n.id} href={n.href} className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm transition-colors hover:border-emerald-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${NOTICE[n.severity]}`}>
        <span className="min-w-0"><strong className="block">{n.title}</strong><span className="text-xs opacity-80">{n.detail}</span></span><ChevronRight aria-hidden className="h-4 w-4 shrink-0" />
      </Link>)}
    </section>}

    {!data ? !error && <div role="status" aria-label="Loading reports" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">{Array.from({ length: 12 }, (_, i) => <div key={i} className="h-60 animate-pulse rounded-2xl bg-stone-100 dark:bg-stone-900" />)}</div>
      : <div aria-busy={busy} className={`grid grid-cols-2 gap-3 transition-opacity sm:gap-4 lg:grid-cols-3 xl:grid-cols-4 ${busy ? 'opacity-60' : ''}`}>
        {data.cards.map((card) => {
          const { title, about, href, Icon, color } = REPORTS[card.key], [main, ...rest] = card.stats;
          return <section key={card.key} aria-label={title} className="flex min-w-0 flex-col rounded-2xl border border-stone-200 bg-white p-3 sm:p-5 dark:border-stone-800 dark:bg-stone-900">
            <div className="flex items-start gap-2.5 sm:gap-3">
              <span className="shrink-0 rounded-xl p-2 text-white" style={{ background: CHART[color] }}><Icon aria-hidden className="h-4 w-4 sm:h-5 sm:w-5" /></span>
              <div className="min-w-0"><h2 className="text-sm font-bold leading-tight text-stone-900 sm:text-base dark:text-stone-100"><Link href={href} className="hover:text-emerald-700 hover:underline dark:hover:text-emerald-400">{title}</Link></h2>
                <p className="mt-0.5 hidden text-xs text-stone-500 sm:block dark:text-stone-400">{about}</p></div>
            </div>
            <p className="mt-4 truncate text-xl font-extrabold tracking-tight tabular-nums text-stone-900 sm:text-3xl dark:text-stone-100" title={show(main!)}>{show(main!)}</p>
            <p className="text-xs text-stone-500 dark:text-stone-400">{main!.label}</p>
            <dl className="mt-3 flex-1 space-y-1.5 border-t border-stone-100 pt-3 text-xs dark:border-stone-800">{rest.map((s) => <div key={s.label} className="flex items-baseline justify-between gap-2"><dt className="min-w-0 text-stone-600 dark:text-stone-400">{s.label}</dt><dd className="shrink-0 font-bold tabular-nums text-stone-900 dark:text-stone-100">{show(s)}</dd></div>)}</dl>
            <button type="button" onClick={() => void download(card.key, card.period)} disabled={!card.rows || !!saving} aria-label={`Download ${title} as CSV`}
              className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-700/30 bg-emerald-50 px-2 py-2.5 text-xs font-bold text-emerald-800 transition-colors hover:bg-emerald-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-950">
              {saving === card.key ? <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" /> : <Download aria-hidden className="h-3.5 w-3.5" />}{card.rows ? 'Download CSV' : 'No records'}
            </button>
            <p className="mt-2 text-center text-[11px] text-stone-500 dark:text-stone-400">{card.rows.toLocaleString('en-IN')} {card.rows === 1 ? 'row' : 'rows'} · {card.period ? PERIODS.find(([key]) => key === period)![1].replace('Choose dates', 'Chosen dates') : 'As of today'}</p>
          </section>;
        })}
      </div>}
  </div>;
}
