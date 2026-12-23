'use client';

import React, { useEffect, useState, use } from 'react';
import Link from 'next/link';
import { useAuth } from '../../../../context/auth-context';
import { getApiClient } from '@yogaos/api-client';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  Button,
  Badge,
} from '@yogaos/ui';
import {
  ArrowLeft,
  Pencil,
  MapPin,
  Calendar,
  LayoutGrid,
  CalendarClock,
  Clock,
  Tag,
  Settings,
  UserCheck,
  Layers,
  Plus,
  AlertCircle,
  X,
  CheckCircle2,
  ExternalLink,
} from 'lucide-react';
import type {
  BatchDetails,
  BatchDiscountTypeValue,
  BatchPricingIntervalType,
  BatchPricingPackageDetails,
  BatchStatusType,
  InstructorSummary,
  SessionDetails,
} from '@yogaos/contracts';
import { SequenceBatchAssignment } from '../../../../components/sequence-batch-assignment';
import { BatchWeeklyPlanner } from '../../../../components/batch-weekly-planner';
import { MakeupSessionModal } from '../../../../components/makeup-session-modal';
import {
  StudioCalendarGrid,
  getCalendarWindow,
  studioTodayUtcDate,
  type CalendarViewMode,
} from '../../../../components/studio-calendar-grid';
import { ClassSessionDetailDrawer } from '../../../../components/class-session-detail-drawer';
import { YttcBatchCalendar } from '../../../../components/yttc-schedule';
import { BatchStudentsTab } from '../../../../components/batch-students-tab';
import { BatchFeesTab } from '../../../../components/batch-fees-tab';
import { Users, Wallet } from 'lucide-react';
import {
  CATEGORY_BADGE_CLASSES,
  DEFAULT_PRICING_DURATIONS,
  MODE_BADGE_CLASSES,
  MODE_LABELS,
  PRICING_INTERVAL_LABELS,
  STATUS_BADGE_VARIANT,
  STATUS_LABELS,
  computeEffectivePrice,
  formatBatchCategory,
  formatCurrencyAmount,
  formatBatchDates,
} from '../../../../lib/batch-display';

type WorkspaceTab = 'overview' | 'calendar' | 'students' | 'fees' | 'pricing' | 'settings';

const DAYS_OF_WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const INPUT_CLASS =
  'h-9 w-full rounded-lg border border-stone-300 bg-white px-3 text-sm text-stone-900 transition-colors focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:bg-stone-100 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 dark:disabled:bg-stone-800';

