'use client';

import React, { useEffect, useState } from 'react';
import { useLeoRefresh } from '@/lib/leo/use-leo-refresh';
import Link from 'next/link';
import { useAuth } from '../../context/auth-context';
import { getApiClient } from '@yogaos/api-client';
import {
  Card,
  CardContent,
  Button,
  Badge,
} from '@yogaos/ui';
import {
  Plus,
  Search,
  Calendar,
  Eye,
  Pencil,
  Archive,
  X,
  AlertCircle,
  BookOpen,
} from 'lucide-react';
import type {
  BatchCategoryType,
  BatchDetails,
  BatchStatusType,
  BranchDetails,
  DeliveryModeType,
} from '@yogaos/contracts';
import {
  CATEGORY_BADGE_CLASSES,
  MODE_BADGE_CLASSES,
  MODE_LABELS,
  STATUS_BADGE_VARIANT,
  STATUS_LABELS,
  formatBatchCategory,
  formatCurrencyAmount,
  formatDateShort,
} from '../../lib/batch-display';

const CONTROL_CLASS =
  'h-9 w-full rounded-lg border border-stone-300 bg-white px-3 text-sm text-stone-900 placeholder:text-stone-400 transition-colors focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 dark:placeholder:text-stone-500';

function formatPricingSummary(batch: BatchDetails): { primary: string; secondary?: string } | null {
  const active = (batch.pricingPackages ?? []).filter((p) => p.isActive);
  if (active.length === 0) return null;
  const lowest = [...active].sort((a, b) => a.effectivePrice - b.effectivePrice)[0];
  return {
    primary: formatCurrencyAmount(lowest.effectivePrice, lowest.currency),
    secondary: active.length === 1 ? '1 active plan' : `${active.length} active plans`,
  };
}

