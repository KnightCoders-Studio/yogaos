'use client';

import React from 'react';
import { Button, Badge } from '@yogaos/ui';
import {
  Calendar as CalendarIcon,
  Plus,
  ChevronLeft,
  ChevronRight,
  Clock,
  User,
  BookOpen,
  Ban,
} from 'lucide-react';
import { studioInstant, studioLocalDate } from '@yogaos/contracts';
import type { SessionDetails } from '@yogaos/contracts';

export type CalendarViewMode = 'week' | 'month';

export function calendarKey(day: Date): string {
  return day.toISOString().slice(0, 10);
}

export function shiftCalendarDay(day: Date, offsetDays: number): Date {
  return new Date(day.getTime() + offsetDays * 86400000);
}

export function studioTodayUtcDate(timezone: string): Date {
  return new Date(`${studioLocalDate(new Date(), timezone || 'Asia/Kolkata')}T00:00:00Z`);
}

export function getCalendarWindow(
  anchorDate: Date,
  viewMode: CalendarViewMode,
  timezone: string
): {
  gridDays: Date[];
  rangeStartIso: string;
  rangeEndIso: string;
  rangeLabel: string;
  activeMonth: number;
} {
  const safeTz = timezone || 'Asia/Kolkata';

  if (viewMode === 'week') {
    const mondayOffset = (anchorDate.getUTCDay() + 6) % 7;
    const monday = shiftCalendarDay(anchorDate, -mondayOffset);
    const gridDays = Array.from({ length: 7 }, (_, i) => shiftCalendarDay(monday, i));
    const startFmt = gridDays[0].toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
    const endFmt = gridDays[6].toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    });

    return {
      gridDays,
      rangeStartIso: studioInstant(calendarKey(gridDays[0]), '00:00', safeTz).toISOString(),
      rangeEndIso: studioInstant(calendarKey(shiftCalendarDay(gridDays[6], 1)), '00:00', safeTz).toISOString(),
      rangeLabel: `${startFmt} – ${endFmt}`,
      activeMonth: anchorDate.getUTCMonth(),
    };
  }

  const year = anchorDate.getUTCFullYear();
  const month = anchorDate.getUTCMonth();
  const firstOfMonth = new Date(Date.UTC(year, month, 1));
  const lastOfMonth = new Date(Date.UTC(year, month + 1, 0));

  const startOffset = (firstOfMonth.getUTCDay() + 6) % 7;
  const gridStart = shiftCalendarDay(firstOfMonth, -startOffset);
  const endOffset = (7 - ((lastOfMonth.getUTCDay() + 6) % 7) - 1 + 7) % 7;
  const gridEnd = shiftCalendarDay(lastOfMonth, endOffset);

  const totalDays = Math.round((gridEnd.getTime() - gridStart.getTime()) / 86400000) + 1;
  const gridDays = Array.from({ length: totalDays }, (_, i) => shiftCalendarDay(gridStart, i));

  const rangeLabel = firstOfMonth.toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

  return {
    gridDays,
    rangeStartIso: studioInstant(calendarKey(gridDays[0]), '00:00', safeTz).toISOString(),
    rangeEndIso: studioInstant(calendarKey(shiftCalendarDay(gridDays[gridDays.length - 1], 1)), '00:00', safeTz).toISOString(),
    rangeLabel,
    activeMonth: month,
  };
}

interface StudioCalendarGridProps {
  sessions: SessionDetails[];
  timezone: string;
  viewMode: CalendarViewMode;
  anchorDate: Date;
  loading?: boolean;
  showBatchName?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  onViewModeChange: (mode: CalendarViewMode) => void;
  onAnchorDateChange: (nextAnchor: Date) => void;
  onSelectSession: (session: SessionDetails) => void;
  onAddClassForDate?: (dateKey: string) => void;
  headerRight?: React.ReactNode;
}

