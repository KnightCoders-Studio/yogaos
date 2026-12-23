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

export default function UnifiedFinancePage() {
  const { activeRole, activeTenantId, token, isLoading } = useAuth();
  const [data, setData] = useState<FinanceDashboardResponse | null>(null);
  const [branches, setBranches] = useState<any[]>([]);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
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
            Unified Studio Finance
          </h1>
          <p className="text-xs text-stone-500 dark:text-stone-400">
            Consolidated view of verified collections, refunds, dues, teacher payouts, and expenses from canonical records.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/billing/invoices"><Button variant="outline" size="sm">Invoices &amp; PDFs</Button></Link>
          <Link href="/payroll"><Button variant="outline" size="sm">Teacher Payroll</Button></Link>
          <Link href="/website/registrations"><Button variant="outline" size="sm">Website Payments</Button></Link>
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
        <Button variant="outline" size="sm" onClick={() => void loadDashboard()}>
          <RefreshCw className="h-3.5 w-3.5 mr-1" /> Apply
        </Button>
      </div>

      {!totals.taxConfigComplete && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
          Tax/business configuration is incomplete (legal entity name or GSTIN missing). Configure it in{' '}
          <Link href="/settings" className="font-semibold underline">Studio Settings</Link> before issuing legal tax invoices.
        </div>
      )}

      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">{error}</div>}

      {/* Core KPI Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card><CardContent className="pt-5"><p className="text-xs text-stone-500">Gross Collections</p><p className="mt-1 text-2xl font-bold">{money(totals.grossCollections, cur)}</p></CardContent></Card>
        <Card><CardContent className="pt-5"><p className="text-xs text-stone-500">Refunds</p><p className="mt-1 text-2xl font-bold text-rose-700">{money(totals.totalRefunds, cur)}</p></CardContent></Card>
        <Card><CardContent className="pt-5"><p className="text-xs text-stone-500">Net Collected Revenue</p><p className="mt-1 text-2xl font-bold text-emerald-700">{money(totals.netCollectedRevenue, cur)}</p></CardContent></Card>
        <Card><CardContent className="pt-5"><p className="text-xs text-stone-500">Outstanding Dues</p><p className="mt-1 text-2xl font-bold text-amber-700">{money(totals.outstandingDuesAmount, cur)}</p></CardContent></Card>
        <Card><CardContent className="pt-5"><p className="text-xs text-stone-500">Pending Payments ({totals.pendingPaymentsCount})</p><p className="mt-1 text-xl font-bold">{money(totals.pendingPaymentsAmount, cur)}</p></CardContent></Card>
        <Card><CardContent className="pt-5"><p className="text-xs text-stone-500">Failed Payments ({totals.failedPaymentsCount})</p><p className="mt-1 text-xl font-bold text-rose-600">{money(totals.failedPaymentsAmount, cur)}</p></CardContent></Card>
        <Card><CardContent className="pt-5"><p className="text-xs text-stone-500">Teacher Payouts (Paid / Pending)</p><p className="mt-1 text-base font-bold">{money(totals.teacherPayoutsPaid, cur)} / {money(totals.teacherPayoutsPending, cur)}</p><p className="text-[10px] text-stone-400">Recorded payouts — not proof of bank transfer</p></CardContent></Card>
        <Card><CardContent className="pt-5"><p className="text-xs text-stone-500">Store Sales</p><p className="mt-1 text-xl font-bold text-emerald-700">{money(totals.storeSalesTotal, cur)}</p><p className="text-[10px] text-stone-500">Paid shop orders and counter sales</p></CardContent></Card>
        <Card><CardContent className="pt-5"><p className="text-xs text-stone-500">Studio Expenses</p><p className="mt-1 text-xl font-bold">{money(totals.studioExpensesTotal, cur)}</p><p className="text-[10px] text-stone-500">Net Cash Position: {money(totals.netOperatingCashPosition, cur)}</p></CardContent></Card>
      </div>

      {/* Attention Items */}
      {data.attentionItems.length > 0 && (
        <Card className="border-amber-300 bg-amber-50/40 dark:border-amber-900 dark:bg-amber-950/20">
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              Items Requiring Attention ({data.attentionItems.length})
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
              <CardHeader className="pb-2"><CardTitle className="text-base">Revenue by Branch</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-xs">{renderBarList(data.byBranch, 'No collections yet.')}</CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base">Revenue by Payment Method</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-xs">{renderBarList(data.byPaymentMethod, 'No collections yet.')}</CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base">Revenue by Batch</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-xs">{renderBarList(data.byBatch, 'No batch-linked website collections yet.')}</CardContent>
            </Card>
          </div>
        );
      })()}

      {/* Recent Transactions */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Recent Transactions ({data.recentTransactions.length})</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {data.recentTransactions.length === 0 ? (
            <p className="py-6 text-center text-xs text-stone-500">No payment transactions recorded yet.</p>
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
                  <th className="py-2">Recon</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                {data.recentTransactions.map((t) => (
                  <tr key={t.id}>
                    <td className="py-2 pr-3 whitespace-nowrap">{new Date(t.paidAt).toLocaleDateString()}</td>
                    <td className="py-2 pr-3 font-mono">{t.receiptNumber || '—'}</td>
                    <td className="py-2 pr-3 font-medium">{t.studentName}</td>
                    <td className="py-2 pr-3">{t.paymentMode}{t.isSandbox ? ' (SANDBOX)' : ''}</td>
                    <td className="py-2 pr-3 font-mono font-semibold">{money(t.amount, t.currency)}</td>
                    <td className="py-2 pr-3"><Badge variant={t.status === 'COMPLETED' ? 'success' : 'outline'}>{t.status}</Badge></td>
                    <td className="py-2">{t.reconciliationStatus}</td>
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
