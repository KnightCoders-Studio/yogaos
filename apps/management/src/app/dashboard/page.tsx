'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { staffAccess } from '../../lib/staff-access';
import { studioInstant, studioLocalDate } from '@yogaos/contracts';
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
  Building2,
  RefreshCw,
  Plus,
  Play,
  AlertTriangle,
  ArrowUpRight,
  TrendingUp,
} from 'lucide-react';

export default function DashboardPage() {
  const { user, memberships, activeTenantId, activeRole, isLoading } = useAuth();

  // Dashboard state
  const [data, setData] = useState<DashboardOperationsData | null>(null);
  const [branches, setBranches] = useState<BranchDetails[]>([]);
  const [branchesLoaded, setBranchesLoaded] = useState(false);
  const [selectedBranchId, setSelectedBranchId] = useState<string>('');
  const [dateFilter, setDateFilter] = useState('');
  const [timezone, setTimezone] = useState('');
  const latestRequest = React.useRef(0);
  const [loadingMetrics, setLoadingMetrics] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [creatingOrg, setCreatingOrg] = useState(false);
  const activeOrg = memberships.find((m) => m.tenantId === activeTenantId);
  const userRole = activeRole || activeOrg?.role || '';
  const access = staffAccess(activeOrg);
  const isOwnerOrManager = access.manager;
  const selectedDate = dateFilter || (timezone ? studioLocalDate(new Date(), timezone) : '');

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
    const request = ++latestRequest.current;
    setLoadingMetrics(true);
    setErrorMsg(null);
    try {
      const client = getApiClient();
      const zone = (await client.getOrganizationSettings()).timezone;
      if (request !== latestRequest.current) return;
      const day = dateFilter || studioLocalDate(new Date(), zone);
      const tomorrow = new Date(Date.parse(day + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
      const opsData = await client.getDashboardOperations({
        branchId: selectedBranchId || undefined,
        startDate: studioInstant(day, '00:00', zone).toISOString(),
        endDate: new Date(studioInstant(tomorrow, '00:00', zone).getTime() - 1).toISOString(),
      });
      if (request === latestRequest.current) { setTimezone(zone); setData(opsData); }
    } catch (err: any) {
      if (request !== latestRequest.current) return;
      setData(null);
      setErrorMsg(err?.message || 'Failed to load operational dashboard metrics');
    } finally {
      if (request === latestRequest.current) setLoadingMetrics(false);
    }
  }, [activeTenantId, selectedBranchId, dateFilter]);

  useEffect(() => {
    if (activeTenantId) {
      fetchDashboardData();
    }
  }, [activeTenantId, fetchDashboardData]);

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

          </div>
          <p className="mt-1.5 text-xs sm:text-sm text-stone-600">
            Signed in as <span className="font-semibold text-stone-900">{user.fullName}</span>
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
          {user.canCreateStudio && activeOrg && <Button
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
          </Button>}
        </div>
      </div>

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
          <nav aria-label="Studio tasks" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              ...(access.invoices ? [['Pending fees', '/billing/invoices?status=due',
                data?.financialSummary && !selectedBranchId && !loadingMetrics
                  ? `${data.financialSummary.pendingInvoicesCount} unpaid or partially paid · Review payments`
                  : 'Find a student, record payment and view receipts']] : []),
              ['Classes & attendance', '/classes/schedule', 'Open calendar, take session attendance or manage batches'],
              ['Students', '/students', 'View student records and memberships'],
              ...(access.admissions ? [['Course admissions', '/admissions', 'Review applications and confirm enrollment']] : []),
              ...(access.academics ? [['YTTC management', '/yttc', 'Publish a batch, collect fees and track trainees']] : []),
              ...(access.recruitment ? [['Teacher hiring', '/admissions?tab=teachers', 'Review candidates and schedule interviews']] : []),
              ['Schedule', '/classes/schedule', 'View class times and instructors'],
              ...(isOwnerOrManager ? [['Membership plans', '/memberships/plans', 'Set prices, validity and batch access']] : []),
            ].map(([label, href, description]) => <Link key={href} href={href}
              className="group rounded-xl border border-stone-200 p-4 hover:border-emerald-600 focus-visible:ring-2 focus-visible:ring-emerald-600 dark:border-stone-700">
              <span className="flex items-center justify-between gap-2 text-sm font-bold text-emerald-800 dark:text-emerald-300">{label}<ArrowUpRight size={16} aria-hidden /></span>
              <span className="mt-1 block text-xs leading-5 text-stone-600 dark:text-stone-300">{description}</span>
            </Link>)}
          </nav>
          <div className="flex flex-wrap gap-x-5 gap-y-3 text-sm font-semibold text-emerald-800 dark:text-emerald-300">
            {isOwnerOrManager && <>
              <Link href="/classes">Classes &amp; batches</Link><Link href="/institute">Institute &amp; reports</Link>
              <Link href="/teachers">Teachers</Link><Link href="/payroll">Payroll</Link><Link href="/settings">Studio settings</Link>
            </>}
            <Link href={`${process.env.NEXT_PUBLIC_ACADEMY_URL || 'http://localhost:3000'}/site/${activeOrg.organizationSlug}`}>Public institute page ↗</Link>
            <Link href={`${process.env.NEXT_PUBLIC_ACADEMY_URL || 'http://localhost:3000'}/book/${activeOrg.organizationSlug}`}>Trial booking ↗</Link>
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
                  className="min-w-0 max-w-44 rounded-lg border border-stone-200 bg-stone-50/70 px-2.5 py-1.5 text-xs font-medium text-stone-800 focus:border-emerald-500 focus:bg-white focus:outline-none cursor-pointer"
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

              <div className="flex flex-wrap items-center gap-2">
                <Calendar className="h-4 w-4 text-stone-400 shrink-0" />
                <label htmlFor="date-filter" className="text-xs font-semibold text-stone-600">Date:</label>
                <input
                  id="date-filter"
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setDateFilter(e.target.value)}
                  className="rounded-lg border border-stone-200 bg-stone-50/70 px-2 py-1 text-xs font-medium text-stone-800 focus:border-emerald-500 focus:bg-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setDateFilter(timezone ? studioLocalDate(new Date(), timezone) : '')}
                  className="rounded-md bg-stone-100 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50 transition-colors"
                >
                  Today
                </button>
              </div>
            </div>

            <div className="flex items-center gap-1.5 text-[11px] text-stone-500">
              <span className="h-1.5 w-1.5 rounded-full bg-stone-400" />
              <span>{timezone}</span>
            </div>
          </div>

          {/* Operational KPI Metric Cards */}
          {data && (
            <div className="grid gap-4 sm:grid-cols-2">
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
                    Attendance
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
                    Class schedule &amp; attendance
                  </CardTitle>
                  <CardDescription className="text-xs">
                    {selectedDate} · {timezone} · Open a roster to take attendance.
                  </CardDescription>
                </div>
                {isOwnerOrManager && <Link href="/conductor/history" className="shrink-0">
                  <Button variant="outline" size="sm" className="h-8 text-xs font-semibold">
                    <Play className="h-3.5 w-3.5 mr-1 text-emerald-600" />
                    Conductor History
                  </Button>
                </Link>}
              </div>
            </CardHeader>
            <CardContent className="pt-0 px-0 sm:px-6 pb-4">
              {loadingMetrics ? <p role="status" className="p-4">Loading classes…</p> : data && data.todaySessions.length > 0 ? (
                <>
                <div className="divide-y px-4 md:hidden">
                  {data.todaySessions.map(session => <div key={session.id} className="space-y-2 py-4 text-sm">
                    <p className="font-bold">{session.classTemplateName} · {session.batchName}</p>
                    <p>{new Date(session.startTime).toLocaleTimeString([], {timeZone: timezone, hour:'2-digit', minute:'2-digit'})} · {session.branchName} · {session.roomName}</p>
                    <p>{session.instructorName} · {session.bookedCount}/{session.capacity} booked</p>
                    <Link href={`/classes/sessions/${session.id}/attendance`} className="inline-block rounded-lg bg-emerald-800 px-4 py-3 text-white">Attendance</Link>
                    {isOwnerOrManager && <Link className="ml-3 underline" href={`/conductor/${session.id}`}>Conductor</Link>}
                  </div>)}
                </div>
                <div className="hidden overflow-x-auto md:block">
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
                            {new Date(session.startTime).toLocaleTimeString([], { timeZone: timezone, hour: '2-digit', minute: '2-digit' })} - {new Date(session.endTime).toLocaleTimeString([], { timeZone: timezone, hour: '2-digit', minute: '2-digit' })}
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
                            <Link href={`/classes/sessions/${session.id}/attendance`} className="mr-3 font-semibold text-emerald-700 underline dark:text-emerald-300">Attendance</Link>
                            {isOwnerOrManager && <Link href={`/conductor/${session.id}`}>
                              <Button variant="outline" size="sm" className="h-7 text-xs px-2.5">
                                {session.conductorStatus ? 'Resume' : 'Launch'}
                              </Button>
                            </Link>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div></>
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
