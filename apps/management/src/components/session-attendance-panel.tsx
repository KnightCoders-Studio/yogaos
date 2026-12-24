'use client';

import React, { useEffect, useState } from 'react';
import { useLeoRefresh } from '@/lib/leo/use-leo-refresh';
import Link from 'next/link';
import { getApiClient } from '@yogaos/api-client';
import { classTimeText } from '@yogaos/contracts';
import { Button, Badge } from '@yogaos/ui';
import {
  AlertCircle,
  Ban,
  Calendar,
  CheckCircle2,
  Clock,
  HeartPulse,
  User,
  Users,
} from 'lucide-react';
import type {
  SessionAttendanceRosterItem,
  SessionAttendanceRosterResponse,
  SessionAttendanceStatusType,
} from '@yogaos/contracts';

interface SessionAttendancePanelProps {
  sessionId: string;
  timezone?: string;
  canMark?: boolean;
  onAttendanceChanged?: () => Promise<void> | void;
}

const STATUS_OPTIONS: Array<{
  value: SessionAttendanceStatusType;
  label: string;
  activeClass: string;
}> = [
  {
    value: 'PRESENT',
    label: 'Present',
    activeClass: 'border-emerald-600 bg-emerald-600 text-white',
  },
  {
    value: 'ABSENT',
    label: 'Absent',
    activeClass: 'border-rose-600 bg-rose-600 text-white',
  },
  {
    value: 'LATE',
    label: 'Late',
    activeClass: 'border-amber-600 bg-amber-600 text-white',
  },
  {
    value: 'EXCUSED',
    label: 'Excused',
    activeClass: 'border-sky-600 bg-sky-600 text-white',
  },
];

