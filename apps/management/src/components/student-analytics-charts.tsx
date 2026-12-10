'use client';

import React, { useMemo } from 'react';
import type { StudentPortalDashboard } from '@yogaos/contracts';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@yogaos/ui';
import {
  Activity,
  BarChart3,
  Calendar,
  CreditCard,
  Flame,
  PieChart,
  Video,
  Building2,
  ArrowRight,
} from 'lucide-react';

export type PortalSection =
  | 'overview'
  | 'wallet'
  | 'classes'
  | 'book'
  | 'history'
  | 'pricing'
  | 'fees';

interface StudentAnalyticsChartsProps {
  dashboard: StudentPortalDashboard;
  onNavigateSection: (section: PortalSection) => void;
}

export function StudentAnalyticsCharts({
  dashboard,
  onNavigateSection,
}: StudentAnalyticsChartsProps) {
  const { tracking, allBookings, upcomingBookings, availableSessions, feesSummary, memberships } =
    dashboard;

  // 1. Donut Chart Data
  const donutStats = useMemo(() => {
    const completed = tracking.attendedCount || 0;
    const partialOrActive = (tracking.leftEarlyCount ?? 0) + (tracking.inProgressCount ?? 0);
    const missed = tracking.missedCount || 0;
    const upcoming = upcomingBookings.filter((b) => b.trackingOutcome === 'UPCOMING').length;

    const total = completed + partialOrActive + missed + upcoming;
    const segments = [
      { label: 'Completed', value: completed, color: '#10b981', dot: 'bg-emerald-500' },
      { label: 'Active / Early', value: partialOrActive, color: '#f59e0b', dot: 'bg-amber-500' },
      { label: 'Missed', value: missed, color: '#f43f5e', dot: 'bg-rose-500' },
      { label: 'Upcoming', value: upcoming, color: '#38bdf8', dot: 'bg-sky-400' },
    ];

    const radius = 58;
    const circumference = 2 * Math.PI * radius;
    let offset = 0;

    const arcs = segments
      .filter((s) => s.value > 0)
      .map((s) => {
        const fraction = total > 0 ? s.value / total : 0;
        const length = fraction * circumference;
        const arc = {
          ...s,
          dasharray: `${length} ${circumference}`,
          dashoffset: -offset,
        };
        offset += length;
        return arc;
      });

    return { total, segments, arcs, radius, circumference };
  }, [tracking, upcomingBookings]);

  // 2. Online vs Offline & Total Minutes
  const practiceMix = useMemo(() => {
    let onlineCount = 0;
    let offlineCount = 0;
    let totalMinutes = 0;

    for (const b of allBookings) {
      if (b.trackingOutcome === 'CANCELLED') continue;
      const mode = b.attendanceMode || b.deliveryMode || 'OFFLINE';
      if (mode === 'ONLINE') onlineCount += 1;
      else offlineCount += 1;
      totalMinutes += b.attendedMinutes || 0;
    }

    const totalMode = onlineCount + offlineCount;
    const onlinePct = totalMode > 0 ? Math.round((onlineCount / totalMode) * 100) : 0;
    const offlinePct = totalMode > 0 ? 100 - onlinePct : 0;

    return { onlineCount, offlineCount, totalMode, onlinePct, offlinePct, totalMinutes };
  }, [allBookings]);

  // 3. Session Duration & Activity Bars (chronological last 8 non-cancelled sessions)
  const activityBars = useMemo(() => {
    const sorted = [...allBookings]
      .filter((b) => b.trackingOutcome !== 'CANCELLED')
      .sort((a, b) => new Date(a.startTimestamp).getTime() - new Date(b.startTimestamp).getTime())
      .slice(-8);

    const bars = sorted.map((b) => {
      const start = new Date(b.startTimestamp).getTime();
      const end = new Date(b.endTimestamp).getTime();
      const scheduledMins = Math.max(15, Math.round((end - start) / 60000));
      const attended = b.attendedMinutes || 0;
      const valueMins =
        b.trackingOutcome === 'UPCOMING' || b.trackingOutcome === 'MISSED'
          ? scheduledMins
          : Math.max(attended, 10);

      const labelDate = new Date(b.startTimestamp).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
      });

      return {
        id: b.bookingId,
        className: b.className,
        labelDate,
        mode: b.attendanceMode || b.deliveryMode || 'OFFLINE',
        outcome: b.trackingOutcome,
        attendedMins: attended,
        scheduledMins,
        displayHeightMins: valueMins,
      };
    });

    const maxMins = Math.max(60, ...bars.map((x) => x.displayHeightMins));
    return { bars, maxMins };
  }, [allBookings]);

  // 4. Streak Goal & Upcoming Studio Mix
  const streakGoal = useMemo(() => {
    const targets = [5, 10, 21, 30, 50, 100];
    const nextTarget = targets.find((t) => t > tracking.currentStreak) || 100;
    const pct = Math.min(100, Math.round((tracking.currentStreak / nextTarget) * 100));
    return { nextTarget, pct };
  }, [tracking.currentStreak]);

  const scheduleMix = useMemo(() => {
    const counts = { ONLINE: 0, OFFLINE: 0, HYBRID: 0 };
    for (const s of availableSessions) {
      const m = s.deliveryMode || 'OFFLINE';
      if (m === 'ONLINE') counts.ONLINE += 1;
      else if (m === 'HYBRID') counts.HYBRID += 1;
      else counts.OFFLINE += 1;
    }
    const maxCount = Math.max(1, counts.ONLINE, counts.OFFLINE, counts.HYBRID);
    return { counts, maxCount, total: availableSessions.length };
  }, [availableSessions]);

  const paidPct = useMemo(() => {
    if (!feesSummary || feesSummary.totalBilled <= 0) return 100;
    return Math.min(100, Math.round((feesSummary.totalPaid / feesSummary.totalBilled) * 100));
  }, [feesSummary]);

  return (
    <div className="space-y-4">
      {/* Row 1: Attendance Donut Chart + Practice Timeline Bar Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Attendance Breakdown Donut Chart */}
        <Card className="lg:col-span-5">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <PieChart className="h-4 w-4 text-emerald-600" />
                Attendance &amp; Consistency
              </CardTitle>
              <Badge variant="outline">{donutStats.total} Total</Badge>
            </div>
            <CardDescription className="text-xs">
              Completion distribution across booked &amp; past sessions
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-2 space-y-4">
            <div className="flex flex-col sm:flex-row items-center gap-5">
              {/* SVG Donut */}
              <div className="relative flex items-center justify-center shrink-0">
                <svg width="150" height="150" viewBox="0 0 150 150" className="-rotate-90">
                  <circle
                    cx="75"
                    cy="75"
                    r={donutStats.radius}
                    fill="transparent"
                    stroke="currentColor"
                    strokeWidth="16"
                    className="text-stone-100 dark:text-stone-800"
                  />
                  {donutStats.arcs.map((arc) => (
                    <circle
                      key={arc.label}
                      cx="75"
                      cy="75"
                      r={donutStats.radius}
                      fill="transparent"
                      stroke={arc.color}
                      strokeWidth="16"
                      strokeDasharray={arc.dasharray}
                      strokeDashoffset={arc.dashoffset}
                      strokeLinecap="butt"
                    />
                  ))}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-2xl font-extrabold text-stone-900 dark:text-stone-100">
                    {tracking.attendanceRate}%
                  </span>
                  <span className="text-[10px] font-medium uppercase tracking-wider text-stone-500">
                    Consistency
                  </span>
                </div>
              </div>

              {/* Legend */}
              <div className="w-full space-y-2 text-xs">
                {donutStats.segments.map((seg) => (
                  <div key={seg.label} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-stone-600 dark:text-stone-300">
                      <span className={`h-2.5 w-2.5 rounded-full ${seg.dot}`} />
                      {seg.label}
                    </span>
                    <span className="font-bold text-stone-900 dark:text-stone-100">
                      {seg.value}
                    </span>
                  </div>
                ))}
                <div className="pt-2 border-t border-stone-100 dark:border-stone-800 flex items-center justify-between text-stone-600 dark:text-stone-400">
                  <span>Practiced Time</span>
                  <span className="font-bold text-emerald-700 dark:text-emerald-400">
                    {practiceMix.totalMinutes} mins
                  </span>
                </div>
              </div>
            </div>

            {/* Online vs Studio Offline Split Bar */}
            <div className="rounded-lg border border-stone-200 bg-stone-50/70 p-3 space-y-2 dark:border-stone-800 dark:bg-stone-950/60">
              <div className="flex items-center justify-between text-[11px] font-semibold text-stone-600 dark:text-stone-300">
                <span className="inline-flex items-center gap-1">
                  <Building2 className="h-3.5 w-3.5 text-emerald-600" />
                  Studio Offline ({practiceMix.offlineCount})
                </span>
                <span className="inline-flex items-center gap-1">
                  <Video className="h-3.5 w-3.5 text-sky-500" />
                  Online Live ({practiceMix.onlineCount})
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full overflow-hidden bg-stone-200 dark:bg-stone-800 flex">
                {practiceMix.totalMode > 0 ? (
                  <>
                    <div
                      className="bg-emerald-500 h-full transition-all"
                      style={{ width: `${practiceMix.offlinePct}%` }}
                    />
                    <div
                      className="bg-sky-500 h-full transition-all"
                      style={{ width: `${practiceMix.onlinePct}%` }}
                    />
                  </>
                ) : (
                  <div className="bg-stone-300 dark:bg-stone-700 h-full w-full" />
                )}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Session Duration & Activity Bar Chart */}
        <Card className="lg:col-span-7">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-emerald-600" />
                Practice Activity &amp; Session Duration
              </CardTitle>
              <button
                type="button"
                onClick={() => onNavigateSection('history')}
                className="text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-400 inline-flex items-center gap-1 cursor-pointer"
              >
                Full History <ArrowRight className="h-3 w-3" />
              </button>
            </div>
            <CardDescription className="text-xs">
              Scheduled vs attended minutes across your recent and upcoming yoga classes
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-2">
            {activityBars.bars.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-48 rounded-lg border border-dashed border-stone-200 dark:border-stone-800 text-center p-4 space-y-2">
                <Activity className="h-6 w-6 text-stone-400" />
                <p className="text-xs text-stone-500">
                  No sessions charted yet. Book your first Online or Studio class to track minutes!
                </p>
                <Button size="sm" variant="primary" onClick={() => onNavigateSection('book')}>
                  Browse Schedule
                </Button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="overflow-x-auto pb-1">
                  <div className="flex items-end gap-2.5 sm:gap-3 h-44 pt-4 px-3 min-w-full rounded-xl border border-stone-100 bg-stone-50/50 dark:border-stone-800 dark:bg-stone-950/40">
                    {activityBars.bars.map((bar) => {
                      const heightPct = Math.max(
                        16,
                        Math.round((bar.displayHeightMins / activityBars.maxMins) * 100)
                      );
                      const barClass =
                        bar.outcome === 'ATTEMPTED'
                          ? 'bg-emerald-500'
                          : bar.outcome === 'IN_PROGRESS'
                          ? 'bg-cyan-500 animate-pulse'
                          : bar.outcome === 'LEFT_EARLY'
                          ? 'bg-amber-500'
                          : bar.outcome === 'MISSED'
                          ? 'bg-rose-500/80'
                          : 'bg-sky-400/50 border border-dashed border-sky-400';

                      return (
                        <div
                          key={bar.id}
                          className="flex flex-col items-center justify-end h-full gap-1.5 min-w-[44px] flex-1 max-w-[72px] group"
                          title={`${bar.className} (${bar.labelDate}) • ${bar.mode} • ${bar.outcome} • ${
                            bar.outcome === 'UPCOMING'
                              ? `${bar.scheduledMins}m scheduled`
                              : `${bar.attendedMins}m attended`
                          }`}
                        >
                          <span className="text-[10px] font-semibold text-stone-500 dark:text-stone-400 whitespace-nowrap">
                            {bar.outcome === 'UPCOMING'
                              ? `${bar.scheduledMins}m`
                              : `${bar.attendedMins}m`}
                          </span>
                          <div className="w-full max-w-[36px] flex-1 flex items-end">
                            <div
                              className={`w-full rounded-t-md transition-all duration-300 ${barClass}`}
                              style={{ height: `${heightPct}%` }}
                            />
                          </div>
                          <div className="text-center pb-1.5">
                            <div className="text-[10px] font-medium text-stone-700 dark:text-stone-300 whitespace-nowrap">
                              {bar.labelDate}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Bar Legend */}
                <div className="flex flex-wrap items-center gap-4 text-[11px] text-stone-500 dark:text-stone-400">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" /> Completed
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" /> Left Early
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" /> Missed
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-sky-400/60 border border-sky-400" /> Scheduled
                  </span>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Row 2: Streak Goal + Studio Weekly Classes Mix + Fees Pulse */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Streak Milestone Progress */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-bold flex items-center gap-2">
              <Flame className="h-4 w-4 text-amber-500" />
              Streak Milestone
            </CardTitle>
            <CardDescription className="text-xs">
              Target: {streakGoal.nextTarget} consecutive full classes
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-baseline justify-between">
              <span className="text-2xl font-extrabold text-amber-600 dark:text-amber-400">
                {tracking.currentStreak} / {streakGoal.nextTarget}
              </span>
              <span className="text-xs font-semibold text-stone-500">
                Best: {tracking.bestStreak}
              </span>
            </div>
            <div className="h-3 w-full rounded-full bg-stone-200 dark:bg-stone-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-500 to-emerald-500 transition-all"
                style={{ width: `${streakGoal.pct}%` }}
              />
            </div>
            <p className="text-[11px] text-stone-500">
              Attend full scheduled sessions (check-in + check-out or stay until class ends) to grow your streak.
            </p>
          </CardContent>
        </Card>

        {/* Upcoming Studio Schedule Availability */}
        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <Calendar className="h-4 w-4 text-emerald-600" />
                Open Classes (7 Days)
              </CardTitle>
              <button
                type="button"
                onClick={() => onNavigateSection('book')}
                className="text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-400 cursor-pointer"
              >
                Book →
              </button>
            </div>
            <CardDescription className="text-xs">
              {scheduleMix.total} upcoming sessions across Online &amp; Studio
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            {[
              { label: 'Studio (Offline)', count: scheduleMix.counts.OFFLINE, bar: 'bg-emerald-500' },
              { label: 'Online Live', count: scheduleMix.counts.ONLINE, bar: 'bg-sky-500' },
              { label: 'Hybrid (Choice)', count: scheduleMix.counts.HYBRID, bar: 'bg-amber-500' },
            ].map((row) => {
              const pct = Math.round((row.count / scheduleMix.maxCount) * 100);
              return (
                <div key={row.label} className="space-y-1">
                  <div className="flex justify-between text-stone-600 dark:text-stone-300">
                    <span>{row.label}</span>
                    <span className="font-bold">{row.count}</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-stone-100 dark:bg-stone-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${row.bar}`}
                      style={{ width: `${row.count > 0 ? Math.max(8, pct) : 0}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>

        {/* Credits Wallet & Fees Pulse */}
        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <CreditCard className="h-4 w-4 text-emerald-600" />
                Credits Wallet &amp; Fees
              </CardTitle>
              <button
                type="button"
                onClick={() => onNavigateSection('wallet')}
                className="text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-400 cursor-pointer"
              >
                Open Wallet →
              </button>
            </div>
            <CardDescription className="text-xs">
              {dashboard.wallet?.hasUnlimitedPass
                ? '∞ Unlimited Access Active'
                : `${dashboard.wallet?.totalAvailableCredits ?? 0} class credit(s) available`}{' '}
              • {memberships.filter((m) => m.status === 'ACTIVE').length} active pass(es)
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="flex items-baseline justify-between">
              <span className="text-stone-500">Fee Settlement</span>
              <span className="font-bold text-stone-900 dark:text-stone-100">
                ₹{(feesSummary?.totalPaid ?? 0).toLocaleString('en-IN')} / ₹
                {(feesSummary?.totalBilled ?? 0).toLocaleString('en-IN')}
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-stone-200 dark:bg-stone-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all"
                style={{ width: `${paidPct}%` }}
              />
            </div>
            <div className="flex items-center justify-between pt-1">
              <span className="text-stone-500">
                Pending Due:{' '}
                <strong
                  className={
                    (feesSummary?.pendingDue ?? 0) > 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }
                >
                  ₹{(feesSummary?.pendingDue ?? 0).toLocaleString('en-IN')}
                </strong>
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigateSection('fees')}
                  className="font-semibold text-stone-600 hover:underline dark:text-stone-300 cursor-pointer"
                >
                  Receipts
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateSection('pricing')}
                  className="font-semibold text-emerald-700 hover:underline dark:text-emerald-400 cursor-pointer"
                >
                  Buy Plan →
                </button>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
