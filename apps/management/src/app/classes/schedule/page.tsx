'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useAuth } from '../../../context/auth-context';
import { getApiClient } from '@yogaos/api-client';
import { Card, CardHeader, CardTitle, CardContent, Button, Badge } from '@yogaos/ui';
import { MapPin, Users, User, Play, Clock, Calendar } from 'lucide-react';
import { studioInstant, studioLocalDate, studioLocalTime } from '@yogaos/contracts';
import type {
  SessionDetails,
  BranchDetails,
  RoomDetails,
  InstructorSummary,
  SessionStatusType,
} from '@yogaos/contracts';

const calendarKey = (day: Date) => day.toISOString().slice(0, 10);
const shiftDay = (day: Date, offset: number) => new Date(day.getTime() + offset * 86400000);
const localWeek = (now: Date, timezone: string) => {
  const day = new Date(`${studioLocalDate(now, timezone)}T00:00:00Z`);
  return { monday: shiftDay(day, -((day.getUTCDay() + 6) % 7)), weekday: (day.getUTCDay() + 6) % 7 };
};

export default function ScheduleCalendarPage() {
  const { activeTenantId, activeRole, token } = useAuth();

  const [calendarStudio, setCalendarStudio] = useState<{ id: string; timezone: string } | null>(null);
  const timezone = calendarStudio?.id === activeTenantId ? calendarStudio?.timezone : undefined;
  const [currentWeekStart, setCurrentWeekStart] = useState<Date>(() => localWeek(new Date(), 'Asia/Kolkata').monday);

  const [viewMode, setViewMode] = useState<'week' | 'day'>('week');
  const [selectedDayOffset, setSelectedDayOffset] = useState<number>(0);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Filters
  const [sessions, setSessions] = useState<SessionDetails[]>([]);
  const [branches, setBranches] = useState<BranchDetails[]>([]);
  const [rooms, setRooms] = useState<RoomDetails[]>([]);
  const [instructors, setInstructors] = useState<InstructorSummary[]>([]);
  const [selectedBranch, setSelectedBranch] = useState('');
  const [selectedInstructor, setSelectedInstructor] = useState('');
  const [selectedStatus, setSelectedStatus] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  // Cancellation Modal
  const [cancelModalSession, setCancelModalSession] = useState<SessionDetails | null>(null);
  const [cancellationReason, setCancellationReason] = useState('');

  // Reschedule / Substitute Modal
  const [rescheduleSession, setRescheduleSession] = useState<SessionDetails | null>(null);
  const [rescheduleRoomId, setRescheduleRoomId] = useState('');
  const [rescheduleInstructorId, setRescheduleInstructorId] = useState('');
  const [rescheduleDate, setRescheduleDate] = useState('');
  const [rescheduleStartTime, setRescheduleStartTime] = useState('');
  const [rescheduleEndTime, setRescheduleEndTime] = useState('');
  const [rescheduleDeliveryMode, setRescheduleDeliveryMode] = useState<'OFFLINE' | 'ONLINE' | 'HYBRID'>('OFFLINE');
  const [rescheduleDropInPrice, setRescheduleDropInPrice] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const client = getApiClient();
  if (token) client.setAuthToken(token);
  if (activeTenantId) client.setTenantId(activeTenantId);

  const canManage = activeRole === 'OWNER' || activeRole === 'MANAGER' || activeRole === 'INSTRUCTOR';

  useEffect(() => {
    if (!activeTenantId || !token) return;
    let current = true;
    setSessions([]);
    setSelectedBranch('');
    setSelectedInstructor('');
    client.getOrganizationSettings().then(org => {
      if (!current) return;
      const week = localWeek(new Date(), org.timezone);
      setCurrentWeekStart(week.monday);
      setSelectedDayOffset(week.weekday);
      setCalendarStudio({ id: activeTenantId, timezone: org.timezone });
    }).catch((err: Error) => { if (current) setError(err.message || 'Could not load studio timezone'); });
    return () => { current = false; };
  }, [activeTenantId, token, client]);

  // Load Filters Lookup Data
  useEffect(() => {
    if (!activeTenantId) return;
    const loadLookups = async () => {
      try {
        const [bList, instList] = await Promise.all([
          client.getBranches(),
          client.getInstructors().catch(() => []),
        ]);
        setBranches(bList);
        setInstructors(instList);
      } catch (err: any) {
        console.error('Failed to load filter lookup data:', err);
      }
    };
    loadLookups();
  }, [activeTenantId]);

  // Load Rooms for selected branch (or all rooms when branch changes)
  useEffect(() => {
    if (!activeTenantId) return;
    const branchToFetch = rescheduleSession?.branchId || selectedBranch || (branches[0]?.id ?? '');
    if (!branchToFetch) return;

    client
      .getRooms(branchToFetch)
      .then((rList) => setRooms(rList))
      .catch((err) => console.error('Failed to load rooms:', err));
  }, [activeTenantId, selectedBranch, rescheduleSession?.branchId, branches]);

  // Calculate Date Boundaries
  const weekDays = Array.from({ length: 7 }, (_, day) => shiftDay(currentWeekStart, day));
  const windowStart = viewMode === 'week' ? weekDays[0] : weekDays[selectedDayOffset];
  const windowEnd = shiftDay(windowStart, viewMode === 'week' ? 7 : 1);

  // Load Sessions for current window
  const loadSessions = async () => {
    if (!activeTenantId || !timezone) return;
    try {
      setLoading(true);
      setError(null);
      const res = await client.getSessions({
        startDate: studioInstant(calendarKey(windowStart), '00:00', timezone).toISOString(),
        endDate: studioInstant(calendarKey(windowEnd), '00:00', timezone).toISOString(),
        branchId: selectedBranch || undefined,
        instructorId: selectedInstructor || undefined,
        status: (selectedStatus as SessionStatusType) || undefined,
      });
      setSessions(res);
    } catch (err: any) {
      setError(err.message || 'Failed to load schedule sessions');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSessions();
  }, [
    activeTenantId,
    timezone,
    currentWeekStart,
    viewMode,
    selectedDayOffset,
    selectedBranch,
    selectedInstructor,
    selectedStatus,
  ]);

  // Navigate Weeks
  const navigateWeek = (weeks: number) => {
    setCurrentWeekStart(current => shiftDay(current, weeks * 7));
  };

  const jumpToToday = () => {
    if (!timezone) return;
    const week = localWeek(new Date(), timezone);
    setCurrentWeekStart(week.monday);
    setSelectedDayOffset(week.weekday);
  };

  // Open Reschedule Modal
  const openRescheduleModal = (session: SessionDetails) => {
    if (!timezone) return;
    setRescheduleSession(session);
    setRescheduleRoomId(session.roomId);
    setRescheduleInstructorId(session.instructorId);

    const startObj = new Date(session.startTimestamp);
    const endObj = new Date(session.endTimestamp);

    setRescheduleDate(studioLocalDate(startObj, timezone));
    setRescheduleStartTime(studioLocalTime(startObj, timezone));
    setRescheduleEndTime(studioLocalTime(endObj, timezone));
    setRescheduleDeliveryMode(session.deliveryMode || 'OFFLINE');
    setRescheduleDropInPrice(session.dropInPrice != null ? String(session.dropInPrice) : '');
  };

  // Submit Reschedule / Substitute
  const handleSaveReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleSession || !timezone) return;
    try {
      setSubmitting(true);
      setError(null);

      const start = studioInstant(rescheduleDate, rescheduleStartTime, timezone);
      const end = studioInstant(rescheduleDate, rescheduleEndTime, timezone);
      if (!(start < end)) throw new Error('Choose a valid studio time with the class end after the start.');

      await client.updateSession(rescheduleSession.id, {
        roomId: rescheduleRoomId,
        instructorId: rescheduleInstructorId,
        startTimestamp: start.toISOString(),
        endTimestamp: end.toISOString(),
        deliveryMode: rescheduleDeliveryMode,
        dropInPrice: rescheduleDropInPrice.trim() ? Number(rescheduleDropInPrice) : null,
      });

      setRescheduleSession(null);
      setActionSuccess('Session rescheduled / instructor substituted successfully.');
      await loadSessions();
    } catch (err: any) {
      setError(err.message || 'Failed to update session');
    } finally {
      setSubmitting(false);
    }
  };

  // Submit Cancellation
  const handleCancelSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelModalSession) return;
    try {
      setSubmitting(true);
      setError(null);
      await client.cancelSession(cancelModalSession.id, {
        cancellationReason,
      });
      setCancelModalSession(null);
      setCancellationReason('');
      setActionSuccess('Session cancelled successfully.');
      await loadSessions();
    } catch (err: any) {
      setError(err.message || 'Failed to cancel session');
    } finally {
      setSubmitting(false);
    }
  };

  // Group sessions by local date (YYYY-MM-DD)
  const sessionsByDate: Record<string, SessionDetails[]> = {};
  sessions.forEach((s) => {
    const key = timezone ? studioLocalDate(new Date(s.startTimestamp), timezone) : s.sessionDate;
    if (!sessionsByDate[key]) sessionsByDate[key] = [];
    sessionsByDate[key].push(s);
  });

  if (!mounted) {
    return (
      <div className="w-full py-8 text-center text-sm text-stone-500">
        Loading schedule calendar...
      </div>
    );
  }

  return (
    <div className="w-full py-2 sm:py-4">
      {/* Page Header */}
      <div className="mb-6 flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900">
            Studio Schedule & Calendar
          </h1>
          <p className="text-sm text-stone-600">
            Yoga classes, room assignments, and instructor rosters{timezone ? ` · ${timezone}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link href="/classes">
            <Button variant="outline">Manage Batches</Button>
          </Link>
          <div className="inline-flex rounded-lg border border-stone-200 bg-white p-0.5 shadow-xs dark:border-stone-700 dark:bg-stone-900">
            <button
              onClick={() => setViewMode('week')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                viewMode === 'week'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-stone-600 hover:text-stone-900 dark:text-stone-300 dark:hover:text-white'
              }`}
            >
              Week View
            </button>
            <button
              onClick={() => setViewMode('day')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                viewMode === 'day'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-stone-600 hover:text-stone-900 dark:text-stone-300 dark:hover:text-white'
              }`}
            >
              Day View
            </button>
          </div>
        </div>
      </div>

      {actionSuccess && (
        <div className="mb-4 rounded-md bg-emerald-50 p-3 text-sm text-emerald-800 border border-emerald-200 flex justify-between items-center">
          <span>{actionSuccess}</span>
          <button
            onClick={() => setActionSuccess(null)}
            className="text-emerald-700 font-bold hover:text-emerald-900"
          >
            ×
          </button>
        </div>
      )}

      {error && (
        <div className="mb-4 rounded-md bg-red-50 p-3 text-sm text-red-800 border border-red-200 flex justify-between items-center">
          <span>{error}</span>
          <button
            onClick={() => setError(null)}
            className="text-red-700 font-bold hover:text-red-900"
          >
            ×
          </button>
        </div>
      )}

      {/* Navigation & Filters Bar */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-lg bg-white p-4 border border-stone-200 shadow-sm">
        {/* Date Navigator */}
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => navigateWeek(-1)}>
            ‹ Prev Week
          </Button>
          <Button size="sm" variant="outline" onClick={jumpToToday}>
            Today
          </Button>
          <Button size="sm" variant="outline" onClick={() => navigateWeek(1)}>
            Next Week ›
          </Button>
          <span className="ml-2 text-sm font-semibold text-stone-800">
            {weekDays[0].toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })} –{' '}
            {weekDays[6].toLocaleDateString(undefined, {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            })}
          </span>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={selectedBranch}
            onChange={(e) => setSelectedBranch(e.target.value)}
            className="rounded-md border border-stone-300 px-3 py-1.5 text-xs focus:border-emerald-500 focus:outline-none"
          >
            <option value="">All Branches</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>

          <select
            value={selectedInstructor}
            onChange={(e) => setSelectedInstructor(e.target.value)}
            className="rounded-md border border-stone-300 px-3 py-1.5 text-xs focus:border-emerald-500 focus:outline-none"
          >
            <option value="">All Instructors</option>
            {instructors.map((i) => (
              <option key={i.id} value={i.id}>
                {i.fullName}
              </option>
            ))}
          </select>

          <select
            value={selectedStatus}
            onChange={(e) => setSelectedStatus(e.target.value)}
            className="rounded-md border border-stone-300 px-3 py-1.5 text-xs focus:border-emerald-500 focus:outline-none"
          >
            <option value="">All Statuses</option>
            <option value="SCHEDULED">Scheduled</option>
            <option value="IN_PROGRESS">In Progress</option>
            <option value="COMPLETED">Completed</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
        </div>
      </div>

      {/* Week Day Header Buttons (when in Day view) */}
      {viewMode === 'day' && (
        <div className="mb-4 flex gap-2 overflow-x-auto pb-2">
          {weekDays.map((d, idx) => (
            <button
              key={idx}
              onClick={() => setSelectedDayOffset(idx)}
              className={`flex-1 min-w-[100px] rounded-lg p-2.5 text-center border transition-all ${
                selectedDayOffset === idx
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-900 font-bold shadow-sm'
                  : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
              }`}
            >
              <div className="text-xs uppercase text-stone-500">
                {d.toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' })}
              </div>
              <div className="text-lg">{d.getDate()}</div>
            </button>
          ))}
        </div>
      )}

      {/* Calendar Grid / Agenda View */}
      {loading ? (
        <div className="py-16 text-center text-stone-500">Loading schedule...</div>
      ) : (
        <div
          className={`grid ${
            viewMode === 'week'
              ? 'gap-2.5 grid-cols-1 md:grid-cols-2 lg:grid-cols-7'
              : 'gap-4 grid-cols-1 max-w-3xl mx-auto'
          }`}
        >
          {(viewMode === 'week' ? weekDays : [weekDays[selectedDayOffset]]).map((day) => {
            const dateKey = day.toISOString().slice(0, 10);
            const daySessions = sessionsByDate[dateKey] || [];
            const isToday = timezone && studioLocalDate(new Date(), timezone) === dateKey;

            return (
              <div
                key={dateKey}
                className={`flex flex-col rounded-xl border p-2.5 min-h-[360px] transition-colors ${
                  isToday
                    ? 'border-emerald-500/80 bg-emerald-50/30 dark:border-emerald-500/70 dark:bg-emerald-950/20 shadow-sm'
                    : 'border-stone-200 bg-stone-50/60 dark:border-stone-800 dark:bg-stone-900/60'
                }`}
              >
                {/* Day Header */}
                <div className="mb-3 flex items-center justify-between border-b border-stone-200 pb-2 dark:border-stone-800">
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400">
                      {day.toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' })}
                    </span>
                    <span
                      className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-extrabold ${
                        isToday
                          ? 'bg-emerald-600 text-white'
                          : 'text-stone-900 dark:text-stone-100'
                      }`}
                    >
                      {day.getUTCDate()}
                    </span>
                  </div>
                  <span className="text-[11px] text-stone-400 font-medium">
                    {daySessions.length} {daySessions.length === 1 ? 'class' : 'classes'}
                  </span>
                </div>

                {/* Sessions in this day */}
                <div className="flex flex-col gap-2.5 flex-1">
                  {daySessions.length === 0 ? (
                    <div className="flex flex-1 flex-col items-center justify-center gap-1 text-center text-[11px] text-stone-400">
                      <Calendar className="h-4 w-4 opacity-40" />
                      <span>No classes</span>
                    </div>
                  ) : (
                    daySessions.map((session) => {
                      const startTime = new Date(session.startTimestamp).toLocaleTimeString([], {
                        timeZone: timezone,
                        hour: '2-digit',
                        minute: '2-digit',
                      });
                      const endTime = new Date(session.endTimestamp).toLocaleTimeString([], {
                        timeZone: timezone,
                        hour: '2-digit',
                        minute: '2-digit',
                      });
                      const isCancelled = session.status === 'CANCELLED';

                      return (
                        <div
                          key={session.id}
                          className={`overflow-hidden rounded-lg border p-2.5 text-xs transition-all shadow-xs hover:shadow-md ${
                            isCancelled
                              ? 'border-red-200 bg-red-50/40 text-stone-500 opacity-75 dark:border-red-900/50 dark:bg-red-950/20'
                              : 'border-stone-200 bg-white text-stone-800 hover:border-emerald-300 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-100 dark:hover:border-emerald-700'
                          }`}
                        >
                          {/* Top Row: Status + Time (stacked cleanly in narrow week cols) */}
                          <div className="flex flex-wrap items-center justify-between gap-1">
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                              <Clock className="h-3 w-3 shrink-0" />
                              {startTime} – {endTime}
                            </span>
                            <Badge
                              variant={
                                session.status === 'SCHEDULED'
                                  ? 'success'
                                  : session.status === 'IN_PROGRESS'
                                  ? 'default'
                                  : session.status === 'COMPLETED'
                                  ? 'outline'
                                  : 'destructive'
                              }
                              className="text-[9px] px-1.5 py-0 uppercase tracking-wide"
                            >
                              {session.status}
                            </Badge>
                          </div>

                          {/* Title & Batch */}
                          <div className="mt-2 font-bold text-sm text-stone-900 dark:text-stone-100 truncate">
                            {session.classTypeName}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1">
                            <span
                              className={`rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase ${
                                session.deliveryMode === 'ONLINE'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : session.deliveryMode === 'HYBRID'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-stone-100 text-stone-700'
                              }`}
                            >
                              {session.deliveryMode || 'OFFLINE'}
                            </span>
                            {session.dropInPrice != null && session.dropInPrice > 0 && (
                              <span className="rounded bg-stone-100 px-1.5 py-0.5 text-[9px] font-semibold text-stone-700">
                                ₹{session.dropInPrice}
                              </span>
                            )}
                          </div>
                          {session.batchName && (
                            <div className="text-[11px] text-stone-500 dark:text-stone-400 truncate mt-1">
                              {session.batchName}
                            </div>
                          )}

                          {/* Metadata */}
                          <div className="mt-2 space-y-1 text-[11px] text-stone-600 dark:text-stone-300 border-t border-stone-100 dark:border-stone-800 pt-2">
                            <div className="flex items-center justify-between gap-1">
                              <span className="inline-flex items-center gap-1 truncate">
                                <MapPin className="h-3 w-3 text-stone-400 shrink-0" />
                                <span className="truncate">{session.roomName}</span>
                              </span>
                              <span className="inline-flex items-center gap-1 shrink-0 text-stone-500 dark:text-stone-400">
                                <Users className="h-3 w-3 shrink-0" />
                                {session.capacity}
                              </span>
                            </div>
                            <div className="flex items-center gap-1 font-medium text-stone-700 dark:text-stone-200 truncate">
                              <User className="h-3 w-3 text-stone-400 shrink-0" />
                              <span className="truncate">{session.instructorName}</span>
                            </div>
                          </div>

                          {isCancelled && session.cancellationReason && (
                            <div className="mt-2 rounded bg-red-100/60 p-1.5 text-[10px] text-red-800 dark:bg-red-950/50 dark:text-red-300">
                              Reason: {session.cancellationReason}
                            </div>
                          )}

                          {/* Clean 2-Row Action Footer (Zero Horizontal Overflow) */}
                          {canManage && !isCancelled && (
                            <div className="mt-2.5 space-y-1.5 border-t border-stone-100 pt-2 dark:border-stone-800">
                              <div className="grid grid-cols-2 gap-1.5">
                                <Link
                                  href={`/bookings/roster/${session.id}`}
                                  className="inline-flex items-center justify-center rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 dark:border-emerald-800/60 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
                                >
                                  Roster
                                </Link>
                                <Link
                                  href={`/conductor/${session.id}`}
                                  className="inline-flex items-center justify-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800 transition-colors hover:bg-amber-100 dark:border-amber-800/60 dark:bg-amber-950/60 dark:text-amber-300 dark:hover:bg-amber-900/60"
                                >
                                  <Play className="h-2.5 w-2.5 fill-current" />
                                  Conduct
                                </Link>
                              </div>
                              {session.deliveryMode !== 'OFFLINE' && (
                                <Link
                                  href={`/live/${session.id}`}
                                  className="block text-center rounded-md border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                                >
                                  🎥 Live Online Classroom
                                </Link>
                              )}
                              <div className="flex items-center justify-between px-0.5 text-[11px]">
                                <button
                                  type="button"
                                  onClick={() => openRescheduleModal(session)}
                                  className="font-medium text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100 cursor-pointer"
                                >
                                  Reschedule
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setCancelModalSession(session)}
                                  className="font-medium text-stone-400 hover:text-red-600 dark:text-stone-500 dark:hover:text-red-400 cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* RESCHEDULE / SUBSTITUTE MODAL */}
      {rescheduleSession && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl">
            <h2 className="mb-2 text-lg font-bold text-stone-900">
              Reschedule Class / Substitute Instructor
            </h2>
            <p className="mb-4 text-xs text-stone-600">
              Modify the room, instructor, or time for this single session instance without
              affecting the batch recurrence series.
            </p>
            <form onSubmit={handleSaveReschedule} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-stone-700">Room *</label>
                <select
                  required
                  value={rescheduleRoomId}
                  onChange={(e) => setRescheduleRoomId(e.target.value)}
                  className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                >
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} (Max {r.maxMatCapacity} mats)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700">
                  Substitute Instructor *
                </label>
                <select
                  required
                  value={rescheduleInstructorId}
                  onChange={(e) => setRescheduleInstructorId(e.target.value)}
                  className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                >
                  {instructors.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.fullName} ({i.role})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700">Date *</label>
                <input
                  type="date"
                  required
                  value={rescheduleDate}
                  onChange={(e) => setRescheduleDate(e.target.value)}
                  className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-stone-700">Start Time *</label>
                  <input
                    type="time"
                    required
                    value={rescheduleStartTime}
                    onChange={(e) => setRescheduleStartTime(e.target.value)}
                    className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700">End Time *</label>
                  <input
                    type="time"
                    required
                    value={rescheduleEndTime}
                    onChange={(e) => setRescheduleEndTime(e.target.value)}
                    className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-stone-700">
                    Delivery Mode
                  </label>
                  <select
                    value={rescheduleDeliveryMode}
                    onChange={(e) => setRescheduleDeliveryMode(e.target.value as 'OFFLINE' | 'ONLINE' | 'HYBRID')}
                    className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  >
                    <option value="OFFLINE">Offline (Studio)</option>
                    <option value="ONLINE">Online (Live Video)</option>
                    <option value="HYBRID">Hybrid (Both)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700">
                    Drop-In Price (₹ Optional)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="1"
                    value={rescheduleDropInPrice}
                    onChange={(e) => setRescheduleDropInPrice(e.target.value)}
                    placeholder="Plan / Drop-In ₹"
                    className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              {rescheduleDeliveryMode !== 'OFFLINE' && (
                <p className="text-sm text-emerald-700">This session uses its automatic private video room. Its join link appears in each student's class pass.</p>
              )}

              <div className="mt-6 flex justify-end gap-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setRescheduleSession(null)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={submitting}>
                  {submitting ? 'Validating Conflicts...' : 'Save Changes'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CANCELLATION MODAL */}
      {cancelModalSession && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl">
            <h2 className="mb-2 text-lg font-bold text-stone-900">Cancel Class Session Instance</h2>
            <p className="mb-4 text-xs text-stone-600">
              Provide a reason for cancelling the session on{' '}
              <strong className="text-stone-900">
                {new Date(cancelModalSession.startTimestamp).toLocaleDateString(undefined, { timeZone: timezone })}
              </strong>
              . This instance will be marked as cancelled.
            </p>
            <form onSubmit={handleCancelSession} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-stone-700">
                  Reason for Cancellation *
                </label>
                <input
                  type="text"
                  required
                  value={cancellationReason}
                  onChange={(e) => setCancellationReason(e.target.value)}
                  placeholder="e.g. Instructor unwell, Studio maintenance"
                  className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm focus:border-red-500 focus:outline-none"
                />
              </div>

              <div className="mt-6 flex justify-end gap-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setCancelModalSession(null);
                    setCancellationReason('');
                  }}
                >
                  Keep Session
                </Button>
                <Button type="submit" variant="danger" disabled={submitting}>
                  {submitting ? 'Cancelling...' : 'Confirm Cancellation'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