export function SessionAttendancePanel({
  sessionId,
  timezone = 'Asia/Kolkata',
  canMark = true,
  onAttendanceChanged,
}: SessionAttendancePanelProps) {
  const client = getApiClient();

  const [roster, setRoster] = useState<SessionAttendanceRosterResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [savingStudentId, setSavingStudentId] = useState<string | null>(null);
  const [bulkSaving, setBulkSaving] = useState(false);

  // Reload when Leo changes data (a confirmed card), so this screen shows it.
  useLeoRefresh(() => loadRoster());

  // Online students are marked as they join, so the list keeps itself up to date during the class.
  const endsAt = roster && roster.session.deliveryMode !== 'OFFLINE' ? Date.parse(roster.session.endTimestamp) : 0;
  useEffect(() => {
    if (!endsAt) return;
    const timer = setInterval(() => {
      if (Date.now() < endsAt + 5 * 60_000) client.getSessionAttendanceRoster(sessionId).then(setRoster, () => undefined);
    }, 20_000);
    return () => clearInterval(timer);
  }, [sessionId, endsAt]);

  const loadRoster = async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await client.getSessionAttendanceRoster(sessionId);
      setRoster(data);
    } catch (err: any) {
      setError(err.message || 'Failed to load session attendance roster.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (sessionId) {
      void loadRoster();
    }
  }, [sessionId]);

  const handleMarkSingle = async (
    item: SessionAttendanceRosterItem,
    status: SessionAttendanceStatusType
  ) => {
    if (!roster || savingStudentId || bulkSaving) return;
    // Idempotent guard: skip duplicate write if student already has this exact status
    if (item.attendance?.status === status) {
      setSuccessMsg(`${item.studentName} is already marked ${status}.`);
      return;
    }
    try {
      setSavingStudentId(item.studentId);
      setError(null);
      setSuccessMsg(null);
      await client.markSessionAttendance(sessionId, item.studentId, { status });
      await loadRoster();
      setSuccessMsg(`Marked ${item.studentName} as ${status}.`);
      await onAttendanceChanged?.();
    } catch (err: any) {
      setError(err.message || 'Failed to mark attendance.');
    } finally {
      setSavingStudentId(null);
    }
  };

  const handleBulkMarkUnmarkedPresent = async () => {
    if (!roster || bulkSaving) return;
    const unmarked = roster.eligibleStudents.filter((s) => !s.attendance);
    if (unmarked.length === 0) return;

    try {
      setBulkSaving(true);
      setError(null);
      setSuccessMsg(null);
      await client.bulkMarkSessionAttendance(sessionId, {
        records: unmarked.map((s) => ({
          studentId: s.studentId,
          status: 'PRESENT',
        })),
      });
      await loadRoster();
      setSuccessMsg(`Marked ${unmarked.length} unmarked student(s) Present.`);
      await onAttendanceChanged?.();
    } catch (err: any) {
      setError(err.message || 'Failed to bulk mark attendance.');
    } finally {
      setBulkSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="py-10 text-center text-sm text-stone-500">
        Loading eligible students and attendance…
      </div>
    );
  }

  if (!roster) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
        {error || 'Session roster could not be loaded.'}
      </div>
    );
  }

  const { session, eligibleStudents, summary } = roster;
  const isCancelled = session.status === 'CANCELLED';
  const isCompleted = session.status === 'COMPLETED';
  const markingAllowed = canMark && !isCancelled;
  const isOnline = session.deliveryMode === 'ONLINE';
  const isOver = Date.now() >= Date.parse(session.endTimestamp);

  const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { timeZone: timezone, hour: '2-digit', minute: '2-digit' });
  const startStr = new Date(session.startTimestamp).toLocaleTimeString([], {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
  });
  const endStr = new Date(session.endTimestamp).toLocaleTimeString([], {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div className="space-y-4">
      {/* Session Context Header */}
      <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-4 dark:border-stone-800 dark:bg-stone-900/60">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                {session.title || session.batchName || session.classTypeName}
              </h3>
              <Badge
                variant={
                  isCancelled
                    ? 'destructive'
                    : isCompleted
                    ? 'outline'
                    : 'success'
                }
              >
                {session.status}
              </Badge>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-stone-600 dark:text-stone-400">
              <span className="inline-flex items-center gap-1">
                <Calendar className="h-3.5 w-3.5" />
                {session.sessionDate}
              </span>
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" />
                {startStr} – {endStr}
              </span>
              <span className="inline-flex items-center gap-1">
                <User className="h-3.5 w-3.5" />
                {session.instructorName}
              </span>
            </div>
          </div>

          {markingAllowed && summary.unmarked > 0 && (!isOnline || isOver) && (
            <Button
              size="sm"
              variant="outline"
              onClick={handleBulkMarkUnmarkedPresent}
              disabled={bulkSaving}
            >
              <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
              {bulkSaving ? 'Saving…' : `Mark Unmarked Present (${summary.unmarked})`}
            </Button>
          )}
        </div>

        {/* Summary Counters */}
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-md bg-white px-2.5 py-1 font-medium text-stone-700 border border-stone-200 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-300">
            Eligible: {summary.totalEligible}
          </span>
          <span className="rounded-md bg-emerald-100 px-2.5 py-1 font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
            Present: {summary.present}
          </span>
          <span className="rounded-md bg-rose-100 px-2.5 py-1 font-semibold text-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
            Absent: {summary.absent}
          </span>
          <span className="rounded-md bg-amber-100 px-2.5 py-1 font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
            Late: {summary.late}
          </span>
          <span className="rounded-md bg-sky-100 px-2.5 py-1 font-semibold text-sky-800 dark:bg-sky-950/60 dark:text-sky-300">
            Excused: {summary.excused}
          </span>
          <span className="rounded-md bg-stone-200/70 px-2.5 py-1 font-medium text-stone-700 dark:bg-stone-800 dark:text-stone-300">
            Unmarked: {summary.unmarked}
          </span>
        </div>
      </div>

      {isOnline && !isCancelled && (
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
          <strong>Attendance is automatic for this online class.</strong> Joining marks a student Present, or Late when more than 10 minutes after the start. After the class, whoever did not join, or was in for less than a quarter of it, is marked Absent. Leaving and joining again is added up. You can still correct a mark.
        </p>
      )}

      {Boolean(roster.staffOnline?.length) && (
        <ul className="space-y-1 rounded-lg border border-stone-200 p-3 text-xs dark:border-stone-800">
          {roster.staffOnline!.map((t) => (
            <li key={t.name + t.joinedAt}>
              <strong>Teacher {t.name}</strong>: in the class {classTimeText(t.seconds)} of {classTimeText(t.classSeconds)}, from {clock(t.joinedAt)}{t.joins > 1 ? `, joined ${t.joins} times` : ''}
            </li>
          ))}
        </ul>
      )}

      {isCancelled && (
        <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-200">
          <Ban className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            This class was cancelled ({session.cancellationReason || 'No reason provided'}). Attendance marking is disabled for cancelled sessions.
          </span>
        </div>
      )}

      {isCompleted && canMark && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
          Session is marked <strong>Completed</strong>. Any attendance updates below are saved as audited administrative corrections.
        </div>
      )}

      {successMsg && (
        <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
          <span>{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg(null)} className="font-bold cursor-pointer">
            ×
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Roster List */}
      {eligibleStudents.length === 0 ? (
        <div className="rounded-xl border border-dashed border-stone-300 bg-stone-50/70 p-8 text-center dark:border-stone-700 dark:bg-stone-900/40">
          <Users className="mx-auto mb-2 h-6 w-6 text-stone-400" />
          <p className="text-sm font-semibold text-stone-900 dark:text-stone-100">
            No Eligible Batch Students
          </p>
          <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
            Enroll students in the Batch&apos;s Students tab so they appear on session rosters.
          </p>
          {session.batchId && (
            <Link
              href={`/classes/batches/${session.batchId}?tab=students`}
              className="mt-3 inline-block text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
            >
              Open Batch Students →
            </Link>
          )}
        </div>
      ) : (
        <div className="divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white dark:divide-stone-800 dark:border-stone-800 dark:bg-stone-950">
          {eligibleStudents.map((item) => {
            const currentStatus = item.attendance?.status ?? null;
            const isSavingThis = savingStudentId === item.studentId;

            return (
              <div
                key={item.studentId}
                className="flex flex-wrap items-center justify-between gap-3 p-3.5"
              >
                <div className="min-w-0 flex-1 basis-56 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/students/${item.studentId}`}
                      className="text-sm font-semibold text-stone-900 hover:text-emerald-700 hover:underline dark:text-stone-100 dark:hover:text-emerald-400"
                    >
                      {item.studentName}
                    </Link>
                    {item.hasHealthAlert && (
                      <span className="inline-flex items-center rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                        <HeartPulse className="mr-1 h-2.5 w-2.5" />
                        Health Alert
                      </span>
                    )}
                    {item.enrollmentStatus && (
                      <Badge variant="outline" className="text-[10px]">
                        {item.enrollmentStatus}
                      </Badge>
                    )}
                  </div>
                  <div className="text-xs text-stone-500 dark:text-stone-400">
                    {item.studentPhone}
                    {item.studentEmail ? ` · ${item.studentEmail}` : ''}
                    {item.attendance?.recordedByName && (
                      <span> · Marked by {item.attendance.recordedByName}</span>
                    )}
                  </div>
                  {item.online ? (
                    <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                      In the class {classTimeText(item.online.seconds)}{isOver || isCompleted ? ` of ${classTimeText(item.online.classSeconds)}` : ' so far'} · from {clock(item.online.joinedAt)}{item.online.joins > 1 ? ` · joined ${item.online.joins} times` : ''}
                    </p>
                  ) : isOnline && currentStatus === 'ABSENT' ? (
                    <p className="text-xs text-stone-500 dark:text-stone-400">Did not join</p>
                  ) : null}
                </div>

                <div className="flex max-w-full flex-wrap items-center gap-1.5">
                  {STATUS_OPTIONS.map((opt) => {
                    const active = currentStatus === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={!markingAllowed || isSavingThis || bulkSaving}
                        onClick={() => void handleMarkSingle(item, opt.value)}
                        className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                          active
                            ? opt.activeClass
                            : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 dark:hover:bg-stone-800'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
