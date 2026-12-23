'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { staffAccess } from '../../lib/staff-access';
import { studioInstant, studioLocalDate } from '@yogaos/contracts';
import { useAuth } from '../../context/auth-context';
import { StudioOnboardingWizard } from '../../components/onboarding-wizard';
import { DashboardAnalyticsView, RANGES, type AnalyticsRange } from '../../components/dashboard-analytics';
import { FeesDueCard } from '../../components/fees-due-card';
import { JoinRequestsCard } from '../../components/join-requests-card';
import { ShopOrdersCard } from '../../components/shop-orders-card';
import { CoursePurchasesCard } from '../../components/course-purchases-card';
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
  SkeletonTable,
} from '@yogaos/ui';
import {
  Calendar,
  Building2,
  RefreshCw,
  Plus,
  AlertTriangle,
} from 'lucide-react';

export default function DashboardPage() {
  const { user, memberships, activeTenantId, activeRole, isLoading } = useAuth();

  // Dashboard state
  const [data, setData] = useState<DashboardOperationsData | null>(null);
  const [branches, setBranches] = useState<BranchDetails[]>([]);
  const [branchesLoaded, setBranchesLoaded] = useState(false);
  const [selectedBranchId, setSelectedBranchId] = useState<string>('');
  const [dateFilter, setDateFilter] = useState('');
  const [range, setRange] = useState<AnalyticsRange>('month');
  const [refresh, setRefresh] = useState(0);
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
            onClick={() => { setRefresh((n) => n + 1); void fetchDashboardData(); }}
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
          {branchesLoaded && branches.length === 0 && isOwnerOrManager && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/80 p-4 text-xs sm:text-sm text-amber-900">
              <div>
                <p className="font-semibold">Studio Setup Incomplete: Add a Branch</p>
                <p className="text-xs text-amber-800 mt-0.5">
                  Create your first branch before scheduling class batches.
                </p>
              </div>
              <Link href="/settings" className="shrink-0">
                <Button variant="primary" size="sm">
                  Add Branch in Settings →
                </Button>
              </Link>
            </div>
          )}

          {/* Waiting for the studio; these hide when there is nothing to do */}
          {userRole === 'OWNER' && <JoinRequestsCard />}
          {userRole === 'OWNER' && <CoursePurchasesCard hideWhenEmpty />}
          <ShopOrdersCard />

          {/* One filter row for every figure and chart below */}
          <div className="flex flex-wrap items-center gap-3">
            <div role="group" aria-label="Period" className="flex flex-wrap gap-1 rounded-xl border border-stone-200 bg-white p-1 dark:border-stone-800 dark:bg-stone-900">
              {RANGES.map(([key, label]) => <button key={key} type="button" aria-pressed={range === key} onClick={() => setRange(key)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${range === key ? 'bg-emerald-700 text-white' : 'text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800'}`}>{label}</button>)}
            </div>
            {branches.length > 1 && <select aria-label="Branch" value={selectedBranchId} onChange={(e) => setSelectedBranchId(e.target.value)}
              className="min-w-0 max-w-52 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-semibold text-stone-700 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-300">
              <option value="">All branches</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>}
          </div>

          <DashboardAnalyticsView range={range} branchId={selectedBranchId} refresh={refresh} showMoneyLinks={userRole === 'OWNER'} key={activeTenantId} />

          {['OWNER', 'MANAGER', 'RECEPTIONIST', 'ACCOUNTANT'].includes(userRole) && <FeesDueCard />}

          {/* Today's Scheduled Sessions Table & Conductor Quick Launch */}
          <Card>
            <CardHeader className="py-4 px-4 sm:px-6">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <CardTitle className="text-base sm:text-lg font-bold text-stone-900">
                    Classes on this day
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Open a class to take or check attendance.
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="date"
                    aria-label="Class date"
                    value={selectedDate}
                    onChange={(e) => setDateFilter(e.target.value)}
                    className="rounded-lg border border-stone-200 bg-stone-50/70 px-2 py-1.5 text-xs font-medium text-stone-800 focus:border-emerald-500 focus:outline-none dark:border-stone-700 dark:bg-stone-800 dark:text-stone-100"
                  />
                  {dateFilter && <button type="button" onClick={() => setDateFilter('')} className="rounded-lg bg-stone-100 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 dark:bg-stone-800 dark:text-emerald-300">Today</button>}
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-0 px-0 sm:px-6 pb-4">
              {loadingMetrics ? <div className="px-4 sm:px-0 py-2"><SkeletonTable rows={4} cols={5} /></div> : data && data.todaySessions.length > 0 ? (
                <>
                <div className="divide-y px-4 md:hidden">
                  {data.todaySessions.map(session => <div key={session.id} className="space-y-2 py-4 text-sm">
                    <p className="font-bold">{session.classTemplateName} · {session.batchName}</p>
                    <p>{new Date(session.startTime).toLocaleTimeString([], {timeZone: timezone, hour:'2-digit', minute:'2-digit'})} · {session.branchName}</p>
                    <p>{session.instructorName} · {session.presentCount} of {session.studentsCount} present</p>
                    <Link href={`/classes/sessions/${session.id}/attendance`} className="inline-block rounded-lg bg-emerald-800 px-4 py-3 text-white">Attendance</Link>
                  </div>)}
                </div>
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-left text-xs min-w-[700px]">
                    <thead className="border-y border-stone-200 bg-stone-50/80 text-stone-600 font-semibold uppercase text-[11px] tracking-wider">
                      <tr>
                        <th className="py-3 px-4">Time</th>
                        <th className="py-3 px-4">Class & Batch</th>
                        <th className="py-3 px-4">Branch</th>
                        <th className="py-3 px-4">Instructor</th>
                        <th className="py-3 px-4">Present</th>
                        <th className="py-3 px-4">Status</th>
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
                          </td>
                          <td className="py-3 px-4 text-stone-700 font-medium">{session.instructorName}</td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span className="font-bold text-stone-900">{session.presentCount}</span> of {session.studentsCount}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <Badge variant="outline" className="text-[10px] font-bold">
                              {({ SCHEDULED: 'Scheduled', IN_PROGRESS: 'Running', COMPLETED: 'Done', CANCELLED: 'Cancelled' } as Record<string, string>)[session.status] ?? session.status}
                            </Badge>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <Link href={`/classes/sessions/${session.id}/attendance`} className="font-semibold text-emerald-700 underline dark:text-emerald-300">Attendance</Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div></>
              ) : (
                <div className="py-10 text-center text-stone-500 px-4">
                  <Calendar className="mx-auto h-8 w-8 text-stone-300 mb-2" />
                  <p className="text-sm font-semibold text-stone-700">No classes on this day.</p>
                  <p className="text-xs text-stone-400 mt-1">Pick another date, or add a class from Classes & batches.</p>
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
