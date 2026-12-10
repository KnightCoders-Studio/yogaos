'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useAuth } from '../../context/auth-context';
import { StudioOnboardingWizard } from '../../components/onboarding-wizard';
import { getApiClient } from '@yogaos/api-client';
import {
  DashboardOperationsData,
  BranchDetails,
} from '@yogaos/contracts';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Badge,
  Button,
} from '@yogaos/ui';
import {
  Calendar,
  Users,
  CreditCard,
  Layers,
  Building2,
  RefreshCw,
  Plus,
  Play,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  ArrowUpRight,
  TrendingUp,
  Activity,
  Radio,
  SlidersHorizontal,
} from 'lucide-react';

export default function DashboardPage() {
  const { user, memberships, activeTenantId, activeRole, isLoading } = useAuth();

  // Dashboard state
  const [data, setData] = useState<DashboardOperationsData | null>(null);
  const [branches, setBranches] = useState<BranchDetails[]>([]);
  const [branchesLoaded, setBranchesLoaded] = useState(false);
  const [selectedBranchId, setSelectedBranchId] = useState<string>('');
  const [dateFilter, setDateFilter] = useState<string>(() => {
    return new Date().toISOString().split('T')[0];
  });
  const [loadingMetrics, setLoadingMetrics] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionSuccessMsg, setActionSuccessMsg] = useState<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  // New org modal
  const [creatingOrg, setCreatingOrg] = useState(false);
  const [orgName, setOrgName] = useState('');
  const [orgSlug, setOrgSlug] = useState('');

  const activeOrg = memberships.find((m) => m.tenantId === activeTenantId);
  const userRole = activeRole || activeOrg?.role || '';
  const isOwnerOrManager = ['OWNER', 'MANAGER'].includes(userRole);

  useEffect(() => {
    if (!activeTenantId) {
      setBranches([]);
      setBranchesLoaded(false);
      return;
    }
    let cancelled = false;
    setBranchesLoaded(false);
    const client = getApiClient();
    client
      .getBranches()
      .then((branchList) => {
        if (!cancelled) {
          setBranches(branchList || []);
          setBranchesLoaded(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setBranches([]);
          setBranchesLoaded(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeTenantId]);

  const fetchDashboardData = useCallback(async () => {
    if (!activeTenantId) return;
    setLoadingMetrics(true);
    setErrorMsg(null);
    try {
      const client = getApiClient();
      const opsData = await client.getDashboardOperations({
        branchId: selectedBranchId || undefined,
        startDate: dateFilter ? `${dateFilter}T00:00:00.000Z` : undefined,
        endDate: dateFilter ? `${dateFilter}T23:59:59.999Z` : undefined,
      });
      setData(opsData);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to load operational dashboard metrics');
    } finally {
      setLoadingMetrics(false);
    }
  }, [activeTenantId, selectedBranchId, dateFilter]);

  useEffect(() => {
    if (activeTenantId) {
      fetchDashboardData();
    }
  }, [activeTenantId, fetchDashboardData]);

  const handleRetryReminder = async (reminderId: string) => {
    setRetryingId(reminderId);
    setActionSuccessMsg(null);
    try {
      const client = getApiClient();
      await client.retryBillingReminder(reminderId);
      setActionSuccessMsg('Notification redelivery initiated successfully.');
      await fetchDashboardData();
    } catch (err: any) {
      setErrorMsg(`Failed to retry notification: ${err?.message || 'Unknown error'}`);
    } finally {
      setRetryingId(null);
    }
  };

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const client = getApiClient();
      await client.createOrganization({
        name: orgName,
        slug: orgSlug.toLowerCase(),
        currency: 'INR',
        timezone: 'Asia/Kolkata',
      });
      setCreatingOrg(false);
      setOrgName('');
      setOrgSlug('');
      window.location.reload();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to create organization');
    }
  };

  if (isLoading) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3">
        <div className="h-7 w-7 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent" />
        <p className="text-sm font-medium text-stone-500">Verifying studio session...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center text-center px-4">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200">
          <Building2 className="h-6 w-6" />
        </div>
        <h2 className="text-2xl font-bold tracking-tight text-stone-900">Authentication Required</h2>
        <p className="mt-2 max-w-sm text-sm text-stone-600">
          Please sign in to access your studio management workspace and live conductor engine.
        </p>
        <div className="mt-6 flex items-center gap-3">
          <Link href="/login">
            <Button variant="primary" size="md">Sign In</Button>
          </Link>
          <Link href="/register">
            <Button variant="outline" size="md">Create Account</Button>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 sm:space-y-8 animate-in fade-in-50 duration-300">
      <Link href="/institute" className="block rounded-xl border border-emerald-200 bg-emerald-50 p-4 font-semibold text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">Institute Management — Courses, YTTC, retreats, store &amp; reports →</Link>
      {activeOrg&&<Link href="/admissions" className="text-sm font-semibold text-emerald-700 underline dark:text-emerald-300">Admissions &amp; Recruitment →</Link>}{activeOrg&&<Link href={`${process.env.NEXT_PUBLIC_ACADEMY_URL||'http://localhost:3000'}/site/${activeOrg.organizationSlug}`} className="text-sm text-emerald-700 underline dark:text-emerald-300">Open public institute website →</Link>}
      {/* Top Header & Quick Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-stone-200/80 pb-6">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-stone-900">
              {activeOrg ? activeOrg.organizationName : 'Studio Dashboard'}
            </h1>
            {userRole && (
              <Badge
                variant={userRole === 'OWNER' ? 'default' : userRole === 'MANAGER' ? 'success' : 'outline'}
                className="text-xs uppercase font-bold tracking-wider px-2 py-0.5"
              >
                {userRole}
              </Badge>
            )}
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 border border-emerald-200/70">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 animate-pulse" />
              Live Hub
            </span>
          </div>
          <p className="mt-1.5 text-xs sm:text-sm text-stone-600">
            Studio Operations & Live Metric Control Center • Logged in as <span className="font-semibold text-stone-900">{user.fullName}</span>
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Button
            variant="outline"
            size="sm"
            onClick={() => fetchDashboardData()}
            disabled={loadingMetrics}
            className="h-9 px-3 text-xs font-medium shadow-2xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loadingMetrics ? 'animate-spin' : ''}`} />
            {loadingMetrics ? 'Refreshing...' : 'Refresh'}
          </Button>
          <Button
            variant={creatingOrg ? 'outline' : 'primary'}
            size="sm"
            onClick={() => setCreatingOrg(!creatingOrg)}
            className="h-9 px-3 text-xs font-medium shadow-2xs"
          >
            {creatingOrg ? 'Cancel' : (
              <>
                <Plus className="h-3.5 w-3.5 mr-1" />
                New Studio
              </>
            )}
          </Button>
        </div>
      </div>

      {actionSuccessMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/80 p-4 text-xs sm:text-sm font-medium text-emerald-800 shadow-2xs">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{actionSuccessMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50/80 p-4 text-xs sm:text-sm font-medium text-red-800 shadow-2xs">
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Studio Creation Wizard Card */}
      {creatingOrg && (
        <StudioOnboardingWizard
          onComplete={() => {
            setCreatingOrg(false);
            fetchDashboardData();
          }}
          onCancel={() => setCreatingOrg(false)}
        />
      )}

      {activeOrg ? (
        <>
          {/* Quick 1-Click Studio Shortcuts */}
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-stone-200/80 bg-stone-50/70 p-2.5 dark:border-stone-800 dark:bg-stone-900/70">
            <span className="px-1.5 text-[11px] font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400">
              Quick Actions:
            </span>
            <Link href="/classes/schedule">
              <Button variant="primary" size="sm" className="h-8 text-xs">
                + Schedule Class
              </Button>
            </Link>
            <Link href="/bookings">
              <Button variant="outline" size="sm" className="h-8 text-xs">
                Bookings &amp; Walk-In
              </Button>
            </Link>
            <Link href="/students">
              <Button variant="outline" size="sm" className="h-8 text-xs">
                Students
              </Button>
            </Link>
            <Link href="/teachers">
              <Button variant="outline" size="sm" className="h-8 text-xs">
                Teachers
              </Button>
            </Link>
            <Link href="/memberships/plans">
              <Button variant="outline" size="sm" className="h-8 text-xs">
                Plans &amp; Pricing
              </Button>
            </Link>
            <Link href="/payroll">
              <Button variant="outline" size="sm" className="h-8 text-xs">
                Payroll &amp; Fees
              </Button>
            </Link>
            {isOwnerOrManager && (
              <Link href="/settings">
                <Button variant="outline" size="sm" className="h-8 text-xs">
                  Branches, Rooms &amp; Team
                </Button>
              </Link>
            )}
          </div>

          {branchesLoaded && branches.length === 0 && isOwnerOrManager && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/80 p-4 text-xs sm:text-sm text-amber-900">
              <div>
                <p className="font-semibold">Studio Setup Incomplete: Add a Branch &amp; Practice Room</p>
                <p className="text-xs text-amber-800 mt-0.5">
                  Create your first physical branch and yoga hall (shala) before scheduling class batches.
                </p>
              </div>
              <Link href="/settings" className="shrink-0">
                <Button variant="primary" size="sm">
                  Add Branch &amp; Room in Settings →
                </Button>
              </Link>
            </div>
          )}

          {/* Operational Filter Control Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-stone-200/80 bg-white p-3 sm:px-4 shadow-2xs">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <Building2 className="h-4 w-4 text-stone-400 shrink-0" />
                <label htmlFor="branch-select" className="text-xs font-semibold text-stone-600">Branch:</label>
                <select
                  id="branch-select"
                  value={selectedBranchId}
                  onChange={(e) => setSelectedBranchId(e.target.value)}
                  className="rounded-lg border border-stone-200 bg-stone-50/70 px-2.5 py-1.5 text-xs font-medium text-stone-800 focus:border-emerald-500 focus:bg-white focus:outline-none cursor-pointer"
                >
                  <option value="">All Branches</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="h-4 w-[1px] bg-stone-200 hidden sm:block" />

              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-stone-400 shrink-0" />
                <label htmlFor="date-filter" className="text-xs font-semibold text-stone-600">Date:</label>
                <input
                  id="date-filter"
                  type="date"
                  value={dateFilter}
                  onChange={(e) => setDateFilter(e.target.value)}
                  className="rounded-lg border border-stone-200 bg-stone-50/70 px-2 py-1 text-xs font-medium text-stone-800 focus:border-emerald-500 focus:bg-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setDateFilter(new Date().toISOString().split('T')[0])}
                  className="rounded-md bg-stone-100 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50 transition-colors"
                >
                  Today
                </button>
              </div>
            </div>

            <div className="flex items-center gap-1.5 text-[11px] text-stone-500">
              <span className="h-1.5 w-1.5 rounded-full bg-stone-400" />
              <span>Tenant:</span>
              <span className="font-mono text-stone-700 truncate max-w-[150px] sm:max-w-none">{activeTenantId}</span>
            </div>
          </div>

          {/* Operational KPI Metric Cards */}
          {data && (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {/* Classes & Capacity Card */}
              <Card className="hover:border-stone-300 dark:hover:border-stone-700 transition-colors">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardDescription className="text-[11px] uppercase font-bold tracking-wider text-stone-500">
                    Sessions &amp; Capacity
                  </CardDescription>
                  <div className="rounded-lg bg-emerald-50 p-1.5 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                    <Calendar className="h-4 w-4" />
                  </div>
                </CardHeader>
                <CardContent className="space-y-2">
                  <div className="text-2xl sm:text-3xl font-extrabold text-stone-900">
                    {data.attendanceSummary.totalScheduledToday}{' '}
                    <span className="text-sm font-semibold text-stone-500">Classes</span>
                  </div>
                  <div className="space-y-1.5 pt-1 border-t border-stone-100 text-xs text-stone-600">
                    <div className="flex justify-between items-center">
                      <span className="text-stone-500">Capacity Utilization:</span>
                      <span className="font-semibold text-stone-900 bg-stone-100 px-1.5 py-0.5 rounded text-[11px]">
                        {data.capacityUtilization.utilizationPercentage}%
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-stone-500">Booked Seats:</span>
                      <span className="font-medium text-stone-800">
                        {data.capacityUtilization.totalBooked} / {data.capacityUtilization.totalCapacity}
                      </span>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Attendance Card */}
              <Card className="hover:border-stone-300 dark:hover:border-stone-700 transition-colors">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardDescription className="text-[11px] uppercase font-bold tracking-wider text-stone-500">
                    Today Attendance
                  </CardDescription>
                  <div className="rounded-lg bg-emerald-50 p-1.5 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                    <Users className="h-4 w-4" />
                  </div>
                </CardHeader>
                <CardContent className="space-y-2">
                  <div className="text-2xl sm:text-3xl font-extrabold text-emerald-700 dark:text-emerald-400">
                    {data.attendanceSummary.attendanceRatePercentage}%{' '}
                    <span className="text-sm font-semibold text-stone-500">Rate</span>
                  </div>
                  <div className="space-y-1.5 pt-1 border-t border-stone-100 text-xs text-stone-600">
                    <div className="flex justify-between items-center">
                      <span className="text-stone-500">Attended Check-ins:</span>
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        {data.attendanceSummary.totalAttended}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-stone-500">No-Shows / Late Cancels:</span>
                      <span className="font-semibold text-amber-700 dark:text-amber-300">
                        {data.attendanceSummary.totalNoShow} / {data.attendanceSummary.totalLateCancel}
                      </span>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Quick Studio Actions Card */}
              <Card className="hover:border-stone-300 dark:hover:border-stone-700 transition-colors sm:col-span-2 lg:col-span-1">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardDescription className="text-[11px] uppercase font-bold tracking-wider text-stone-500">
                    Quick Actions
                  </CardDescription>
                  <div className="rounded-lg bg-stone-100 p-1.5 text-stone-700 dark:bg-stone-800 dark:text-stone-300">
                    <Layers className="h-4 w-4" />
                  </div>
                </CardHeader>
                <CardContent className="grid grid-cols-2 gap-2 pt-1">
                  <Link href="/students">
                    <Button variant="outline" size="sm" className="w-full justify-start text-xs">
                      + Students
                    </Button>
                  </Link>
                  <Link href="/classes">
                    <Button variant="outline" size="sm" className="w-full justify-start text-xs">
                      + Classes
                    </Button>
                  </Link>
                  <Link href="/bookings">
                    <Button variant="outline" size="sm" className="w-full justify-start text-xs">
                      60s Walk-In
                    </Button>
                  </Link>
                  <Link href={`${process.env.NEXT_PUBLIC_ACADEMY_URL||'http://localhost:3000'}/book/${activeOrg.organizationSlug}`}>
                    <Button variant="outline" size="sm" className="w-full justify-start text-xs">
                      Trial Page ↗
                    </Button>
                  </Link>
                </CardContent>
              </Card>
            </div>
          )}

          {/* Lead Pipeline Overview Bar */}
          {data && (
            <Card>
              <CardHeader className="py-3.5 px-4 sm:px-6">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
                  <div className="flex items-center gap-2">
                    <TrendingUp className="h-4 w-4 text-emerald-700" />
                    <CardTitle className="text-sm sm:text-base font-bold text-stone-900">
                      Lead & Enquiry Pipeline
                    </CardTitle>
                  </div>
                  <span className="text-xs font-semibold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200/60">
                    Conversion Rate: {data.leadPipeline.conversionRatePercentage}% ({data.leadPipeline.convertedLeads} enrolled)
                  </span>
                </div>
              </CardHeader>
              <CardContent className="pt-0 px-4 sm:px-6 pb-4">
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-2.5 text-center">
                  <div className="rounded-lg border border-stone-200/80 bg-stone-50/80 p-2.5 dark:border-stone-800 dark:bg-stone-800/70">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">Total Leads</p>
                    <p className="mt-1 text-lg sm:text-xl font-extrabold text-stone-900">{data.leadPipeline.totalLeads}</p>
                  </div>
                  <div className="rounded-lg border border-blue-200/80 bg-blue-50/50 p-2.5 dark:border-blue-900/60 dark:bg-blue-950/40">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">New</p>
                    <p className="mt-1 text-lg sm:text-xl font-extrabold text-blue-900 dark:text-blue-200">{data.leadPipeline.newLeads}</p>
                  </div>
                  <div className="rounded-lg border border-purple-200/80 bg-purple-50/50 p-2.5 dark:border-purple-900/60 dark:bg-purple-950/40">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-purple-600 dark:text-purple-400">Contacted</p>
                    <p className="mt-1 text-lg sm:text-xl font-extrabold text-purple-900 dark:text-purple-200">{data.leadPipeline.contactedLeads}</p>
                  </div>
                  <div className="rounded-lg border border-amber-200/80 bg-amber-50/50 p-2.5 dark:border-amber-900/60 dark:bg-amber-950/40">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">Trial Booked</p>
                    <p className="mt-1 text-lg sm:text-xl font-extrabold text-amber-900 dark:text-amber-200">{data.leadPipeline.trialBookedLeads}</p>
                  </div>
                  <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/60 p-2.5 dark:border-emerald-900/60 dark:bg-emerald-950/40">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">Converted</p>
                    <p className="mt-1 text-lg sm:text-xl font-extrabold text-emerald-900 dark:text-emerald-200">{data.leadPipeline.convertedLeads}</p>
                  </div>
                  <div className="rounded-lg border border-stone-200/80 bg-stone-50 p-2.5 dark:border-stone-800 dark:bg-stone-800/70">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">Lost</p>
                    <p className="mt-1 text-lg sm:text-xl font-extrabold text-stone-600 dark:text-stone-300">{data.leadPipeline.lostLeads}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Today's Scheduled Sessions Table & Conductor Quick Launch */}
          <Card>
            <CardHeader className="py-4 px-4 sm:px-6">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <CardTitle className="text-base sm:text-lg font-bold text-stone-900">
                    Today&apos;s Class Schedule & Conductor
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Live session list with real-time booking rosters, attendance, and Automated Conductor controls.
                  </CardDescription>
                </div>
                <Link href="/conductor/history" className="shrink-0">
                  <Button variant="outline" size="sm" className="h-8 text-xs font-semibold">
                    <Play className="h-3.5 w-3.5 mr-1 text-emerald-600" />
                    Conductor History
                  </Button>
                </Link>
              </div>
            </CardHeader>
            <CardContent className="pt-0 px-0 sm:px-6 pb-4">
              {data && data.todaySessions.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs min-w-[700px]">
                    <thead className="border-y border-stone-200 bg-stone-50/80 text-stone-600 font-semibold uppercase text-[11px] tracking-wider">
                      <tr>
                        <th className="py-3 px-4">Time</th>
                        <th className="py-3 px-4">Class & Batch</th>
                        <th className="py-3 px-4">Branch / Room</th>
                        <th className="py-3 px-4">Instructor</th>
                        <th className="py-3 px-4">Roster / Cap</th>
                        <th className="py-3 px-4">Conductor</th>
                        <th className="py-3 px-4 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {data.todaySessions.map((session) => (
                        <tr key={session.id} className="hover:bg-stone-50/60 transition-colors">
                          <td className="py-3 px-4 font-mono font-medium text-stone-800 whitespace-nowrap">
                            {new Date(session.startTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} - {new Date(session.endTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-semibold text-stone-900">{session.classTemplateName}</p>
                            {session.batchName && (
                              <p className="text-[11px] text-stone-500">{session.batchName}</p>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-medium text-stone-800">{session.branchName}</p>
                            <p className="text-[11px] text-stone-500">{session.roomName}</p>
                          </td>
                          <td className="py-3 px-4 text-stone-700 font-medium">{session.instructorName}</td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span className="font-bold text-stone-900">{session.bookedCount}</span>
                            <span className="text-stone-500"> / {session.capacity}</span>
                            {session.waitlistCount > 0 && (
                              <span className="ml-1.5 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 border border-amber-200">
                                {session.waitlistCount} waitlist
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            {session.conductorStatus ? (
                              <Badge
                                variant={
                                  session.conductorStatus === 'RUNNING'
                                    ? 'success'
                                    : session.conductorStatus === 'PAUSED'
                                    ? 'warning'
                                    : session.conductorStatus === 'COMPLETED'
                                    ? 'outline'
                                    : 'default'
                                }
                                className="text-[10px] font-bold"
                              >
                                {session.conductorStatus}
                              </Badge>
                            ) : (
                              <span className="text-stone-400 text-xs">Ready</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <Link href={`/conductor/${session.id}`}>
                              <Button variant="outline" size="sm" className="h-7 text-xs px-2.5">
                                {session.conductorStatus ? 'Resume' : 'Launch'}
                              </Button>
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="py-10 text-center text-stone-500 px-4">
                  <Calendar className="mx-auto h-8 w-8 text-stone-300 mb-2" />
                  <p className="text-sm font-semibold text-stone-700">No classes scheduled for this date & branch filter.</p>
                  <p className="text-xs text-stone-400 mt-1">Select another branch or date, or schedule a new class batch.</p>
                </div>
              )}
            </CardContent>
          </Card>

        </>
      ) : !creatingOrg ? (
        <StudioOnboardingWizard
          onComplete={() => {
            fetchDashboardData();
          }}
        />
      ) : null}
    </div>
  );
}
