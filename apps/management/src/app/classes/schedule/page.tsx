'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useAuth } from '../../../context/auth-context';
import { getApiClient } from '@yogaos/api-client';
import { Button } from '@yogaos/ui';
import { Plus } from 'lucide-react';
import type {
  SessionDetails,
  BatchDetails,
  BranchDetails,
  InstructorSummary,
  SessionStatusType,
} from '@yogaos/contracts';
import {
  StudioCalendarGrid,
  getCalendarWindow,
  studioTodayUtcDate,
  type CalendarViewMode,
} from '../../../components/studio-calendar-grid';
import { ClassSessionDetailDrawer } from '../../../components/class-session-detail-drawer';
import { YttcClassModal, useYttcSchedule } from '../../../components/yttc-schedule';
import { filterYttcGroups, isYttcEntry, yttcCalendarItems, yttcEntries } from '../../../lib/yttc-schedule';
import { MakeupSessionModal } from '../../../components/makeup-session-modal';

export default function ScheduleCalendarPage() {
  const { activeTenantId, activeRole, token } = useAuth();

  const [calendarStudio, setCalendarStudio] = useState<{ id: string; timezone: string } | null>(
    null
  );
  const timezone = calendarStudio?.id === activeTenantId ? calendarStudio?.timezone : undefined;
  const [anchorDate, setAnchorDate] = useState<Date>(() => studioTodayUtcDate('Asia/Kolkata'));
  const [viewMode, setViewMode] = useState<CalendarViewMode>('week');
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Data & Filters
  const [sessions, setSessions] = useState<SessionDetails[]>([]);
  const [batches, setBatches] = useState<BatchDetails[]>([]);
  const [branches, setBranches] = useState<BranchDetails[]>([]);
  const [instructors, setInstructors] = useState<InstructorSummary[]>([]);
  const [selectedBatch, setSelectedBatch] = useState('');
  const [selectedBranch, setSelectedBranch] = useState('');
  const [selectedInstructor, setSelectedInstructor] = useState('');
  const [selectedStatus, setSelectedStatus] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  // Selected session for Class Detail Drawer
  const [selectedSession, setSelectedSession] = useState<SessionDetails | null>(null);

  // YTTC classes come from the course syllabus, not from class sessions
  const { data: yttc, error: yttcError } = useYttcSchedule(token, activeTenantId);
  const [selectedYttc, setSelectedYttc] = useState('');

  // Makeup Modal
  const [makeupModalState, setMakeupModalState] = useState<{
    open: boolean;
    defaultBatchId?: string;
    defaultOriginalSessionId?: string;
  }>({ open: false });

  const client = getApiClient();
  if (token) client.setAuthToken(token);
  if (activeTenantId) client.setTenantId(activeTenantId);

  const canManageSession =
    activeRole === 'OWNER' || activeRole === 'MANAGER' || activeRole === 'INSTRUCTOR';
  const canManageRecurring = activeRole === 'OWNER' || activeRole === 'MANAGER';

  useEffect(() => {
    if (!activeTenantId || !token) return;
    let current = true;
    setSessions([]);
    setSelectedBatch('');
    setSelectedBranch('');
    setSelectedInstructor('');
    client
      .getOrganizationSettings()
      .then((org) => {
        if (!current) return;
        setAnchorDate(studioTodayUtcDate(org.timezone));
        setCalendarStudio({ id: activeTenantId, timezone: org.timezone });
      })
      .catch((err: Error) => {
        if (current) setError(err.message || 'Could not load studio timezone');
      });
    return () => {
      current = false;
    };
  }, [activeTenantId, token, client]);

  useEffect(() => {
    if (!activeTenantId) return;
    const loadLookups = async () => {
      try {
        const [bList, instList, batchList] = await Promise.all([
          client.getBranches(),
          client.getInstructors().catch(() => []),
          client
            .getBatches({ limit: 100 })
            .catch(() => ({ batches: [], total: 0, page: 1, limit: 100 })),
        ]);
        setBranches(bList);
        setInstructors(instList);
        setBatches(batchList.batches || []);
      } catch (err: any) {
        console.error('Failed to load filter lookup data:', err);
      }
    };
    loadLookups();
  }, [activeTenantId]);

  const loadSessions = async () => {
    if (!activeTenantId || !timezone) return;
    try {
      setLoading(true);
      setError(null);
      const { rangeStartIso, rangeEndIso } = getCalendarWindow(anchorDate, viewMode, timezone);
      const res = await client.getSessions({
        startDate: rangeStartIso,
        endDate: rangeEndIso,
        batchId: selectedBatch || undefined,
        branchId: selectedBranch || undefined,
        instructorId: selectedInstructor || undefined,
        status: (selectedStatus as SessionStatusType) || undefined,
      });
      setSessions(res);
      setSelectedSession((prev) => (prev ? res.find((s) => s.id === prev.id) ?? null : null));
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
    anchorDate,
    viewMode,
    selectedBatch,
    selectedBranch,
    selectedInstructor,
    selectedStatus,
  ]);

  if (!mounted) {
    return (
      <div className="w-full py-8 text-center text-sm text-stone-500">
        Loading schedule calendar...
      </div>
    );
  }

  const yttcGroups = filterYttcGroups(yttc?.groups ?? [], {
    batchId: selectedBatch,
    branchId: selectedBranch,
    teacherId: selectedInstructor,
  });
  const calendarWindow = timezone ? getCalendarWindow(anchorDate, viewMode, timezone) : null;
  const yttcItems = calendarWindow
    ? yttcCalendarItems(yttcGroups, calendarWindow.rangeStartIso, calendarWindow.rangeEndIso).filter(
        (s) => !selectedStatus || s.status === selectedStatus
      )
    : [];
  const yttcEntry = yttcEntries(yttcGroups).find((e) => e.key === selectedYttc);

  const selectedSessionBatch =
    selectedSession?.batchId
      ? batches.find((b) => b.id === selectedSession.batchId) ?? null
      : null;

  return (
    <div className="mx-auto max-w-7xl space-y-5 py-2 sm:py-4">
      {/* Page Header */}
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900 dark:text-stone-100">
            Studio Schedule &amp; Calendar
          </h1>
          <p className="text-sm text-stone-600 dark:text-stone-400">
            Cross-batch studio classes, teacher assignments, cancellations, and makeup sessions
            {timezone ? ` · ${timezone}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link href="/classes">
            <Button variant="outline">Manage Batches</Button>
          </Link>
          {canManageRecurring && batches.length > 0 && (
            <Button
              onClick={() =>
                setMakeupModalState({
                  open: true,
                  defaultBatchId: selectedBatch || undefined,
                })
              }
            >
              <Plus className="mr-1.5 h-4 w-4" />
              Schedule Makeup Class
            </Button>
          )}
        </div>
      </div>

      {actionSuccess && (
        <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
          <span>{actionSuccess}</span>
          <button
            type="button"
            onClick={() => setActionSuccess(null)}
            className="font-bold text-emerald-700 hover:text-emerald-900 dark:text-emerald-300 cursor-pointer"
          >
            ×
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-center justify-between rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="font-bold text-red-700 hover:text-red-900 dark:text-red-300 cursor-pointer"
          >
            ×
          </button>
        </div>
      )}

      {yttcError && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200">
          YTTC classes could not be loaded: {yttcError}
        </p>
      )}

      {/* Cross-Batch Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-stone-200 bg-white p-3.5 shadow-xs dark:border-stone-800 dark:bg-stone-900">
        <select
          value={selectedBatch}
          onChange={(e) => setSelectedBatch(e.target.value)}
          aria-label="Filter by Batch"
          className="h-9 rounded-lg border border-stone-300 bg-white px-3 text-xs font-medium text-stone-800 focus:border-emerald-600 focus:outline-none dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
        >
          <option value="">All Batches</option>
          {batches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>

        <select
          value={selectedBranch}
          onChange={(e) => setSelectedBranch(e.target.value)}
          aria-label="Filter by Branch"
          className="h-9 rounded-lg border border-stone-300 bg-white px-3 text-xs font-medium text-stone-800 focus:border-emerald-600 focus:outline-none dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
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
          aria-label="Filter by Instructor"
          className="h-9 rounded-lg border border-stone-300 bg-white px-3 text-xs font-medium text-stone-800 focus:border-emerald-600 focus:outline-none dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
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
          aria-label="Filter by Status"
          className="h-9 rounded-lg border border-stone-300 bg-white px-3 text-xs font-medium text-stone-800 focus:border-emerald-600 focus:outline-none dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
        >
          <option value="">All Statuses</option>
          <option value="SCHEDULED">Scheduled</option>
          <option value="IN_PROGRESS">In Progress</option>
          <option value="COMPLETED">Completed</option>
          <option value="CANCELLED">Cancelled</option>
        </select>
      </div>

      {/* Shared Studio Calendar Grid */}
      {timezone ? (
        <StudioCalendarGrid
          sessions={[...sessions, ...yttcItems].sort((a, b) => a.startTimestamp.localeCompare(b.startTimestamp))}
          timezone={timezone}
          viewMode={viewMode}
          anchorDate={anchorDate}
          loading={loading}
          showBatchName={true}
          emptyTitle="No classes match these filters"
          emptyDescription="Adjust filters, navigate to another week or month, or open a Batch Workspace to configure its weekly routine."
          onViewModeChange={setViewMode}
          onAnchorDateChange={setAnchorDate}
          onSelectSession={(s) => (isYttcEntry(s) ? setSelectedYttc(s.id) : setSelectedSession(s))}
        />
      ) : (
        <div className="rounded-xl border border-stone-200 bg-white py-10 text-center text-sm text-stone-500 dark:border-stone-800 dark:bg-stone-900">
          Loading studio calendar…
        </div>
      )}

      {yttcEntry && <YttcClassModal entry={yttcEntry} onClose={() => setSelectedYttc('')} />}

      {/* Shared Class Detail Drawer */}
      {timezone && (
        <ClassSessionDetailDrawer
          session={selectedSession}
          batch={selectedSessionBatch}
          instructors={instructors}
          timezone={timezone}
          canManageSession={canManageSession}
          canManageRecurring={canManageRecurring}
          onClose={() => setSelectedSession(null)}
          onUpdated={async (msg) => {
            setSelectedSession(null);
            setActionSuccess(msg);
            await loadSessions();
          }}
          onScheduleMakeup={(cancelledSession) => {
            setMakeupModalState({
              open: true,
              defaultBatchId: cancelledSession.batchId ?? undefined,
              defaultOriginalSessionId: cancelledSession.id,
            });
          }}
        />
      )}

      {/* Makeup Session Modal */}
      {timezone && (
        <MakeupSessionModal
          open={makeupModalState.open}
          batches={batches}
          instructors={instructors}
          timezone={timezone}
          defaultBatchId={makeupModalState.defaultBatchId}
          defaultOriginalSessionId={makeupModalState.defaultOriginalSessionId}
          cancelledSessions={sessions.filter((s) => s.status === 'CANCELLED')}
          onClose={() => setMakeupModalState({ open: false })}
          onCreated={async () => {
            setActionSuccess('Makeup class scheduled.');
            await loadSessions();
          }}
        />
      )}
    </div>
  );
}
