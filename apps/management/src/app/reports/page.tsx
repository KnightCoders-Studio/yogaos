'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { BarChart3, Bell, Download, RefreshCw, ShieldAlert } from 'lucide-react';
import { getApiClient } from '@yogaos/api-client';
import type { ReportsOverviewResponse } from '@yogaos/contracts';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, SkeletonCard } from '@yogaos/ui';
import { useAuth } from '../../context/auth-context';

function money(amount: number, currency = 'INR') {
  try {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 2 }).format(amount);
  } catch {
    return `${currency} ${amount}`;
  }
}

export default function ReportsAndOperationsPage() {
  const { activeRole, activeTenantId, token, isLoading } = useAuth();
  const [data, setData] = useState<ReportsOverviewResponse | null>(null);
  const [branches, setBranches] = useState<any[]>([]);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [branchId, setBranchId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const allowed = ['OWNER', 'MANAGER', 'ACCOUNTANT'].includes(activeRole || '');

  const load = useCallback(async () => {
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
      const [overview, brs] = await Promise.all([
        client.getReportsOverview({
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
          branchId: branchId || undefined,
        }),
        client.getBranches().catch(() => []),
      ]);
      setData(overview);
      setBranches(Array.isArray(brs) ? brs : []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load reports.');
    } finally {
      setLoading(false);
    }
  }, [token, activeTenantId, allowed, dateFrom, dateTo, branchId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleExportCsv = async () => {
    if (!token || !activeTenantId) return;
    try {
      const params = new URLSearchParams();
      if (dateFrom) params.append('dateFrom', dateFrom);
      if (dateTo) params.append('dateTo', dateTo);
      if (branchId) params.append('branchId', branchId);
      const qs = params.toString() ? `?${params.toString()}` : '';
      const base = getApiClient().getBaseUrl();
      const res = await fetch(`${base}/reports/export/overview.csv${qs}`, {
        headers: { Authorization: `Bearer ${token}`, 'X-Tenant-ID': activeTenantId },
      });
      if (!res.ok) throw new Error('CSV export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'yogaos-reports-overview.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err: any) {
      setError(err?.message || 'Failed to export CSV.');
    }
  };

  if (isLoading || loading) {
    return (
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3 py-4">
        {[1, 2, 3, 4, 5, 6].map((k) => <SkeletonCard key={k} lines={4} />)}
      </div>
    );
  }

  if (!allowed) {
    return (
      <Card className="mx-auto max-w-xl mt-10">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-rose-700">
            <ShieldAlert className="h-5 w-5" />
            Authorized Access Required
          </CardTitle>
          <CardDescription>Owner, Manager, or Accountant permissions are required to view studio reports.</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  if (!data) {
    return (
      <Card className="mx-auto max-w-xl mt-10">
        <CardContent className="py-8 text-center space-y-3">
          <p className="text-sm text-rose-600">{error || 'Unable to load reports.'}</p>
          <Button variant="outline" size="sm" onClick={() => void load()}>Retry</Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6 pb-16">
      {/* Header */}
      <div className="flex flex-col gap-3 border-b border-stone-200 pb-4 dark:border-stone-800 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <BarChart3 className="h-6 w-6 text-emerald-700" />
            Reports &amp; Operations Center
          </h1>
          <p className="text-xs text-stone-500">
            Live multi-phase operational overview · {data.timezone} · {data.currency}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/settings"><Button variant="outline" size="sm">Studio Setup</Button></Link>
          <Link href="/finance"><Button variant="outline" size="sm">Finance</Button></Link>
          <Link href="/website"><Button variant="outline" size="sm">Website</Button></Link>
          <Link href="/engagement"><Button variant="outline" size="sm">Engagement</Button></Link>
          <Button variant="outline" size="sm" onClick={() => void handleExportCsv()}>
            <Download className="h-3.5 w-3.5 mr-1" /> Export CSV
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-stone-200 bg-white p-3 text-xs dark:border-stone-800 dark:bg-stone-950">
        <div>
          <label className="block font-medium text-stone-500">From</label>
          <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="mt-1 rounded border border-stone-300 px-2.5 py-1.5 dark:border-stone-700 dark:bg-stone-900" />
        </div>
        <div>
          <label className="block font-medium text-stone-500">To</label>
          <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="mt-1 rounded border border-stone-300 px-2.5 py-1.5 dark:border-stone-700 dark:bg-stone-900" />
        </div>
        <div>
          <label className="block font-medium text-stone-500">Branch</label>
          <select value={branchId} onChange={(e) => setBranchId(e.target.value)} className="mt-1 rounded border border-stone-300 px-2.5 py-1.5 dark:border-stone-700 dark:bg-stone-900">
            <option value="">All Branches</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          <RefreshCw className="h-3.5 w-3.5 mr-1" /> Apply
        </Button>
      </div>

      {/* Operational Notifications */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2">
            <Bell className="h-4 w-4 text-emerald-700" />
            Operational Alerts ({data.notifications.length})
          </CardTitle>
          <CardDescription className="text-xs">
            In-app notification center. External delivery providers:
            {' '}Email {data.externalProviders.emailConfigured ? 'configured' : 'not configured'} ·
            {' '}SMS {data.externalProviders.smsConfigured ? 'configured' : 'not configured'} ·
            {' '}WhatsApp {data.externalProviders.whatsappConfigured ? 'configured' : 'not configured'}.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-xs">
          {data.notifications.length === 0 ? (
            <p className="text-stone-500 py-2">All clear — no open operational alerts.</p>
          ) : (
            data.notifications.map((n) => (
              <Link
                key={n.id}
                href={n.href}
                className="flex items-center justify-between gap-3 rounded-xl border border-stone-200/90 p-3 transition-all duration-150 hover:-translate-y-0.5 hover:border-emerald-500 hover:shadow-sm dark:border-stone-800"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <Badge variant={n.severity === 'CRITICAL' ? 'destructive' : n.severity === 'WARNING' ? 'default' : 'outline'}>{n.severity}</Badge>
                    <span className="font-semibold">{n.title}</span>
                  </div>
                  <p className="mt-0.5 text-stone-500">{n.detail}</p>
                </div>
                <span className="shrink-0 text-emerald-700 font-semibold">Open →</span>
              </Link>
            ))
          )}
        </CardContent>
      </Card>

      {/* Report Domain Cards */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Students</CardTitle></CardHeader>
          <CardContent className="space-y-1.5 text-xs">
            <div className="flex justify-between"><span>Active Students</span><strong>{data.students.totalActive}</strong></div>
            <div className="flex justify-between"><span>New in Period</span><strong>{data.students.newInPeriod}</strong></div>
            <div className="flex justify-between"><span>Active Enrollments</span><strong>{data.students.activeEnrollments}</strong></div>
            <div className="flex justify-between"><span>Attendance Rate</span><strong>{data.students.attendanceRatePercent}%</strong></div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Classes &amp; Batches</CardTitle></CardHeader>
          <CardContent className="space-y-1.5 text-xs">
            <div className="flex justify-between"><span>Active Batches</span><strong>{data.classes.activeBatches}</strong></div>
            <div className="flex justify-between"><span>Upcoming Sessions</span><strong>{data.classes.upcomingSessions}</strong></div>
            <div className="flex justify-between"><span>Completed / Cancelled</span><strong>{data.classes.completedSessions} / {data.classes.cancelledSessions}</strong></div>
            <div className="flex justify-between"><span>Batch Occupancy</span><strong>{data.classes.occupancyPercent}%</strong></div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-stone-100 dark:bg-stone-800"><div className="h-full rounded-full bg-emerald-600 transition-all duration-300" style={{ width: `${Math.min(100, Math.max(0, data.classes.occupancyPercent))}%` }} /></div>
            <div className="flex justify-between"><span>Teacher Coverage</span><strong>{data.classes.teacherCoveragePercent}%</strong></div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-stone-100 dark:bg-stone-800"><div className="h-full rounded-full bg-teal-600 transition-all duration-300" style={{ width: `${Math.min(100, Math.max(0, data.classes.teacherCoveragePercent))}%` }} /></div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Website &amp; Enrollment</CardTitle></CardHeader>
          <CardContent className="space-y-1.5 text-xs">
            <div className="flex justify-between"><span>Website Status</span><strong>{data.website.isPublished ? `Live v${data.website.version}` : 'Draft Only'}</strong></div>
            <div className="flex justify-between"><span>Public Registrations</span><strong>{data.website.totalRegistrations}</strong></div>
            <div className="flex justify-between"><span>Approved &amp; Enrolled</span><strong>{data.website.approvedEnrolled}</strong></div>
            <div className="flex justify-between"><span>Conversion Rate</span><strong>{data.website.conversionRatePercent}%</strong></div>
            <div className="flex justify-between"><span>Website Inquiries</span><strong>{data.website.websiteInquiries}</strong></div>
            <p className="pt-1 text-[10px] text-stone-400">Page-view traffic analytics are not tracked.</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Finance Snapshot</CardTitle></CardHeader>
          <CardContent className="space-y-1.5 text-xs">
            <div className="flex justify-between"><span>Gross Collections</span><strong className="font-mono">{money(data.finance.grossCollections, data.currency)}</strong></div>
            <div className="flex justify-between"><span>Refunds</span><strong className="font-mono text-rose-600">{money(data.finance.totalRefunds, data.currency)}</strong></div>
            <div className="flex justify-between"><span>Net Collections</span><strong className="font-mono text-emerald-700">{money(data.finance.netCollections, data.currency)}</strong></div>
            <div className="flex justify-between"><span>Outstanding Dues</span><strong className="font-mono text-amber-700">{money(data.finance.outstandingDues, data.currency)}</strong></div>
            <div className="flex justify-between"><span>Studio Expenses</span><strong className="font-mono">{money(data.finance.studioExpenses, data.currency)}</strong></div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Student Engagement</CardTitle></CardHeader>
          <CardContent className="space-y-1.5 text-xs">
            <div className="flex justify-between"><span>Self-Practice Entries</span><strong>{data.engagement.selfPracticeEntries}</strong></div>
            <div className="flex justify-between"><span>Self-Practice Minutes</span><strong>{data.engagement.selfPracticeMinutes} min</strong></div>
            <div className="flex justify-between"><span>Recordings (Ready / Failed)</span><strong>{data.engagement.readyRecordings} / {data.engagement.failedRecordings}</strong></div>
            <div className="flex justify-between"><span>Badges Awarded</span><strong>{data.engagement.badgesAwarded}</strong></div>
            <div className="flex justify-between"><span>Open GPS Exceptions</span><strong>{data.engagement.gpsExceptionsOpen}</strong></div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">External Integrations Status</CardTitle></CardHeader>
          <CardContent className="space-y-1.5 text-xs">
            <div className="flex justify-between"><span>Razorpay</span><Badge variant={data.externalProviders.razorpayConfigured ? 'success' : 'outline'}>{data.externalProviders.razorpayConfigured ? 'Configured' : 'Sandbox'}</Badge></div>
            <div className="flex justify-between"><span>Stripe</span><Badge variant={data.externalProviders.stripeConfigured ? 'success' : 'outline'}>{data.externalProviders.stripeConfigured ? 'Configured' : 'Not Set'}</Badge></div>
            <div className="flex justify-between"><span>LiveKit Egress</span><Badge variant={data.externalProviders.livekitEgressConfigured ? 'success' : 'outline'}>{data.externalProviders.livekitEgressConfigured ? 'Configured' : 'Not Set'}</Badge></div>
            <div className="flex justify-between"><span>Email / SMS / WA</span><Badge variant="outline">{[data.externalProviders.emailConfigured && 'Email', data.externalProviders.smsConfigured && 'SMS', data.externalProviders.whatsappConfigured && 'WA'].filter(Boolean).join(', ') || 'None'}</Badge></div>
          </CardContent>
        </Card>
      </div>

      {/* Teacher Workload Table */}
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">Teacher Workload</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto">
          {data.teachers.length === 0 ? (
            <p className="text-xs text-stone-500 py-4 text-center">No active teacher profiles found.</p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-stone-200 text-stone-500 dark:border-stone-800">
                <tr>
                  <th className="py-2 pr-3">Teacher</th>
                  <th className="py-2 pr-3">Assigned Batches</th>
                  <th className="py-2 pr-3">Scheduled</th>
                  <th className="py-2">Completed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                {data.teachers.map((t) => (
                  <tr key={t.instructorId}>
                    <td className="py-2 pr-3 font-medium">{t.name}</td>
                    <td className="py-2 pr-3">{t.assignedBatches}</td>
                    <td className="py-2 pr-3">{t.scheduledSessions}</td>
                    <td className="py-2">{t.completedSessions}</td>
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