export default function BatchDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const resolvedParams = use(params);
  const batchId = resolvedParams.id;

  const { activeTenantId, activeRole, token } = useAuth();
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [batch, setBatch] = useState<BatchDetails | null>(null);
  const [sessions, setSessions] = useState<SessionDetails[]>([]);
  const [instructors, setInstructors] = useState<InstructorSummary[]>([]);
  const [orgCurrency, setOrgCurrency] = useState('INR');
  const [orgTimezone, setOrgTimezone] = useState('Asia/Kolkata');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);

  // Unified Calendar & Detail Drawer states
  const [calendarViewMode, setCalendarViewMode] = useState<CalendarViewMode>('week');
  const [calendarAnchorDate, setCalendarAnchorDate] = useState<Date>(() =>
    studioTodayUtcDate('Asia/Kolkata')
  );
  const [calendarSessionsLoading, setCalendarSessionsLoading] = useState(false);
  const [showRoutinePanel, setShowRoutinePanel] = useState(false);
  const [selectedSession, setSelectedSession] = useState<SessionDetails | null>(null);
  const [showMakeupModal, setShowMakeupModal] = useState(false);
  const [addClassDate, setAddClassDate] = useState<string | undefined>(undefined);
  const [sessionModalMode, setSessionModalMode] = useState<'MAKEUP' | 'ADD_CLASS'>('MAKEUP');
  const [makeupOriginalSessionId, setMakeupOriginalSessionId] = useState<string | undefined>(
    undefined
  );

  // Assign Teacher modal
  const [showAssignTeacher, setShowAssignTeacher] = useState(false);
  const [selectedInstructorId, setSelectedInstructorId] = useState('');
  const [savingTeacher, setSavingTeacher] = useState(false);

  // Assign Sequence modal
  const [showSequenceAssignment, setShowSequenceAssignment] = useState(false);

  // Inline Pricing package editor inside Pricing tab
  const [showPricingEditor, setShowPricingEditor] = useState(false);
  const [editingPackage, setEditingPackage] = useState<BatchPricingPackageDetails | null>(null);
  const [pkgLabel, setPkgLabel] = useState('');
  const [pkgInterval, setPkgInterval] = useState<BatchPricingIntervalType>('MONTHLY');
  const [pkgDurationDays, setPkgDurationDays] = useState('30');
  const [pkgPrice, setPkgPrice] = useState('');
  const [pkgDiscountType, setPkgDiscountType] = useState<BatchDiscountTypeValue>('NONE');
  const [pkgDiscountValue, setPkgDiscountValue] = useState('0');
  const [savingPricing, setSavingPricing] = useState(false);
  const [pricingError, setPricingError] = useState<string | null>(null);

  // Consequential status & archive confirmation states
  const [pendingStatusAction, setPendingStatusAction] = useState<{
    nextStatus: BatchStatusType;
    title: string;
    description: string;
    confirmLabel: string;
  } | null>(null);
  const [showArchiveConfirm, setShowArchiveConfirm] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const client = getApiClient();
  if (token) client.setAuthToken(token);
  if (activeTenantId) client.setTenantId(activeTenantId);

  const canManage = activeRole === 'OWNER' || activeRole === 'MANAGER';
  const isArchived = batch?.status === 'ARCHIVED';
  const isEditable = canManage && !isArchived;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const saved = params.get('saved');
    if (saved === 'published') {
      setActionSuccess('YTTC batch created and published.');
    } else if (saved === 'created') {
      setActionSuccess('Batch saved as Draft. Configure details, default assignments, or pricing packages below.');
    } else if (saved === 'updated') {
      setActionSuccess('Batch changes saved.');
    }
    const tabParam = params.get('tab');
    if (tabParam === 'calendar' || tabParam === 'schedule' || tabParam === 'sessions') {
      setActiveTab('calendar');
      if (tabParam === 'schedule') setShowRoutinePanel(true);
    } else if (tabParam === 'students') {
      setActiveTab('students');
    } else if (tabParam === 'fees') {
      setActiveTab('fees');
    } else if (tabParam === 'pricing') {
      setActiveTab('pricing');
    } else if (tabParam === 'settings') {
      setActiveTab('settings');
    }
  }, []);

  const loadCalendarSessions = async (
    targetBatch: BatchDetails,
    tz: string,
    mode: CalendarViewMode,
    anchor: Date
  ) => {
    try {
      setCalendarSessionsLoading(true);
      const { rangeStartIso, rangeEndIso } = getCalendarWindow(anchor, mode, tz);
      const sList = await client
        .getSessions({
          startDate: rangeStartIso,
          endDate: rangeEndIso,
          branchId: targetBatch.branchId,
          batchId: targetBatch.id,
        })
        .catch(() => []);
      setSessions(sList);
      setSelectedSession((prev) => (prev ? sList.find((s) => s.id === prev.id) ?? null : null));
    } finally {
      setCalendarSessionsLoading(false);
    }
  };

  const loadBatchData = async () => {
    if (!activeTenantId || !batchId) return;
    try {
      setLoading(true);
      setError(null);
      const [b, instList, orgSettings] = await Promise.all([
        client.getBatch(batchId),
        client.getInstructors().catch(() => []),
        client.getOrganizationSettings().catch(() => null),
      ]);
      setBatch(b);
      setInstructors(instList);
      const nextTz = orgSettings?.timezone || orgTimezone;
      if (orgSettings?.currency) setOrgCurrency(orgSettings.currency);
      if (orgSettings?.timezone) {
        setOrgTimezone(orgSettings.timezone);
        setCalendarAnchorDate((prev) => prev || studioTodayUtcDate(orgSettings.timezone));
      }
      setSelectedInstructorId(b.instructorId ?? '');

      await loadCalendarSessions(b, nextTz, calendarViewMode, calendarAnchorDate);
    } catch (err: any) {
      setError(err.message || 'Failed to load batch workspace');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBatchData();
  }, [activeTenantId, batchId]);

  useEffect(() => {
    if (!batch) return;
    void loadCalendarSessions(batch, orgTimezone, calendarViewMode, calendarAnchorDate);
  }, [calendarViewMode, calendarAnchorDate, orgTimezone]);

  const handleAssignTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!batch) return;
    try {
      setSavingTeacher(true);
      setError(null);
      await client.updateBatch(batch.id, {
        instructorId: selectedInstructorId || null,
      });
      setActionSuccess(
        selectedInstructorId ? 'Default teacher updated for this batch.' : 'Default teacher cleared.'
      );
      setShowAssignTeacher(false);
      await loadBatchData();
    } catch (err: any) {
      setError(err.message || 'Failed to update default teacher');
    } finally {
      setSavingTeacher(false);
    }
  };

  const openAddPricingEditor = () => {
    setEditingPackage(null);
    setPkgLabel('Monthly Package');
    setPkgInterval('MONTHLY');
    setPkgDurationDays('30');
    setPkgPrice('');
    setPkgDiscountType('NONE');
    setPkgDiscountValue('0');
    setPricingError(null);
    setShowPricingEditor(true);
  };

  const openEditPricingEditor = (pkg: BatchPricingPackageDetails) => {
    setEditingPackage(pkg);
    setPkgLabel(pkg.label ?? '');
    setPkgInterval(pkg.intervalType);
    setPkgDurationDays(String(pkg.durationDays));
    setPkgPrice(String(pkg.price));
    setPkgDiscountType(pkg.discountType);
    setPkgDiscountValue(String(pkg.discountValue ?? 0));
    setPricingError(null);
    setShowPricingEditor(true);
  };

  const handleSavePricing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!batch || savingPricing) return;
    setPricingError(null);
    const price = Number(pkgPrice);
    const durationDays = Number(pkgDurationDays);
    const discountValue = pkgDiscountType === 'NONE' ? 0 : Number(pkgDiscountValue || 0);

    if (!Number.isInteger(durationDays) || durationDays < 1) {
      setPricingError('Duration days must be a positive whole number.');
      return;
    }
    if (pkgPrice === '' || !Number.isFinite(price) || price < 0) {
      setPricingError('Price must be 0 or greater.');
      return;
    }
    if (pkgDiscountType === 'PERCENT' && (discountValue < 0 || discountValue > 100)) {
      setPricingError('Percentage discount must be between 0 and 100.');
      return;
    }
    if (pkgDiscountType === 'FIXED' && (discountValue < 0 || discountValue > price)) {
      setPricingError('Fixed discount must be between 0 and package price.');
      return;
    }

    try {
      setSavingPricing(true);
      if (editingPackage) {
        await client.updateBatchPricingPackage(batch.id, editingPackage.id, {
          label: pkgLabel.trim() || null,
          intervalType: pkgInterval,
          durationDays,
          price,
          discountType: pkgDiscountType,
          discountValue,
          currency: orgCurrency,
        });
        setActionSuccess('Pricing package updated.');
      } else {
        await client.addBatchPricingPackage(batch.id, {
          label: pkgLabel.trim() || null,
          intervalType: pkgInterval,
          durationDays,
          price,
          discountType: pkgDiscountType,
          discountValue,
          currency: orgCurrency,
          isActive: true,
        });
        setActionSuccess('Pricing package added.');
      }
      setShowPricingEditor(false);
      await loadBatchData();
    } catch (err: any) {
      setPricingError(err.message || 'Failed to save pricing package');
    } finally {
      setSavingPricing(false);
    }
  };

  const handleTogglePackageActive = async (pkg: BatchPricingPackageDetails) => {
    if (!batch) return;
    try {
      setError(null);
      await client.updateBatchPricingPackage(batch.id, pkg.id, {
        isActive: !pkg.isActive,
      });
      setActionSuccess(
        !pkg.isActive
          ? `Activated "${pkg.label || PRICING_INTERVAL_LABELS[pkg.intervalType]}".`
          : `Deactivated "${pkg.label || PRICING_INTERVAL_LABELS[pkg.intervalType]}" (historical references preserved).`
      );
      await loadBatchData();
    } catch (err: any) {
      setError(err.message || 'Could not update package status');
    }
  };

  const executeStatusTransition = async (nextStatus: BatchStatusType) => {
    if (!batch) return;
    try {
      setUpdatingStatus(true);
      setError(null);
      await client.updateBatch(batch.id, { status: nextStatus });
      setPendingStatusAction(null);
      setActionSuccess(`Batch status updated to ${STATUS_LABELS[nextStatus]}.`);
      await loadBatchData();
    } catch (err: any) {
      setPendingStatusAction(null);
      setError(err.message || 'Failed to update batch status');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleConfirmArchive = async () => {
    if (!batch) return;
    try {
      setUpdatingStatus(true);
      setError(null);
      await client.archiveBatch(batch.id);
      setShowArchiveConfirm(false);
      setActionSuccess('Batch archived. Historical packages and sessions remain preserved.');
      await loadBatchData();
    } catch (err: any) {
      setError(err.message || 'Failed to archive batch');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleGenerateLegacySessions = async () => {
    if (!batch) return;
    try {
      setGenerating(true);
      setError(null);
      const targetDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      const result = await client.generateBatchSessions(batch.id, targetDate);
      setActionSuccess(result.message);
      await loadBatchData();
    } catch (err: any) {
      setError(err.message || 'Failed to generate sessions');
    } finally {
      setGenerating(false);
    }
  };

  if (loading && !batch) {
    return (
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="h-8 w-64 animate-pulse rounded-lg bg-stone-200 dark:bg-stone-800" />
        <div className="h-12 w-full animate-pulse rounded-lg bg-stone-100 dark:bg-stone-900" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2 h-64 animate-pulse rounded-xl bg-stone-100 dark:bg-stone-900" />
          <div className="h-64 animate-pulse rounded-xl bg-stone-100 dark:bg-stone-900" />
        </div>
      </div>
    );
  }

  if (!batch) {
    return (
      <div className="mx-auto max-w-4xl py-6 space-y-4">
        <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error || 'Batch not found'}</span>
        </div>
        <Link href="/classes">
          <Button variant="outline">
            <ArrowLeft className="mr-1.5 h-4 w-4" />
            Back to All Batches
          </Button>
        </Link>
      </div>
    );
  }

  const tabs: Array<{ id: WorkspaceTab; label: string; count?: number; Icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Overview', Icon: LayoutGrid },
    { id: 'calendar', label: 'Calendar', count: batch.category === 'YTTC' ? undefined : sessions.length, Icon: CalendarClock },
    { id: 'students', label: 'Students', Icon: Users },
    { id: 'fees', label: 'Fees', Icon: Wallet },
    { id: 'pricing', label: 'Pricing', count: batch.pricingPackages?.length ?? 0, Icon: Tag },
    { id: 'settings', label: 'Settings / Status', Icon: Settings },
  ];

  const pricingPackages = batch.pricingPackages ?? [];
  const activePricingCount = pricingPackages.filter((p) => p.isActive).length;
  const pricingPreview = computeEffectivePrice(pkgPrice, pkgDiscountType, pkgDiscountValue);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Workspace Header & Tab Bar */}
      <div className="space-y-4">
        <Link
          href="/classes"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-500 transition-colors hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to All Batches
        </Link>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100">
                {batch.name}
              </h1>
              <Badge variant={STATUS_BADGE_VARIANT[batch.status] ?? 'default'}>
                {STATUS_LABELS[batch.status] ?? batch.status}
              </Badge>
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                  CATEGORY_BADGE_CLASSES[batch.category]
                }`}
              >
                {formatBatchCategory(batch)}
              </span>
              <span
                className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${
                  MODE_BADGE_CLASSES[batch.deliveryMode]
                }`}
              >
                {MODE_LABELS[batch.deliveryMode] ?? batch.deliveryMode}
              </span>
              {batch.batchModelVersion === 1 && <Badge variant="outline">Legacy Batch</Badge>}
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-stone-500 dark:text-stone-400">
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5" />
                {batch.branchName || 'Unknown branch'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5" />
                {formatBatchDates(batch)}
              </span>
              <span
                className={`inline-flex items-center rounded-full px-2 py-0.5 font-semibold ${
                  batch.endDate
                    ? 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300'
                    : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                }`}
              >
                {batch.endDate ? 'Fixed duration' : batch.category === 'YTTC' ? 'Teacher training batch' : 'Regular class · monthly fees'}
              </span>
            </div>
          </div>

          {isEditable && (
            <div className="shrink-0">
              <Link href={`/classes/batches/${batch.id}/edit`}>
                <Button variant="outline">
                  <Pencil className="mr-1.5 h-3.5 w-3.5" />
                  Edit Batch
                </Button>
              </Link>
            </div>
          )}
        </div>

        {/* Workspace Tab Navigation */}
        <nav
          aria-label="Batch Workspace Tabs"
          role="tablist"
          className="flex items-center gap-1 overflow-x-auto border-b border-stone-200 dark:border-stone-800"
        >
          {tabs.map(({ id, label, count, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setActiveTab(id)}
                className={`inline-flex shrink-0 items-center gap-2 border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                  active
                    ? 'border-emerald-600 text-emerald-700 dark:border-emerald-400 dark:text-emerald-400'
                    : 'border-transparent text-stone-600 hover:border-stone-300 hover:text-stone-900 dark:text-stone-400 dark:hover:border-stone-700 dark:hover:text-stone-200'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{label}</span>
                {count !== undefined && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[11px] leading-none ${
                      active
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-400'
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {isEditable && batch.category === 'YTTC' && (batch.status === 'DRAFT' || (batch.status === 'PUBLISHED' && activeTab !== 'calendar')) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-100">
          <p>
            {batch.status === 'DRAFT'
              ? 'This YTTC batch is a draft. Publish it (no weekly schedule needed) to use it in a YTTC course.'
              : 'Next: assign this batch to its YTTC course. Skip this if it is already assigned.'}
          </p>
          {batch.status === 'DRAFT' ? (
            <Button size="sm" disabled={updatingStatus} onClick={() => executeStatusTransition('PUBLISHED')}>
              {updatingStatus ? 'Publishing…' : 'Publish Batch'}
            </Button>
          ) : (
            <Link href={`/yttc?batch=${batch.id}`}>
              <Button size="sm">Assign to YTTC course</Button>
            </Link>
          )}
        </div>
      )}

      {isArchived && (
        <div className="rounded-lg border border-stone-300 bg-stone-100 px-4 py-3 text-sm text-stone-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300">
          This batch is <strong>Archived</strong> and read-only. Historical pricing packages and session records remain preserved.
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {actionSuccess && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{actionSuccess}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionSuccess(null)}
            className="rounded p-1 hover:bg-emerald-100 dark:hover:bg-emerald-900/50"
            aria-label="Dismiss notification"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* TAB: OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          <div className="lg:col-span-8 space-y-6">
            <Card>
              <CardHeader className="pb-4">
                <CardTitle className="text-base">Batch Summary</CardTitle>
                <CardDescription>
                  Program classification, delivery mode, branch, and schedule date window.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5 text-sm">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wider text-stone-500 dark:text-stone-400">
                    Description
                  </p>
                  <p className="mt-1 text-stone-700 dark:text-stone-300">
                    {batch.description || 'No description provided.'}
                  </p>
                </div>

                <dl className="grid grid-cols-1 gap-4 border-t border-stone-100 pt-4 sm:grid-cols-2 dark:border-stone-800">
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wider text-stone-500 dark:text-stone-400">
                      Category
                    </dt>
                    <dd className="mt-1 font-medium text-stone-900 dark:text-stone-100">
                      {formatBatchCategory(batch)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wider text-stone-500 dark:text-stone-400">
                      Delivery Mode
                    </dt>
                    <dd className="mt-1 font-medium text-stone-900 dark:text-stone-100">
                      {MODE_LABELS[batch.deliveryMode] ?? batch.deliveryMode}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wider text-stone-500 dark:text-stone-400">
                      Branch
                    </dt>
                    <dd className="mt-1 font-medium text-stone-900 dark:text-stone-100">
                      {batch.branchName || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wider text-stone-500 dark:text-stone-400">
                      Cohort Dates
                    </dt>
                    <dd className="mt-1 font-medium text-stone-900 dark:text-stone-100">
                      {formatBatchDates(batch)}
                    </dd>
                  </div>
                  {batch.meetingUrl && (
                    <div className="sm:col-span-2">
                      <dt className="text-xs font-medium uppercase tracking-wider text-stone-500 dark:text-stone-400">
                        Meeting Link
                      </dt>
                      <dd className="mt-1">
                        <a
                          href={batch.meetingUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-emerald-700 hover:underline dark:text-emerald-400 break-all"
                        >
                          {batch.meetingUrl}
                          <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                        </a>
                      </dd>
                    </div>
                  )}
                  {batch.classTypeName && (
                    <div>
                      <dt className="text-xs font-medium uppercase tracking-wider text-stone-500 dark:text-stone-400">
                        Legacy Class Type
                      </dt>
                      <dd className="mt-1 font-medium text-stone-900 dark:text-stone-100">
                        {batch.classTypeName}
                      </dd>
                    </div>
                  )}
                  {batch.roomName && (
                    <div>
                      <dt className="text-xs font-medium uppercase tracking-wider text-stone-500 dark:text-stone-400">
                        Legacy Room
                      </dt>
                      <dd className="mt-1 font-medium text-stone-900 dark:text-stone-100">
                        {batch.roomName}
                      </dd>
                    </div>
                  )}
                </dl>
              </CardContent>
            </Card>

            {/* Pricing Summary Card */}
            <Card>
              <CardHeader className="pb-3 flex flex-row items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base">Pricing Summary</CardTitle>
                  <CardDescription>
                    {activePricingCount > 0
                      ? `${activePricingCount} active package${activePricingCount > 1 ? 's' : ''} configured for this batch.`
                      : 'No active pricing packages configured yet.'}
                  </CardDescription>
                </div>
                <Button size="sm" variant="outline" onClick={() => setActiveTab('pricing')}>
                  Manage Pricing
                </Button>
              </CardHeader>
              {pricingPackages.length > 0 && (
                <CardContent className="pt-0">
                  <div className="divide-y divide-stone-100 border-t border-stone-100 dark:divide-stone-800 dark:border-stone-800">
                    {pricingPackages.map((pkg) => (
                      <div
                        key={pkg.id}
                        className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-stone-900 dark:text-stone-100">
                            {pkg.label || PRICING_INTERVAL_LABELS[pkg.intervalType]}
                          </span>
                          <span className="text-xs text-stone-500 dark:text-stone-400">
                            {pkg.durationDays} days
                          </span>
                          {!pkg.isActive && <Badge variant="outline">Inactive</Badge>}
                        </div>
                        <div className="flex items-baseline gap-2">
                          <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                            {formatCurrencyAmount(pkg.effectivePrice, pkg.currency)}
                          </span>
                          {pkg.discountType !== 'NONE' && pkg.discountValue > 0 && (
                            <span className="text-xs line-through text-stone-400">
                              {formatCurrencyAmount(pkg.price, pkg.currency)}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              )}
            </Card>
          </div>

          <div className="lg:col-span-4 space-y-4">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <UserCheck className="h-4 w-4 text-stone-500" />
                  Default Teacher
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <p className="font-medium text-stone-900 dark:text-stone-100">
                  {batch.instructorName || 'Not assigned yet'}
                </p>
                {!batch.instructorName && (
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    Optional during Draft setup. Assign a teacher when ready.
                  </p>
                )}
                {isEditable && (
                  <Button size="sm" variant="outline" onClick={() => setShowAssignTeacher(true)}>
                    {batch.instructorId ? 'Change Teacher' : 'Assign Teacher'}
                  </Button>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <Layers className="h-4 w-4 text-stone-500" />
                  Default Studio V3 Sequence
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                {batch.defaultSequenceVersion ? (
                  <div>
                    <p className="font-medium text-stone-900 dark:text-stone-100">
                      {batch.defaultSequenceVersion.sequence.title} · v{batch.defaultSequenceVersion.versionNumber}
                    </p>
                    <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">
                      Estimated duration: {Math.round(batch.defaultSequenceVersion.totalEstimatedDurationSecs / 60)} min
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    No default sequence assigned (optional).
                  </p>
                )}
                {isEditable && (
                  <Button size="sm" variant="outline" onClick={() => setShowSequenceAssignment(true)}>
                    {batch.defaultSequenceVersion ? 'Change / Remove Sequence' : 'Assign Sequence'}
                  </Button>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* TAB: UNIFIED CALENDAR (Weekly Routine + Dated Classes) */}
      {activeTab === 'calendar' && batch.category === 'YTTC' && (
        <YttcBatchCalendar
          batchId={batch.id}
          timezone={orgTimezone}
          viewMode={calendarViewMode}
          anchorDate={calendarAnchorDate}
          canEdit={isEditable}
          onViewModeChange={setCalendarViewMode}
          onAnchorDateChange={setCalendarAnchorDate}
        />
      )}
      {activeTab === 'calendar' && batch.category !== 'YTTC' && (
        <div className="space-y-4">
          {/* Unified Calendar Control & Routine Summary Strip */}
          <Card>
            <CardContent className="p-4">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                      Batch Calendar &amp; Weekly Routine
                    </h2>
                    {batch.batchModelVersion >= 2 ? (
                      <Badge variant={(batch.weeklySlots ?? []).some((s) => s.isActive) ? 'success' : 'outline'}>
                        {(batch.weeklySlots ?? []).filter((s) => s.isActive).length} Active Weekly{' '}
                        {(batch.weeklySlots ?? []).filter((s) => s.isActive).length === 1 ? 'Slot' : 'Slots'}
                      </Badge>
                    ) : (
                      <Badge variant="outline">Legacy Schedule</Badge>
                    )}
                  </div>
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    {batch.batchModelVersion >= 2
                      ? batch.status === 'DRAFT'
                        ? 'Add recurring classes in Manage Weekly Routine, then publish this batch to generate 30 days of dated classes.'
                        : 'Click any class in the calendar to edit this occurrence, update future recurring classes, cancel with a reason, or schedule a makeup.'
                      : 'Click any class to inspect details or cancel an occurrence.'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Button
                    size="sm"
                    variant={showRoutinePanel ? 'primary' : 'outline'}
                    onClick={() => setShowRoutinePanel((prev) => !prev)}
                  >
                    <CalendarClock className="mr-1.5 h-3.5 w-3.5" />
                    {showRoutinePanel ? 'Hide Weekly Routine' : 'Manage Weekly Routine'}
                  </Button>

                  {isEditable && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setMakeupOriginalSessionId(undefined);
                        setShowMakeupModal(true);
                      }}
                    >
                      <Plus className="mr-1.5 h-3.5 w-3.5" />
                      Schedule Makeup Class
                    </Button>
                  )}

                  {isEditable &&
                    ((batch.batchModelVersion >= 2 && batch.status === 'PUBLISHED') ||
                      (batch.batchModelVersion === 1 && batch.status === 'ACTIVE')) && (
                      <Button size="sm" variant="outline" onClick={handleGenerateLegacySessions} disabled={generating}>
                        {generating ? 'Generating…' : 'Generate Next 30 Days'}
                      </Button>
                    )}

                  {batch.batchModelVersion >= 2 &&
                    batch.status === 'DRAFT' &&
                    isEditable &&
                    (batch.weeklySlots ?? []).some((s) => s.isActive) &&
                    (batch.weeklySlots ?? []).filter((s) => s.isActive).every((s) => Boolean(s.effectiveInstructorId)) && (
                      <Button
                        size="sm"
                        disabled={updatingStatus}
                        onClick={() => executeStatusTransition('PUBLISHED')}
                      >
                        <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                        {updatingStatus ? 'Publishing…' : 'Publish Batch'}
                      </Button>
                    )}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Integrated Recurring Weekly Routine Panel */}
          {showRoutinePanel && (
            batch.batchModelVersion >= 2 ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/20 p-4 dark:border-emerald-900/50 dark:bg-emerald-950/10">
                <BatchWeeklyPlanner
                  batch={batch}
                  instructors={instructors}
                  isEditable={isEditable}
                  publishing={updatingStatus}
                  onPublishRequested={() => executeStatusTransition('PUBLISHED')}
                  onChanged={async (msg) => {
                    setActionSuccess(msg);
                    await loadBatchData();
                  }}
                />
              </div>
            ) : (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Legacy Weekly Schedule (Read-Only)</CardTitle>
                </CardHeader>
                <CardContent>
                  <dl className="grid grid-cols-1 gap-4 rounded-lg border border-stone-200 p-4 text-sm sm:grid-cols-3 dark:border-stone-800">
                    <div>
                      <dt className="text-xs font-medium uppercase tracking-wider text-stone-500">Days</dt>
                      <dd className="mt-1 font-medium text-stone-900 dark:text-stone-100">
                        {batch.daysOfWeek.length > 0
                          ? batch.daysOfWeek.map((d) => DAYS_OF_WEEK[d]).join(', ')
                          : 'None configured'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium uppercase tracking-wider text-stone-500">Time</dt>
                      <dd className="mt-1 font-medium text-stone-900 dark:text-stone-100">
                        {batch.startTime && batch.endTime ? `${batch.startTime} – ${batch.endTime}` : 'Not set'}
                      </dd>
                    </div>
                    {batch.roomName && (
                      <div>
                        <dt className="text-xs font-medium uppercase tracking-wider text-stone-500">Room</dt>
                        <dd className="mt-1 font-medium text-stone-900 dark:text-stone-100">{batch.roomName}</dd>
                      </div>
                    )}
                  </dl>
                </CardContent>
              </Card>
            )
          )}

          {/* Unified Week / Month Calendar */}
          <StudioCalendarGrid
            sessions={sessions}
            timezone={orgTimezone}
            viewMode={calendarViewMode}
            anchorDate={calendarAnchorDate}
            loading={calendarSessionsLoading}
            showBatchName={false}
            emptyTitle={
              batch.batchModelVersion >= 2 && batch.status !== 'PUBLISHED'
                ? 'No classes generated yet'
                : 'No classes in this date range'
            }
            emptyDescription={
              batch.batchModelVersion >= 2 && batch.status !== 'PUBLISHED'
                ? 'Open Manage Weekly Routine to configure recurring slots, then publish the batch to populate dated classes.'
                : 'Navigate to another week or month, or click Schedule Makeup Class.'
            }
            onViewModeChange={setCalendarViewMode}
            onAnchorDateChange={setCalendarAnchorDate}
            onSelectSession={(s) => setSelectedSession(s)}
            onAddClassForDate={
              canManage
                ? (dateKey) => {
                    setMakeupOriginalSessionId(undefined);
                    setAddClassDate(dateKey);
                    setSessionModalMode('ADD_CLASS');
                    setShowMakeupModal(true);
                  }
                : undefined
            }
            headerRight={
              <Link href="/classes/schedule">
                <Button size="sm" variant="outline">
                  Global Studio Calendar
                </Button>
              </Link>
            }
          />
        </div>
      )}

      {/* TAB: STUDENTS */}
      {activeTab === 'students' && (
        <BatchStudentsTab
          batch={batch}
          canManage={isEditable}
          onChanged={async (msg) => {
            setActionSuccess(msg);
          }}
        />
      )}

      {/* TAB: FEES */}
      {activeTab === 'fees' && (
        <BatchFeesTab
          batch={batch}
          canRecord={activeRole === 'OWNER' || activeRole === 'MANAGER' || activeRole === 'RECEPTIONIST' || activeRole === 'ACCOUNTANT'}
        />
      )}

      {/* TAB: PRICING */}
      {activeTab === 'pricing' && (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base">Batch Pricing Packages ({orgCurrency})</CardTitle>
              <CardDescription>
                Packages belong directly to this batch. Deactivating a package preserves all historical records.
              </CardDescription>
            </div>
            {isEditable && !showPricingEditor && (
              <Button size="sm" onClick={openAddPricingEditor}>
                <Plus className="mr-1.5 h-3.5 w-3.5" />
                Add Pricing Package
              </Button>
            )}
          </CardHeader>
          <CardContent className="space-y-5">
            {/* Inline Add/Edit Pricing Form */}
            {showPricingEditor && isEditable && (
              <form
                onSubmit={handleSavePricing}
                className="rounded-lg border border-emerald-200 bg-emerald-50/30 p-4 space-y-4 dark:border-emerald-900/60 dark:bg-emerald-950/20"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                    {editingPackage ? `Edit Package · ${editingPackage.label || PRICING_INTERVAL_LABELS[editingPackage.intervalType]}` : 'New Pricing Package'}
                  </h3>
                  <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                    Effective Price: {formatCurrencyAmount(pricingPreview, orgCurrency)}
                  </span>
                </div>

                {pricingError && (
                  <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
                    {pricingError}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  <div className="lg:col-span-2">
                    <label className="mb-1 block text-xs font-medium text-stone-700 dark:text-stone-300">
                      Label
                    </label>
                    <input
                      type="text"
                      value={pkgLabel}
                      onChange={(e) => setPkgLabel(e.target.value)}
                      placeholder="e.g., Monthly Membership"
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700 dark:text-stone-300">
                      Interval
                    </label>
                    <select
                      value={pkgInterval}
                      onChange={(e) => {
                        const next = e.target.value as BatchPricingIntervalType;
                        setPkgInterval(next);
                        if (next !== 'CUSTOM') setPkgDurationDays(DEFAULT_PRICING_DURATIONS[next]);
                      }}
                      className={INPUT_CLASS}
                    >
                      <option value="MONTHLY">Monthly (30d)</option>
                      <option value="THREE_MONTH">3 Months (90d)</option>
                      <option value="YEARLY">Yearly (365d)</option>
                      <option value="CUSTOM">Custom Duration</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700 dark:text-stone-300">
                      Duration (Days)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={3650}
                      disabled={pkgInterval !== 'CUSTOM'}
                      value={pkgDurationDays}
                      onChange={(e) => setPkgDurationDays(e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700 dark:text-stone-300">
                      Price ({orgCurrency}) *
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      required
                      value={pkgPrice}
                      onChange={(e) => setPkgPrice(e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700 dark:text-stone-300">
                      Discount Type
                    </label>
                    <select
                      value={pkgDiscountType}
                      onChange={(e) => {
                        const next = e.target.value as BatchDiscountTypeValue;
                        setPkgDiscountType(next);
                        if (next === 'NONE') setPkgDiscountValue('0');
                      }}
                      className={INPUT_CLASS}
                    >
                      <option value="NONE">No Discount</option>
                      <option value="PERCENT">Percentage (%)</option>
                      <option value="FIXED">Fixed ({orgCurrency})</option>
                    </select>
                  </div>
                  {pkgDiscountType !== 'NONE' && (
                    <div>
                      <label className="mb-1 block text-xs font-medium text-stone-700 dark:text-stone-300">
                        Discount Value
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={pkgDiscountType === 'PERCENT' ? 100 : undefined}
                        step="0.01"
                        value={pkgDiscountValue}
                        onChange={(e) => setPkgDiscountValue(e.target.value)}
                        className={INPUT_CLASS}
                      />
                    </div>
                  )}
                </div>

                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setShowPricingEditor(false)}
                    disabled={savingPricing}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" disabled={savingPricing}>
                    {savingPricing ? 'Saving…' : 'Save Package'}
                  </Button>
                </div>
              </form>
            )}

            {pricingPackages.length === 0 ? (
              <div className="rounded-lg border border-dashed border-stone-300 p-8 text-center text-sm text-stone-500 dark:border-stone-700 dark:text-stone-400">
                No pricing packages configured for this batch yet.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-stone-200 dark:border-stone-800">
                <table className="w-full text-left text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-stone-200 bg-stone-50/80 text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:border-stone-800 dark:bg-stone-900/60 dark:text-stone-400">
                      <th className="py-2.5 pl-4 pr-3">Package</th>
                      <th className="py-2.5 px-3">Duration</th>
                      <th className="py-2.5 px-3">Base Price</th>
                      <th className="py-2.5 px-3">Discount</th>
                      <th className="py-2.5 px-3">Final Price</th>
                      <th className="py-2.5 px-3">Status</th>
                      {isEditable && <th className="py-2.5 pl-3 pr-4 text-right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                    {pricingPackages.map((pkg) => (
                      <tr key={pkg.id} className={pkg.isActive ? '' : 'opacity-65 bg-stone-50/50 dark:bg-stone-900/30'}>
                        <td className="py-3 pl-4 pr-3 font-medium text-stone-900 dark:text-stone-100">
                          {pkg.label || PRICING_INTERVAL_LABELS[pkg.intervalType]}
                        </td>
                        <td className="py-3 px-3 text-stone-600 dark:text-stone-400 whitespace-nowrap">
                          {PRICING_INTERVAL_LABELS[pkg.intervalType]} · {pkg.durationDays} days
                        </td>
                        <td className="py-3 px-3 text-stone-700 dark:text-stone-300 whitespace-nowrap">
                          {formatCurrencyAmount(pkg.price, pkg.currency)}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          {pkg.discountType !== 'NONE' && pkg.discountValue > 0 ? (
                            <Badge variant="outline">
                              {pkg.discountType === 'PERCENT'
                                ? `${pkg.discountValue}% off`
                                : `${formatCurrencyAmount(pkg.discountValue, pkg.currency)} off`}
                            </Badge>
                          ) : (
                            <span className="text-xs text-stone-400">None</span>
                          )}
                        </td>
                        <td className="py-3 px-3 font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                          {formatCurrencyAmount(pkg.effectivePrice, pkg.currency)}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <Badge variant={pkg.isActive ? 'success' : 'outline'}>
                            {pkg.isActive ? 'Active' : 'Inactive'}
                          </Badge>
                        </td>
                        {isEditable && (
                          <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => openEditPricingEditor(pkg)}
                              >
                                Edit
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleTogglePackageActive(pkg)}
                              >
                                {pkg.isActive ? 'Deactivate' : 'Activate'}
                              </Button>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* TAB: SETTINGS / STATUS */}
      {activeTab === 'settings' && (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Lifecycle Status</CardTitle>
              <CardDescription>
                Manage operational lifecycle state (`DRAFT`, `PUBLISHED`, `PAUSED`, `COMPLETED`, `ARCHIVED`).
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div className="flex items-center gap-2">
                <span className="text-stone-500 dark:text-stone-400">Current status:</span>
                <Badge variant={STATUS_BADGE_VARIANT[batch.status] ?? 'default'}>
                  {STATUS_LABELS[batch.status] ?? batch.status}
                </Badge>
              </div>

              {batch.batchModelVersion >= 2 && batch.status === 'DRAFT' && batch.category !== 'YTTC' && (
                <div className="rounded-lg border border-stone-200 bg-stone-50 p-3.5 text-xs text-stone-700 dark:border-stone-800 dark:bg-stone-900/50 dark:text-stone-300 space-y-1.5">
                  <p className="font-semibold text-stone-900 dark:text-stone-100">Publish Readiness</p>
                  <p>
                    • Active weekly slots:{' '}
                    <strong>{(batch.weeklySlots ?? []).filter((s) => s.isActive).length}</strong>{' '}
                    {(batch.weeklySlots ?? []).some((s) => s.isActive)
                      ? '✓'
                      : '(Add at least 1 in Calendar → Manage Weekly Routine)'}
                  </p>
                  <p>
                    • Teacher assigned on all active slots:{' '}
                    {(batch.weeklySlots ?? []).some((s) => s.isActive) &&
                    (batch.weeklySlots ?? [])
                      .filter((s) => s.isActive)
                      .every((s) => Boolean(s.effectiveInstructorId))
                      ? 'Ready ✓'
                      : 'Assign a Batch default or per-slot teacher'}
                  </p>
                  <p className="text-stone-500">Publishing automatically generates upcoming 30-day class sessions.</p>
                </div>
              )}

              {isEditable && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {batch.status === 'DRAFT' && (
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={updatingStatus}
                      onClick={() => executeStatusTransition('PUBLISHED')}
                    >
                      Publish Batch
                    </Button>
                  )}
                  {(batch.status === 'PUBLISHED' || batch.status === 'ACTIVE') && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={updatingStatus}
                        onClick={() =>
                          setPendingStatusAction({
                            nextStatus: 'PAUSED',
                            title: 'Pause Batch?',
                            description: `Pausing "${batch.name}" temporarily marks it inactive until resumed.`,
                            confirmLabel: 'Confirm Pause',
                          })
                        }
                      >
                        Pause Batch
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={updatingStatus}
                        onClick={() =>
                          setPendingStatusAction({
                            nextStatus: 'COMPLETED',
                            title: 'Mark Batch Completed?',
                            description: `Completing "${batch.name}" marks the cohort finished.`,
                            confirmLabel: 'Mark Completed',
                          })
                        }
                      >
                        Mark Completed
                      </Button>
                    </>
                  )}
                  {batch.status === 'PAUSED' && (
                    <>
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={updatingStatus}
                        onClick={() =>
                          executeStatusTransition(batch.batchModelVersion === 1 ? 'ACTIVE' : 'PUBLISHED')
                        }
                      >
                        Resume Batch
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={updatingStatus}
                        onClick={() =>
                          setPendingStatusAction({
                            nextStatus: 'COMPLETED',
                            title: 'Mark Batch Completed?',
                            description: `Completing "${batch.name}" marks the cohort finished.`,
                            confirmLabel: 'Mark Completed',
                          })
                        }
                      >
                        Mark Completed
                      </Button>
                    </>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Archive Batch</CardTitle>
              <CardDescription>
                Retire this batch permanently from operational lists while preserving history.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <p className="text-stone-600 dark:text-stone-400">
                Archived batches become read-only for reporting and audit trails, and any future scheduled sessions are cancelled automatically.
              </p>
              {isEditable && (
                <Button
                  variant="danger"
                  disabled={updatingStatus}
                  onClick={() => setShowArchiveConfirm(true)}
                >
                  Archive Batch
                </Button>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Assign Teacher Modal */}
      {showAssignTeacher && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Default Teacher"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <form
            onSubmit={handleAssignTeacher}
            className="w-full max-w-md rounded-xl border border-stone-200 bg-white p-6 shadow-xl dark:border-stone-800 dark:bg-stone-950 space-y-4"
          >
            <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
              Default Teacher
            </h2>
            <div>
              <label className="mb-1.5 block text-sm font-medium text-stone-700 dark:text-stone-300">
                Select Teacher
              </label>
              <select
                value={selectedInstructorId}
                onChange={(e) => setSelectedInstructorId(e.target.value)}
                className={INPUT_CLASS}
              >
                <option value="">Unassigned (optional in Draft)</option>
                {instructors.map((inst) => (
                  <option key={inst.id} value={inst.id}>
                    {inst.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setShowAssignTeacher(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingTeacher}>
                {savingTeacher ? 'Saving…' : 'Save Teacher'}
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Sequence Assignment Modal */}
      {showSequenceAssignment && (
        <SequenceBatchAssignment
          batchId={batch.id}
          onClose={() => setShowSequenceAssignment(false)}
          onAssigned={() => {
            setShowSequenceAssignment(false);
            loadBatchData();
          }}
        />
      )}

      {/* Consequential Status Change Confirmation Modal */}
      {pendingStatusAction && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={pendingStatusAction.title}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-stone-200 bg-white p-6 shadow-xl dark:border-stone-800 dark:bg-stone-950 space-y-4">
            <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
              {pendingStatusAction.title}
            </h2>
            <p className="text-sm text-stone-600 dark:text-stone-400">
              {pendingStatusAction.description}
            </p>
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => setPendingStatusAction(null)}
                disabled={updatingStatus}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                onClick={() => executeStatusTransition(pendingStatusAction.nextStatus)}
                disabled={updatingStatus}
              >
                {updatingStatus ? 'Updating…' : pendingStatusAction.confirmLabel}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Archive Confirmation Modal */}
      {showArchiveConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Archive Batch"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-stone-200 bg-white p-6 shadow-xl dark:border-stone-800 dark:bg-stone-950 space-y-4">
            <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
              Archive Batch?
            </h2>
            <p className="text-sm text-stone-600 dark:text-stone-400">
              Archiving <strong>{batch.name}</strong> cancels future scheduled sessions and makes the batch read-only while preserving historical pricing and session records.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setShowArchiveConfirm(false)} disabled={updatingStatus}>
                Cancel
              </Button>
              <Button variant="danger" onClick={handleConfirmArchive} disabled={updatingStatus}>
                {updatingStatus ? 'Archiving…' : 'Confirm Archive'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Class Session Detail Drawer (Edit Only This Class / This & Future Classes / Cancel Class) */}
      <ClassSessionDetailDrawer
        session={selectedSession}
        batch={batch}
        instructors={instructors}
        timezone={orgTimezone}
        canManageSession={isEditable}
        canManageRecurring={isEditable}
        onClose={() => setSelectedSession(null)}
        onUpdated={async (msg) => {
          setSelectedSession(null);
          setActionSuccess(msg);
          await loadBatchData();
        }}
        onScheduleMakeup={(cancelledSession) => {
          setMakeupOriginalSessionId(cancelledSession.id);
          setShowMakeupModal(true);
        }}
      />

      {/* Add Class / Makeup Session Modal */}
      <MakeupSessionModal
        open={showMakeupModal}
        mode={sessionModalMode}
        defaultDate={addClassDate}
        batches={[batch]}
        fixedBatchId={batch.id}
        defaultOriginalSessionId={makeupOriginalSessionId}
        cancelledSessions={sessions.filter((s) => s.status === 'CANCELLED')}
        instructors={instructors}
        timezone={orgTimezone}
        onClose={() => {
          setShowMakeupModal(false);
          setMakeupOriginalSessionId(undefined);
          setAddClassDate(undefined);
          setSessionModalMode('MAKEUP');
        }}
        onCreated={async () => {
          const wasAdd = sessionModalMode === 'ADD_CLASS';
          setShowMakeupModal(false);
          setMakeupOriginalSessionId(undefined);
          setAddClassDate(undefined);
          setSessionModalMode('MAKEUP');
          setActionSuccess(wasAdd ? 'One-off class added to calendar.' : 'Makeup session created.');
          await loadBatchData();
        }}
      />
    </div>
  );
}