const WEEKDAY_HEADERS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function StudioCalendarGrid({
  sessions,
  timezone,
  viewMode,
  anchorDate,
  loading = false,
  showBatchName = false,
  emptyTitle = 'No classes scheduled in this period',
  emptyDescription = 'Use Manage Weekly Routine or Schedule Makeup Class to populate your calendar.',
  onViewModeChange,
  onAnchorDateChange,
  onSelectSession,
  onAddClassForDate,
  headerRight,
}: StudioCalendarGridProps) {
  const safeTz = timezone || 'Asia/Kolkata';
  const todayKey = studioLocalDate(new Date(), safeTz);
  const { gridDays, rangeLabel, activeMonth } = getCalendarWindow(anchorDate, viewMode, safeTz);

  const sessionsByDate = React.useMemo(() => {
    const grouped: Record<string, SessionDetails[]> = {};
    for (const s of sessions) {
      const key = studioLocalDate(new Date(s.startTimestamp), safeTz);
      if (!grouped[key]) grouped[key] = [];
      grouped[key].push(s);
    }
    return grouped;
  }, [sessions, safeTz]);

  const handleNavigate = (direction: -1 | 1) => {
    if (viewMode === 'week') {
      onAnchorDateChange(shiftCalendarDay(anchorDate, direction * 7));
      return;
    }
    const nextMonth = new Date(Date.UTC(anchorDate.getUTCFullYear(), anchorDate.getUTCMonth() + direction, 1));
    onAnchorDateChange(nextMonth);
  };

  const handleToday = () => {
    onAnchorDateChange(studioTodayUtcDate(safeTz));
  };

  const formatTime = (iso: string) =>
    new Date(iso).toLocaleTimeString([], {
      timeZone: safeTz,
      hour: '2-digit',
      minute: '2-digit',
    });

  return (
    <div className="space-y-4">
      {/* Calendar Toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-stone-200 bg-white p-3.5 shadow-xs sm:flex-row sm:items-center sm:justify-between dark:border-stone-800 dark:bg-stone-900">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-lg border border-stone-200 bg-stone-50 p-0.5 dark:border-stone-700 dark:bg-stone-950">
            <button
              type="button"
              onClick={() => onViewModeChange('week')}
              className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                viewMode === 'week'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-stone-600 hover:text-stone-900 dark:text-stone-300 dark:hover:text-white'
              }`}
            >
              Week
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange('month')}
              className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                viewMode === 'month'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-stone-600 hover:text-stone-900 dark:text-stone-300 dark:hover:text-white'
              }`}
            >
              Month
            </button>
          </div>

          <div className="flex items-center gap-1">
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label={viewMode === 'week' ? 'Previous week' : 'Previous month'}
              onClick={() => handleNavigate(-1)}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={handleToday}>
              Today
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label={viewMode === 'week' ? 'Next week' : 'Next month'}
              onClick={() => handleNavigate(1)}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>

          <span className="ml-1 text-sm font-semibold text-stone-900 dark:text-stone-100">
            {rangeLabel}
          </span>
        </div>

        {headerRight && <div className="flex flex-wrap items-center gap-2">{headerRight}</div>}
      </div>

      {/* Loading Indicator */}
      {loading && (
        <div className="rounded-xl border border-stone-200 bg-white px-4 py-8 text-center text-sm text-stone-500 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-400">
          Loading classes…
        </div>
      )}

      {/* Empty Hint (still renders grid below if desired, or shows helpful banner when 0 sessions) */}
      {!loading && sessions.length === 0 && (
        <div className="rounded-xl border border-dashed border-stone-300 bg-stone-50/70 px-4 py-5 text-center dark:border-stone-700 dark:bg-stone-900/40">
          <p className="text-sm font-semibold text-stone-900 dark:text-stone-100">{emptyTitle}</p>
          <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">{emptyDescription}</p>
        </div>
      )}

      {/* WEEK VIEW */}
      {!loading && viewMode === 'week' && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-7">
          {gridDays.map((day) => {
            const key = calendarKey(day);
            const isToday = key === todayKey;
            const daySessions = sessionsByDate[key] ?? [];

            return (
              <div
                key={key}
                className={`flex min-h-[210px] flex-col rounded-xl border transition-colors ${
                  isToday
                    ? 'border-emerald-500 bg-emerald-50/20 dark:border-emerald-600 dark:bg-emerald-950/10'
                    : 'border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900'
                }`}
              >
                <div
                  className={`flex items-center justify-between border-b px-3 py-2 ${
                    isToday
                      ? 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-800/60 dark:bg-emerald-950/30'
                      : 'border-stone-100 bg-stone-50/60 dark:border-stone-800 dark:bg-stone-950/40'
                  }`}
                >
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
                      {day.toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' })}
                    </div>
                    <div
                      className={`text-sm font-bold ${
                        isToday ? 'text-emerald-700 dark:text-emerald-400' : 'text-stone-900 dark:text-stone-100'
                      }`}
                    >
                      {day.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {isToday && (
                      <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                        Today
                      </span>
                    )}
                    {onAddClassForDate && (
                      <button
                        type="button"
                        onClick={() => onAddClassForDate(key)}
                        title={`Add class on ${key}`}
                        aria-label={`Add class on ${key}`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-600 transition-all hover:border-emerald-500 hover:bg-emerald-50 hover:text-emerald-700 active:scale-95 cursor-pointer dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:border-emerald-600 dark:hover:text-emerald-300"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-1 flex-col gap-2 p-2">
                  {daySessions.length === 0 ? (
                    <div className="flex flex-1 flex-col items-center justify-center py-6 text-[11px] text-stone-400 dark:text-stone-600">
                      <CalendarIcon className="mb-1 h-4 w-4 opacity-40" />
                      <span>No classes</span>
                    </div>
                  ) : (
                    daySessions.map((session) => {
                      const isCancelled = session.status === 'CANCELLED';
                      const isCompleted = session.status === 'COMPLETED';
                      const primaryTitle =
                        session.title || session.batchName || session.classTypeName || 'Yoga Class';

                      return (
                        <button
                          key={session.id}
                          type="button"
                          onClick={() => onSelectSession(session)}
                          className={`group w-full min-w-0 overflow-hidden rounded-xl border p-2.5 text-left transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 ${
                            isCancelled
                              ? 'border-rose-300 bg-rose-50/70 hover:border-rose-400 dark:border-rose-900/60 dark:bg-rose-950/25'
                              : isCompleted
                              ? 'border-stone-200 bg-stone-50/80 hover:border-stone-300 dark:border-stone-800 dark:bg-stone-950/60'
                              : 'border-stone-200/90 bg-white hover:-translate-y-0.5 hover:border-emerald-400 hover:shadow-md dark:border-stone-800 dark:bg-stone-950 dark:hover:border-emerald-600'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1 min-w-0">
                            <span
                              className={`inline-flex min-w-0 items-center gap-1 text-[10px] font-semibold leading-tight ${
                                isCancelled
                                  ? 'text-rose-700 line-through dark:text-rose-400'
                                  : 'text-emerald-700 dark:text-emerald-400'
                              }`}
                            >
                              <Clock className="h-3 w-3 shrink-0" />
                              <span className="truncate">
                                {formatTime(session.startTimestamp)} – {formatTime(session.endTimestamp)}
                              </span>
                            </span>
                            <Badge
                              variant={
                                isCancelled
                                  ? 'destructive'
                                  : session.status === 'IN_PROGRESS'
                                  ? 'default'
                                  : isCompleted
                                  ? 'outline'
                                  : 'success'
                              }
                              className="max-w-full shrink-0 truncate px-1.5 py-0 text-[9px] uppercase leading-4"
                            >
                              {session.status.replaceAll('_', ' ')}
                            </Badge>
                          </div>

                          <div
                            className={`mt-1.5 truncate text-xs font-semibold ${
                              isCancelled
                                ? 'text-rose-900 line-through dark:text-rose-200'
                                : 'text-stone-900 group-hover:text-emerald-800 dark:text-stone-100 dark:group-hover:text-emerald-300'
                            }`}
                          >
                            {primaryTitle}
                          </div>

                          {showBatchName && session.batchName && session.batchName !== primaryTitle && (
                            <div className="mt-0.5 truncate text-[11px] text-stone-500 dark:text-stone-400">
                              {session.batchName}
                            </div>
                          )}

                          <div className="mt-1.5 flex items-center gap-1 text-[11px] text-stone-600 dark:text-stone-300">
                            <User className="h-3 w-3 shrink-0 text-stone-400" />
                            <span className="truncate">{session.instructorName}</span>
                          </div>

                          <div className="mt-1.5 flex flex-wrap items-center gap-1">
                            {session.isMakeup && (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">
                                Makeup
                              </span>
                            )}
                            {session.isManualOverride && !session.isMakeup && (
                              <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-sky-800 dark:bg-sky-900/50 dark:text-sky-200">
                                Override
                              </span>
                            )}
                            {session.attachedSequenceVersion && (
                              <span className="inline-flex max-w-full items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[9px] font-medium text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                                <BookOpen className="h-2.5 w-2.5 shrink-0" />
                                <span className="truncate">
                                  {session.attachedSequenceVersion.sequence.title} · v
                                  {session.attachedSequenceVersion.versionNumber}
                                </span>
                              </span>
                            )}
                          </div>

                          {isCancelled && (
                            <div className="mt-1.5 flex items-start gap-1 rounded bg-rose-100/80 px-1.5 py-1 text-[10px] font-medium text-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
                              <Ban className="mt-0.5 h-2.5 w-2.5 shrink-0" />
                              <span className="line-clamp-2">
                                {session.cancellationReason ? `Cancelled: ${session.cancellationReason}` : 'Cancelled'}
                              </span>
                            </div>
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* MONTH VIEW */}
      {!loading && viewMode === 'month' && (
        <div className="overflow-hidden rounded-xl border border-stone-200 bg-white shadow-xs dark:border-stone-800 dark:bg-stone-900">
          <div className="hidden grid-cols-7 border-b border-stone-200 bg-stone-50 text-center text-[11px] font-semibold uppercase tracking-wide text-stone-500 md:grid dark:border-stone-800 dark:bg-stone-950 dark:text-stone-400">
            {WEEKDAY_HEADERS.map((h) => (
              <div key={h} className="px-2 py-2">
                {h}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 divide-y divide-stone-200 md:grid-cols-7 md:divide-x md:divide-y md:divide-stone-200 dark:divide-stone-800">
            {gridDays.map((day) => {
              const key = calendarKey(day);
              const isToday = key === todayKey;
              const isCurrentMonth = day.getUTCMonth() === activeMonth;
              const daySessions = sessionsByDate[key] ?? [];

              return (
                <div
                  key={key}
                  className={`min-h-[110px] min-w-0 overflow-hidden p-2 ${
                    !isCurrentMonth
                      ? 'bg-stone-50/60 text-stone-400 dark:bg-stone-950/40 dark:text-stone-600'
                      : isToday
                      ? 'bg-emerald-50/25 dark:bg-emerald-950/15'
                      : 'bg-white dark:bg-stone-900'
                  }`}
                >
                  <div className="mb-1.5 flex items-center justify-between gap-1">
                    <span
                      className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-xs font-semibold ${
                        isToday
                          ? 'bg-emerald-600 text-white'
                          : isCurrentMonth
                          ? 'text-stone-800 dark:text-stone-200'
                          : 'text-stone-400 dark:text-stone-600'
                      }`}
                    >
                      {day.getUTCDate()}
                    </span>
                    <div className="flex items-center gap-1">
                      <span className="text-[10px] font-medium uppercase text-stone-400 md:hidden">
                        {day.toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' })}
                      </span>
                      {onAddClassForDate && (
                        <button
                          type="button"
                          onClick={() => onAddClassForDate(key)}
                          title={`Add class on ${key}`}
                          aria-label={`Add class on ${key}`}
                          className="inline-flex h-5 w-5 items-center justify-center rounded border border-stone-200 bg-white text-stone-500 transition-colors hover:border-emerald-500 hover:bg-emerald-50 hover:text-emerald-700 cursor-pointer dark:border-stone-700 dark:bg-stone-900 dark:text-stone-400 dark:hover:border-emerald-600 dark:hover:text-emerald-300"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1">
                    {daySessions.map((session) => {
                      const isCancelled = session.status === 'CANCELLED';
                      const primaryTitle =
                        session.title || session.batchName || session.classTypeName || 'Class';

                      return (
                        <button
                          key={session.id}
                          type="button"
                          onClick={() => onSelectSession(session)}
                          className={`flex w-full min-w-0 overflow-hidden items-center gap-1 rounded border px-1.5 py-1 text-left text-[11px] transition-colors cursor-pointer ${
                            isCancelled
                              ? 'border-rose-300 bg-rose-50 text-rose-800 line-through hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300'
                              : session.isMakeup
                              ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200'
                              : 'border-emerald-200 bg-emerald-50/60 text-stone-800 hover:border-emerald-400 hover:bg-emerald-50 dark:border-emerald-900/50 dark:bg-emerald-950/25 dark:text-stone-200'
                          }`}
                        >
                          <span className="shrink-0 font-semibold">{formatTime(session.startTimestamp)}</span>
                          <span className="truncate font-medium">{primaryTitle}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