export default function ClassesAndBatchesPage() {
  const { activeTenantId, activeRole, token } = useAuth();

  const [batches, setBatches] = useState<BatchDetails[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [selectedBranch, setSelectedBranch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'' | BatchCategoryType>('');
  const [selectedMode, setSelectedMode] = useState<'' | DeliveryModeType>('');
  const [selectedStatus, setSelectedStatus] = useState<'' | BatchStatusType>('');

  // Lookup data
  const [branches, setBranches] = useState<BranchDetails[]>([]);

  // Archive confirmation modal state
  const [archiveTarget, setArchiveTarget] = useState<BatchDetails | null>(null);
  const [archiving, setArchiving] = useState(false);

  const client = getApiClient();
  if (token) client.setAuthToken(token);
  if (activeTenantId) client.setTenantId(activeTenantId);

  const canManage = activeRole === 'OWNER' || activeRole === 'MANAGER';
  const hasActiveFilters = Boolean(
    search.trim() || selectedBranch || selectedCategory || selectedMode || selectedStatus
  );

  // Reload when Leo changes data (a confirmed card), so this screen shows it.
  useLeoRefresh(() => loadBatches());

  const loadBatches = async () => {
    if (!activeTenantId) return;
    try {
      setLoading(true);
      setError(null);
      const res = await client.getBatches({
        search: search.trim() || undefined,
        branchId: selectedBranch || undefined,
        category: selectedCategory || undefined,
        deliveryMode: selectedMode || undefined,
        status: selectedStatus || undefined,
        limit: 100,
      });
      setBatches(res.batches);
      setTotal(res.total);
    } catch (err: any) {
      setError(err.message || 'Failed to load batches');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!activeTenantId) return;
    let cancelled = false;
    client
      .getBranches()
      .then((brList) => {
        if (!cancelled) setBranches(brList);
      })
      .catch(() => {
        if (!cancelled) setBranches([]);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTenantId]);

  useEffect(() => {
    const delay = search ? 280 : 0;
    const timer = window.setTimeout(() => {
      void loadBatches();
    }, delay);
    return () => window.clearTimeout(timer);
  }, [activeTenantId, search, selectedBranch, selectedCategory, selectedMode, selectedStatus]);

  const clearFilters = () => {
    setSearch('');
    setSelectedBranch('');
    setSelectedCategory('');
    setSelectedMode('');
    setSelectedStatus('');
  };

  const handleConfirmArchive = async () => {
    if (!archiveTarget) return;
    try {
      setArchiving(true);
      setError(null);
      await client.archiveBatch(archiveTarget.id);
      setActionSuccess(`Batch "${archiveTarget.name}" has been archived.`);
      setArchiveTarget(null);
      await loadBatches();
    } catch (err: any) {
      setError(err.message || 'Failed to archive batch');
    } finally {
      setArchiving(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-stone-200 pb-5 dark:border-stone-800 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100">
            All Batches
          </h1>
          <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
            Manage cohorts, categories, delivery modes, teacher defaults, and batch pricing packages.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Link href="/classes/schedule">
            <Button variant="outline" size="md">
              <Calendar className="mr-1.5 h-4 w-4" />
              Schedule
            </Button>
          </Link>
          {canManage &&
            (branches.length === 0 ? (
              <Button disabled title="Create a branch in Settings first">
                <Plus className="mr-1.5 h-4 w-4" />
                Create Batch
              </Button>
            ) : (
              <Link href="/classes/new">
                <Button>
                  <Plus className="mr-1.5 h-4 w-4" />
                  Create Batch
                </Button>
              </Link>
            ))}
        </div>
      </div>

      {branches.length === 0 && !loading && canManage && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
          Create a studio branch in{' '}
          <Link href="/settings" className="font-medium underline">
            Studio Settings
          </Link>{' '}
          before creating your first batch.
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          <Button size="sm" variant="outline" onClick={() => loadBatches()}>
            Retry
          </Button>
        </div>
      )}

      {actionSuccess && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300"
        >
          <span>{actionSuccess}</span>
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

      {/* Compact Filter Bar */}
      <Card>
        <CardContent className="p-3.5 space-y-3">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-12">
            <div className="relative sm:col-span-2 lg:col-span-4">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
              <input
                type="text"
                aria-label="Search batches"
                placeholder="Search batch name or custom label…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className={`${CONTROL_CLASS} pl-9`}
              />
            </div>

            <div className="lg:col-span-2">
              <select
                aria-label="Filter by Branch"
                value={selectedBranch}
                onChange={(e) => setSelectedBranch(e.target.value)}
                className={CONTROL_CLASS}
              >
                <option value="">All Branches</option>
                {branches.map((br) => (
                  <option key={br.id} value={br.id}>
                    {br.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-2">
              <select
                aria-label="Filter by Category"
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value as '' | BatchCategoryType)}
                className={CONTROL_CLASS}
              >
                <option value="">All Categories</option>
                <option value="YTTC">YTTC</option>
                <option value="PRACTICING">Practicing</option>
                <option value="THERAPY">Therapy</option>
                <option value="OTHER">Other</option>
              </select>
            </div>

            <div className="lg:col-span-2">
              <select
                aria-label="Filter by Delivery Mode"
                value={selectedMode}
                onChange={(e) => setSelectedMode(e.target.value as '' | DeliveryModeType)}
                className={CONTROL_CLASS}
              >
                <option value="">All Modes</option>
                <option value="OFFLINE">In-Studio (Offline)</option>
                <option value="ONLINE">Online</option>
                <option value="HYBRID">Hybrid</option>
              </select>
            </div>

            <div className="lg:col-span-2">
              <select
                aria-label="Filter by Status"
                value={selectedStatus}
                onChange={(e) => setSelectedStatus(e.target.value as '' | BatchStatusType)}
                className={CONTROL_CLASS}
              >
                <option value="">Active &amp; Drafts</option>
                <option value="DRAFT">Draft</option>
                <option value="PUBLISHED">Published</option>
                <option value="ACTIVE">Active (Legacy)</option>
                <option value="PAUSED">Paused</option>
                <option value="COMPLETED">Completed</option>
                <option value="ARCHIVED">Archived</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-2.5 text-xs text-stone-500 dark:border-stone-800 dark:text-stone-400">
            <span>
              {loading
                ? 'Loading batches…'
                : `${total} ${total === 1 ? 'batch' : 'batches'} ${hasActiveFilters ? 'matching filters' : 'total'}`}
            </span>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="font-medium text-emerald-700 hover:underline dark:text-emerald-400"
              >
                Clear filters
              </button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Loading State */}
      {loading ? (
        <Card>
          <CardContent className="p-0 divide-y divide-stone-100 dark:divide-stone-800">
            {[1, 2, 3, 4].map((row) => (
              <div key={row} className="flex items-center justify-between gap-4 px-5 py-4">
                <div className="space-y-2 flex-1">
                  <div className="h-4 w-48 animate-pulse rounded bg-stone-200 dark:bg-stone-800" />
                  <div className="h-3 w-72 animate-pulse rounded bg-stone-100 dark:bg-stone-900" />
                </div>
                <div className="h-8 w-28 animate-pulse rounded bg-stone-100 dark:bg-stone-900" />
              </div>
            ))}
          </CardContent>
        </Card>
      ) : batches.length === 0 ? (
        /* Empty State */
        <Card>
          <CardContent className="py-12 px-6 text-center space-y-3">
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full border border-stone-200 bg-stone-50 text-stone-500 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-400">
              <BookOpen className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                {hasActiveFilters ? 'No batches match your filters' : 'No batches created yet'}
              </p>
              <p className="mx-auto max-w-md text-xs text-stone-500 dark:text-stone-400">
                {hasActiveFilters
                  ? 'Try clearing one or more filters to view all available batches.'
                  : 'Create a batch directly inside any branch without creating a class type or room first.'}
              </p>
            </div>
            <div className="pt-1 flex justify-center gap-2">
              {hasActiveFilters ? (
                <Button size="sm" variant="outline" onClick={clearFilters}>
                  Clear Filters
                </Button>
              ) : (
                canManage &&
                branches.length > 0 && (
                  <Link href="/classes/new">
                    <Button size="sm">
                      <Plus className="mr-1.5 h-3.5 w-3.5" />
                      Create Batch
                    </Button>
                  </Link>
                )
              )}
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Desktop / Tablet Dense SaaS Table */}
          <Card className="hidden md:block overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50/80 text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:border-stone-800 dark:bg-stone-900/60 dark:text-stone-400">
                    <th className="py-3 pl-5 pr-3">Batch</th>
                    <th className="py-3 px-3">Category</th>
                    <th className="py-3 px-3">Branch &amp; Dates</th>
                    <th className="py-3 px-3">Mode</th>
                    <th className="py-3 px-3">Teacher</th>
                    <th className="py-3 px-3">Pricing</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 pl-3 pr-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 text-sm dark:divide-stone-800">
                  {batches.map((batch) => {
                    const pricing = formatPricingSummary(batch);
                    return (
                      <tr
                        key={batch.id}
                        className="transition-colors hover:bg-stone-50/70 dark:hover:bg-stone-900/40"
                      >
                        <td className="py-3.5 pl-5 pr-3 align-top max-w-[260px]">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Link
                              href={`/classes/batches/${batch.id}`}
                              className="font-semibold text-stone-900 hover:text-emerald-700 dark:text-stone-100 dark:hover:text-emerald-400 truncate"
                            >
                              {batch.name}
                            </Link>
                            {batch.batchModelVersion === 1 && (
                              <span className="rounded border border-stone-200 px-1.5 py-0.5 text-[10px] font-medium text-stone-500 dark:border-stone-700 dark:text-stone-400">
                                Legacy
                              </span>
                            )}
                          </div>
                          {batch.description ? (
                            <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400 truncate">
                              {batch.description}
                            </p>
                          ) : batch.defaultSequenceVersion ? (
                            <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400 truncate">
                              Seq: {batch.defaultSequenceVersion.sequence.title} v{batch.defaultSequenceVersion.versionNumber}
                            </p>
                          ) : null}
                        </td>

                        <td className="py-3.5 px-3 align-top whitespace-nowrap">
                          <span
                            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                              CATEGORY_BADGE_CLASSES[batch.category]
                            }`}
                          >
                            {formatBatchCategory(batch)}
                          </span>
                        </td>

                        <td className="py-3.5 px-3 align-top">
                          <div className="font-medium text-stone-800 dark:text-stone-200">
                            {batch.branchName || 'Unknown branch'}
                          </div>
                          <div className="mt-0.5 text-xs text-stone-500 dark:text-stone-400 whitespace-nowrap">
                            {formatDateShort(batch.startDate)} – {formatDateShort(batch.endDate)}
                          </div>
                        </td>

                        <td className="py-3.5 px-3 align-top whitespace-nowrap">
                          <span
                            className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${
                              MODE_BADGE_CLASSES[batch.deliveryMode]
                            }`}
                          >
                            {MODE_LABELS[batch.deliveryMode] ?? batch.deliveryMode}
                          </span>
                        </td>

                        <td className="py-3.5 px-3 align-top">
                          {batch.instructorName ? (
                            <span className="text-stone-800 dark:text-stone-200">
                              {batch.instructorName}
                            </span>
                          ) : (
                            <span className="text-xs text-stone-400 dark:text-stone-500">
                              Unassigned
                            </span>
                          )}
                        </td>

                        <td className="py-3.5 px-3 align-top whitespace-nowrap">
                          {pricing ? (
                            <div>
                              <div className="font-medium text-stone-900 dark:text-stone-100">
                                {pricing.primary}
                              </div>
                              <div className="text-[11px] text-stone-500 dark:text-stone-400">
                                {pricing.secondary}
                              </div>
                            </div>
                          ) : (
                            <span className="text-xs text-stone-400 dark:text-stone-500">Not set</span>
                          )}
                        </td>

                        <td className="py-3.5 px-3 align-top whitespace-nowrap">
                          <Badge variant={STATUS_BADGE_VARIANT[batch.status] ?? 'default'}>
                            {STATUS_LABELS[batch.status] ?? batch.status}
                          </Badge>
                        </td>

                        <td className="py-3.5 pl-3 pr-5 align-top text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1">
                            <Link href={`/classes/batches/${batch.id}`}>
                              <Button size="sm" variant="ghost" title="View Workspace">
                                <Eye className="mr-1 h-3.5 w-3.5" />
                                View
                              </Button>
                            </Link>
                            {canManage && batch.status !== 'ARCHIVED' && (
                              <>
                                <Link href={`/classes/batches/${batch.id}/edit`}>
                                  <Button size="sm" variant="ghost" title="Edit Batch">
                                    <Pencil className="mr-1 h-3.5 w-3.5" />
                                    Edit
                                  </Button>
                                </Link>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  title="Archive Batch"
                                  onClick={() => setArchiveTarget(batch)}
                                  className="text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-950/30"
                                >
                                  <Archive className="mr-1 h-3.5 w-3.5" />
                                  Archive
                                </Button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Mobile Responsive Compact Card List */}
          <div className="grid grid-cols-1 gap-3 md:hidden">
            {batches.map((batch) => {
              const pricing = formatPricingSummary(batch);
              return (
                <Card key={batch.id}>
                  <CardContent className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <Link
                          href={`/classes/batches/${batch.id}`}
                          className="font-semibold text-stone-900 hover:text-emerald-700 dark:text-stone-100 block truncate"
                        >
                          {batch.name}
                        </Link>
                        <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                          {batch.branchName || 'Unknown branch'} · {formatDateShort(batch.startDate)} –{' '}
                          {formatDateShort(batch.endDate)}
                        </p>
                      </div>
                      <Badge variant={STATUS_BADGE_VARIANT[batch.status] ?? 'default'}>
                        {STATUS_LABELS[batch.status] ?? batch.status}
                      </Badge>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                          CATEGORY_BADGE_CLASSES[batch.category]
                        }`}
                      >
                        {formatBatchCategory(batch)}
                      </span>
                      <span
                        className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                          MODE_BADGE_CLASSES[batch.deliveryMode]
                        }`}
                      >
                        {MODE_LABELS[batch.deliveryMode] ?? batch.deliveryMode}
                      </span>
                      {batch.batchModelVersion === 1 && (
                        <Badge variant="outline">Legacy</Badge>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs border-t border-stone-100 pt-2.5 dark:border-stone-800">
                      <div>
                        <span className="text-stone-400 block">Teacher</span>
                        <span className="font-medium text-stone-800 dark:text-stone-200">
                          {batch.instructorName || 'Unassigned'}
                        </span>
                      </div>
                      <div>
                        <span className="text-stone-400 block">Pricing</span>
                        <span className="font-medium text-stone-800 dark:text-stone-200">
                          {pricing ? `${pricing.primary} (${pricing.secondary})` : 'Not set'}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <Link href={`/classes/batches/${batch.id}`} className="flex-1">
                        <Button size="sm" variant="primary" className="w-full">
                          View
                        </Button>
                      </Link>
                      {canManage && batch.status !== 'ARCHIVED' && (
                        <>
                          <Link href={`/classes/batches/${batch.id}/edit`}>
                            <Button size="sm" variant="outline">
                              Edit
                            </Button>
                          </Link>
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={() => setArchiveTarget(batch)}
                          >
                            Archive
                          </Button>
                        </>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </>
      )}

      {/* Archive Confirmation Dialog */}
      {archiveTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Archive Batch"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-stone-200 bg-white p-6 shadow-xl dark:border-stone-800 dark:bg-stone-950 space-y-4">
            <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
              Archive Batch?
            </h2>
            <p className="text-sm text-stone-600 dark:text-stone-400">
              Archiving <strong>{archiveTarget.name}</strong> marks it as no longer operational, cancels future scheduled sessions, and preserves all historical pricing packages and session records.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <Button
                variant="outline"
                onClick={() => setArchiveTarget(null)}
                disabled={archiving}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                onClick={handleConfirmArchive}
                disabled={archiving}
              >
                {archiving ? 'Archiving…' : 'Confirm Archive'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
