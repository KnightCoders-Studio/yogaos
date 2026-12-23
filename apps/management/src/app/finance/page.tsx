'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Download,
  RefreshCw,
  ShieldAlert,
  Wallet,
} from 'lucide-react';
import { getApiClient } from '@yogaos/api-client';
import type { FinanceDashboardResponse } from '@yogaos/contracts';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, SkeletonCard, SkeletonTable } from '@yogaos/ui';
import { useAuth } from '../../context/auth-context';

function money(amount: number, currency = 'INR') {
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${currency} ${amount}`;
  }
}

const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** First and last day of a month; `back` = 1 is last month. */
const monthDays = (back: number) => {
  const now = new Date();
  return [localDay(new Date(now.getFullYear(), now.getMonth() - back, 1)), localDay(new Date(now.getFullYear(), now.getMonth() - back + 1, 0))] as const;
};

export default function UnifiedFinancePage() {
  const { activeRole, activeTenantId, token, isLoading } = useAuth();
  const [data, setData] = useState<FinanceDashboardResponse | null>(null);
  const [branches, setBranches] = useState<any[]>([]);
  const [dateFrom, setDateFrom] = useState(() => monthDays(0)[0]);
  const [dateTo, setDateTo] = useState(() => monthDays(0)[1]);
  const [branchId, setBranchId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const allowed = activeRole === 'OWNER' || activeRole === 'ACCOUNTANT';

  const loadDashboard = useCallback(async () => {
    if (!token || !activeTenantId || !allowed) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      const [dash, brs] = await Promise.all([
        client.getFinanceDashboard({
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
          branchId: branchId || undefined,
        }),
        client.getBranches().catch(() => []),
      ]);
      setData(dash);
      setBranches(Array.isArray(brs) ? brs : []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load unified finance dashboard.');
    } finally {
      setLoading(false);
    }
  }, [token, activeTenantId, allowed, dateFrom, dateTo, branchId]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const handleExportCsv = async (kind: 'transactions' | 'dues') => {
    if (!token || !activeTenantId) return;
    try {
      const params = new URLSearchParams();
      if (dateFrom) params.append('dateFrom', dateFrom);
      if (dateTo) params.append('dateTo', dateTo);
      if (branchId) params.append('branchId', branchId);
      const qs = params.toString() ? `?${params.toString()}` : '';
      const base = getApiClient().getBaseUrl();
      const res = await fetch(`${base}/finance/exports/${kind}.csv${qs}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Tenant-ID': activeTenantId,
        },
      });
      if (!res.ok) throw new Error('Failed to export CSV');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `yogaos-${kind}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err: any) {
      setError(err?.message || 'CSV export failed.');
    }
  };

  if (isLoading || loading) {
    return (
      <div className="space-y-6 py-2">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[1, 2, 3, 4].map((k) => <SkeletonCard key={k} lines={2} />)}
        </div>
        <SkeletonTable rows={5} cols={6} />
      </div>
    );
  }

  if (!allowed) {
    return (
      <Card className="mx-auto max-w-xl mt-10">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-rose-700">
            <ShieldAlert className="h-5 w-5" />
            Owner / Accountant Access Required
          </CardTitle>
          <CardDescription>
            Private studio finance records are restricted to authorized Owner and Accountant roles.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  if (!data) {
    return (
      <Card className="mx-auto max-w-xl mt-10">
        <CardContent className="py-8 text-center space-y-3">
          <p className="text-sm text-rose-600">{error || 'Unable to load finance data.'}</p>
          <Button variant="outline" size="sm" onClick={() => void loadDashboard()}>Retry</Button>
        </CardContent>
      </Card>
    );
  }

  const { totals } = data;
  const cur = totals.currency;

  return (
    <div className="space-y-6 pb-16">
      {/* Header */}
      <div className="flex flex-col gap-3 border-b border-stone-200 pb-4 dark:border-stone-800 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Wallet className="h-6 w-6 text-emerald-700" />
            Finance summary
          </h1>
          <p className="text-xs text-stone-500 dark:text-stone-400">
            Money in, money out and what is left. Only confirmed payments are counted.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/billing/invoices"><Button variant="outline" size="sm">Payments &amp; invoices</Button></Link>
          <Link href="/payroll"><Button variant="outline" size="sm">Teacher Payroll</Button></Link>
          <Link href="/website/registrations"><Button variant="outline" size="sm">Join requests</Button></Link>
          <Button variant="outline" size="sm" onClick={() => void handleExportCsv('transactions')}>
            <Download className="h-3.5 w-3.5 mr-1" /> Transactions CSV
          </Button>
          <Button variant="outline" size="sm" onClick={() => void handleExportCsv('dues')}>
            <Download className="h-3.5 w-3.5 mr-1" /> Dues CSV
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-stone-200 bg-white p-3 text-xs dark:border-stone-800 dark:bg-stone-950">
        <div>
          <label className="block font-medium text-stone-500">From Date</label>
          <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="mt-1 rounded border border-stone-300 px-2.5 py-1.5 dark:border-stone-700 dark:bg-stone-900" />
        </div>
        <div>
          <label className="block font-medium text-stone-500">To Date</label>
          <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="mt-1 rounded border border-stone-300 px-2.5 py-1.5 dark:border-stone-700 dark:bg-stone-900" />
        </div>
        <div>
          <label className="block font-medium text-stone-500">Branch</label>
          <select value={branchId} onChange={(e) => setBranchId(e.target.value)} className="mt-1 rounded border border-stone-300 px-2.5 py-1.5 dark:border-stone-700 dark:bg-stone-900">
            <option value="">All Branches</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </div>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Period">
          {([['This month', ...monthDays(0)], ['Last month', ...monthDays(1)], ['All time', '', '']] as const).map(([label, from, to]) => (
            <button key={label} type="button" aria-pressed={dateFrom === from && dateTo === to} onClick={() => { setDateFrom(from); setDateTo(to); }}
              className={`rounded px-2.5 py-1.5 font-semibold ${dateFrom === from && dateTo === to ? 'bg-emerald-700 text-white' : 'bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300'}`}>{label}</button>
          ))}
        </div>
        <Button variant="outline" size="sm" onClick={() => void loadDashboard()}>
          <RefreshCw className="h-3.5 w-3.5 mr-1" /> Refresh
        </Button>
      </div>

      {!totals.taxConfigComplete && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
          Tax/business configuration is incomplete (legal entity name or GSTIN missing). Configure it in{' '}
          <Link href="/settings" className="font-semibold underline">Studio Settings</Link> before issuing legal tax invoices.
        </div>
      )}

      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">{error}</div>}

      {/* Money in − money out = money left */}
      {(() => {
        const moneyIn = totals.netCollectedRevenue + totals.storeSalesTotal, moneyOut = totals.teacherPayoutsPaid + totals.studioExpensesTotal, left = totals.netOperatingCashPosition;
        const line = (label: string, value: number, href?: string) => (
          <div key={label} className="flex justify-between gap-3 py-1 text-xs">
            {href ? <Link href={href} className="underline decoration-stone-300 underline-offset-2">{label}</Link> : <span>{label}</span>}
            <span className="font-semibold tabular-nums">{money(value, cur)}</span>
          </div>
        );
        return (
          <div className="grid gap-3 md:grid-cols-3">
            <Card><CardContent className="pt-5">
              <p className="text-sm font-semibold text-stone-600 dark:text-stone-300">Money in</p>
              <p className="mt-1 mb-3 text-2xl font-bold text-emerald-700 dark:text-emerald-400">{money(moneyIn, cur)}</p>
              {line('Student fees', totals.grossCollections, '/billing/invoices')}
              {totals.totalRefunds > 0 && line('Refunds given', -totals.totalRefunds, '/billing')}
              {line('Shop sales', totals.storeSalesTotal, '/inventory')}
            </CardContent></Card>
            <Card><CardContent className="pt-5">
              <p className="text-sm font-semibold text-stone-600 dark:text-stone-300">Money out</p>
              <p className="mt-1 mb-3 text-2xl font-bold text-rose-700 dark:text-rose-400">{money(moneyOut, cur)}</p>
              {line('Teacher salary paid', totals.teacherPayoutsPaid, '/payroll')}
              {line('Rent and other expenses', totals.studioExpensesTotal, '/institute?section=expenses')}
              <p className="mt-1 text-[11px] text-stone-500">Salary counts once marked paid. It is a record, not proof of bank transfer.</p>
            </CardContent></Card>
            <Card className={left < 0 ? 'border-rose-300' : 'border-emerald-300'}><CardContent className="pt-5">
              <p className="text-sm font-semibold text-stone-600 dark:text-stone-300">{left < 0 ? 'Loss' : 'Money left'}</p>
              <p className="mt-1 mb-3 text-2xl font-bold">{money(left, cur)}</p>
              <p className="text-xs text-stone-500">Money in − money out</p>
            </CardContent></Card>
          </div>
        );
      })()}

      {/* Not counted above */}
      <section aria-labelledby="not-counted" className="space-y-2">
        <h2 id="not-counted" className="text-sm font-semibold text-stone-600 dark:text-stone-300">Not counted yet</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Card><CardContent className="pt-5"><p className="text-xs text-stone-500">Fees due from students ({data.studentDues.length})</p><p className="mt-1 text-xl font-bold text-amber-700 dark:text-amber-400">{money(totals.outstandingDuesAmount, cur)}</p><p className="text-[11px] text-stone-500">Unpaid invoices and overdue class fees, as of today</p></CardContent></Card>
          <Card><CardContent className="pt-5"><p className="text-xs text-stone-500">Payments waiting for you to confirm ({totals.pendingPaymentsCount})</p><p className="mt-1 text-xl font-bold">{money(totals.pendingPaymentsAmount, cur)}</p><p className="text-[11px] text-stone-500">{totals.failedPaymentsCount > 0 ? `${totals.failedPaymentsCount} failed or cancelled: ${money(totals.failedPaymentsAmount, cur)}` : 'Counted once you confirm them'}</p></CardContent></Card>
          <Card><CardContent className="pt-5"><p className="text-xs text-stone-500">Payslips to pay</p><p className="mt-1 text-xl font-bold">{money(totals.teacherPayoutsPending, cur)}</p><p className="text-[11px] text-stone-500">Made but not marked paid, as of today</p></CardContent></Card>
        </div>
      </section>

      {data.studentDues.length > 0 && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Fees due from students</CardTitle></CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-stone-200 text-stone-500 dark:border-stone-800"><tr><th className="py-2 pr-3">Student</th><th className="py-2 pr-3">For</th><th className="py-2 pr-3">Due</th><th className="py-2 text-right">Collect</th></tr></thead>
              <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                {data.studentDues.slice(0, 50).map((d) => (
                  <tr key={`${d.invoiceId ?? d.batchId}-${d.studentId}`}>
                    <td className="py-2 pr-3"><p className="font-medium">{d.studentName}</p><p className="text-stone-500">{d.mobilePhone}</p></td>
                    <td className="py-2 pr-3">{d.batchName ? `Class fee, ${d.batchName}` : 'Invoice'}{d.status === 'OVERDUE' && <Badge variant="destructive" className="ml-2">Overdue</Badge>}</td>
                    <td className="py-2 pr-3 font-semibold tabular-nums">{money(d.balanceDue, d.currency)}</td>
                    <td className="py-2 text-right"><Link className="font-semibold text-emerald-700 underline dark:text-emerald-400" href={d.batchId ? `/classes/batches/${d.batchId}?tab=fees` : `/billing/invoices/${d.invoiceId}`}>Collect</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {data.studentDues.length > 50 && <p className="pt-2 text-xs text-stone-500">First 50 shown. Dues CSV has everyone.</p>}
          </CardContent>
        </Card>
      )}

      {/* Attention Items */}
      {data.attentionItems.length > 0 && (
        <Card className="border-amber-300 bg-amber-50/40 dark:border-amber-900 dark:bg-amber-950/20">
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              Needs your attention ({data.attentionItems.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="divide-y divide-amber-200/70 text-xs dark:divide-amber-900/50">
            {data.attentionItems.slice(0, 10).map((it) => (
              <div key={it.id} className="py-2 flex items-center justify-between gap-2">
                <div>
                  <p className="font-semibold">{it.title}</p>
                  <p className="text-stone-500">{it.subtitle}</p>
                </div>
                <span className="font-mono font-semibold">{money(it.amount, it.currency)}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Breakdowns */}
      {(() => {
        const renderBarList = (rows: typeof data.byBranch, emptyText: string) => {
          if (rows.length === 0) return <p className="text-stone-500">{emptyText}</p>;
          const maxAmt = Math.max(...rows.map((r) => Math.max(0, Number(r.amount) || 0)), 1);
          return rows.map((r) => {
            const pct = Math.min(100, Math.round(((Number(r.amount) || 0) / maxAmt) * 100));
            return (
              <div key={r.key} className="space-y-1">
                <div className="flex justify-between gap-2">
                  <span className="truncate font-medium text-stone-700 dark:text-stone-200">{r.label} ({r.count})</span>
                  <span className="shrink-0 font-mono font-semibold">{money(r.amount, cur)}</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-stone-100 dark:bg-stone-800">
                  <div className="h-full rounded-full bg-emerald-600 transition-all duration-300 dark:bg-emerald-500" style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          });
        };
        return (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base">Fees by branch</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-xs">{renderBarList(data.byBranch, 'No fees in this period.')}</CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base">Fees by payment method</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-xs">{renderBarList(data.byPaymentMethod, 'No fees in this period.')}</CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base">Fees by batch</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-xs">{renderBarList(data.byBatch, 'No class fees in this period.')}</CardContent>
            </Card>
          </div>
        );
      })()}

      {/* Recent Transactions */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Student payments ({data.recentTransactions.length})</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {data.recentTransactions.length === 0 ? (
            <p className="py-6 text-center text-xs text-stone-500">No payments in this period.</p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-stone-200 text-stone-500 dark:border-stone-800">
                <tr>
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Receipt #</th>
                  <th className="py-2 pr-3">Student</th>
                  <th className="py-2 pr-3">Method</th>
                  <th className="py-2 pr-3">Amount</th>
                  <th className="py-2 pr-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                {data.recentTransactions.map((t) => (
                  <tr key={t.id}>
                    <td className="py-2 pr-3 whitespace-nowrap">{new Date(t.paidAt).toLocaleDateString()}</td>
                    <td className="py-2 pr-3 font-mono">{t.receiptNumber || '—'}</td>
                    <td className="py-2 pr-3 font-medium">{t.studentName}</td>
                    <td className="py-2 pr-3">{t.paymentMode}{t.isSandbox ? ' (test)' : ''}</td>
                    <td className="py-2 pr-3 font-mono font-semibold">{money(t.amount, t.currency)}</td>
                    <td className="py-2 pr-3"><Badge variant={t.status === 'COMPLETED' ? 'success' : 'outline'}>{({ COMPLETED: 'Received', PENDING: 'Waiting', FAILED: 'Failed', REFUNDED: 'Refunded', PARTIALLY_REFUNDED: 'Part refunded' } as Record<string, string>)[t.status] ?? t.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
