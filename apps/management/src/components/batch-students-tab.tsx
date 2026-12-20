'use client';

import React, { useEffect, useState } from 'react';
import { useLeoRefresh } from '@/lib/leo/use-leo-refresh';
import Link from 'next/link';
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
  Plus,
  Search,
  AlertCircle,
  Pause,
  Play,
  CheckCircle2,
  XCircle,
  Users,
  HeartPulse,
} from 'lucide-react';
import type {
  BatchDetails,
  BatchEnrollmentDetails,
  BatchEnrollmentStatusType,
  StudentSummary,
} from '@yogaos/contracts';
import { formatCurrencyAmount, formatDateShort } from '../lib/batch-display';

interface BatchStudentsTabProps {
  batch: BatchDetails;
  canManage: boolean; // OWNER or MANAGER and batch not ARCHIVED
  onChanged?: (message: string) => Promise<void> | void;
}

const ENROLLMENT_STATUS_BADGE: Record<
  BatchEnrollmentStatusType,
  'success' | 'warning' | 'default' | 'destructive'
> = {
  ACTIVE: 'success',
  PAUSED: 'warning',
  COMPLETED: 'default',
  CANCELLED: 'destructive',
};

const INPUT_CLASS =
  'h-9 w-full rounded-lg border border-stone-300 bg-white px-3 text-sm text-stone-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100';

export function BatchStudentsTab({
  batch,
  canManage,
  onChanged,
}: BatchStudentsTabProps) {
  const client = getApiClient();

  const [enrollments, setEnrollments] = useState<BatchEnrollmentDetails[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  // Enroll Existing Student modal
  const [showEnrollModal, setShowEnrollModal] = useState(false);
  const [studentSearch, setStudentSearch] = useState('');
  const [studentOptions, setStudentOptions] = useState<StudentSummary[]>([]);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [pricingPackageId, setPricingPackageId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [notes, setNotes] = useState('');
  const [enrolling, setEnrolling] = useState(false);
  const [enrollError, setEnrollError] = useState<string | null>(null);

  // Transition confirmation modal
  const [pendingTransition, setPendingTransition] = useState<{
    enrollment: BatchEnrollmentDetails;
    nextStatus: BatchEnrollmentStatusType;
    title: string;
    description: string;
    confirmLabel: string;
    requireReason?: boolean;
  } | null>(null);
  const [transitionReason, setTransitionReason] = useState('');
  const [transitioning, setTransitioning] = useState(false);

  // Reload when Leo changes data (a confirmed card), so this screen shows it.
  useLeoRefresh(() => loadEnrollments());

  const loadEnrollments = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await client.getBatchEnrollments(batch.id, {
        status: (statusFilter as BatchEnrollmentStatusType) || undefined,
        search: search.trim() || undefined,
        page: 1,
        limit: 100,
      });
      setEnrollments(res.enrollments);
      setTotal(res.total);
    } catch (err: any) {
      setError(err.message || 'Failed to load batch enrollments');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadEnrollments();
  }, [batch.id, statusFilter]);

  useEffect(() => {
    if (!showEnrollModal) return;
    let active = true;
    setLoadingStudents(true);
    client
      .getStudents({ search: studentSearch.trim() || undefined, page: 1, limit: 25 })
      .then((res) => {
        if (!active) return;
        setStudentOptions(res.students || []);
      })
      .catch(() => {
        if (active) setStudentOptions([]);
      })
      .finally(() => {
        if (active) setLoadingStudents(false);
      });
    return () => {
      active = false;
    };
  }, [showEnrollModal, studentSearch]);

  const activePackages = (batch.pricingPackages ?? []).filter((p) => p.isActive);

  const handleEnrollSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (enrolling) return;
    if (!selectedStudentId) {
      setEnrollError('Select an existing student to enroll.');
      return;
    }
    try {
      setEnrolling(true);
      setEnrollError(null);
      await client.enrollStudentInBatch(batch.id, {
        studentId: selectedStudentId,
        pricingPackageId: pricingPackageId || null,
        startDate: startDate ? new Date(`${startDate}T00:00:00.000Z`).toISOString() : null,
        endDate: endDate ? new Date(`${endDate}T00:00:00.000Z`).toISOString() : null,
        notes: notes.trim() || null,
      });
      setShowEnrollModal(false);
      setSelectedStudentId('');
      setPricingPackageId('');
      setStartDate('');
      setEndDate('');
      setNotes('');
      setActionSuccess('Student enrolled in batch.');
      await loadEnrollments();
      await onChanged?.('Student enrolled in batch.');
    } catch (err: any) {
      setEnrollError(err.message || 'Could not enroll student in batch.');
    } finally {
      setEnrolling(false);
    }
  };

  const handleConfirmTransition = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingTransition || transitioning) return;
    try {
      setTransitioning(true);
      setError(null);
      await client.transitionBatchEnrollment(pendingTransition.enrollment.id, {
        status: pendingTransition.nextStatus,
        reason: transitionReason.trim() || null,
      });
      setActionSuccess(
        `${pendingTransition.enrollment.studentName} marked ${pendingTransition.nextStatus}.`
      );
      setPendingTransition(null);
      setTransitionReason('');
      await loadEnrollments();
      await onChanged?.('Batch enrollment updated.');
    } catch (err: any) {
      setError(err.message || 'Could not update enrollment status.');
    } finally {
      setTransitioning(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">Enrolled Students ({total})</CardTitle>
            <CardDescription>
              Students enroll in this Batch once and become eligible for dated class session attendance.
            </CardDescription>
          </div>
          {canManage && (
            <Button
              size="sm"
              onClick={() => {
                setEnrollError(null);
                setShowEnrollModal(true);
              }}
            >
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              Enroll Existing Student
            </Button>
          )}
        </CardHeader>

        <CardContent className="space-y-4">
          {actionSuccess && (
            <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
              <span>{actionSuccess}</span>
              <button
                type="button"
                onClick={() => setActionSuccess(null)}
                className="font-bold cursor-pointer"
              >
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

          {/* Filters */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void loadEnrollments();
            }}
            className="flex flex-wrap items-center gap-2.5"
          >
            <div className="relative flex-1 min-w-[200px]">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search student name, phone, or email…"
                aria-label="Search enrolled students"
                className={`${INPUT_CLASS} pl-9`}
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter enrollment status"
              className="h-9 rounded-lg border border-stone-300 bg-white px-3 text-xs font-medium text-stone-800 focus:border-emerald-600 focus:outline-none dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
            >
              <option value="">All Statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="PAUSED">Paused</option>
              <option value="COMPLETED">Completed</option>
              <option value="CANCELLED">Cancelled</option>
            </select>

            <Button type="submit" size="sm" variant="outline">
              Search
            </Button>
          </form>

          {/* List */}
          {loading ? (
            <div className="py-8 text-center text-sm text-stone-500">Loading enrolled students…</div>
          ) : enrollments.length === 0 ? (
            <div className="rounded-xl border border-dashed border-stone-300 bg-stone-50/70 p-8 text-center dark:border-stone-700 dark:bg-stone-900/40">
              <Users className="mx-auto mb-2 h-6 w-6 text-stone-400" />
              <p className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                No Students Enrolled Yet
              </p>
              <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
                {canManage
                  ? 'Click Enroll Existing Student to add a student from your directory to this Batch.'
                  : 'No enrollments match the current filter.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-stone-200 text-xs uppercase text-stone-500 dark:border-stone-800 dark:text-stone-400">
                  <tr>
                    <th className="py-2.5 pr-4">Student</th>
                    <th className="py-2.5 pr-4">Enrolled</th>
                    <th className="py-2.5 pr-4">Pricing Package</th>
                    <th className="py-2.5 pr-4">Status</th>
                    {canManage && <th className="py-2.5 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                  {enrollments.map((enr) => (
                    <tr key={enr.id}>
                      <td className="py-3 pr-4">
                        <div className="flex items-center gap-1.5">
                          <Link
                            href={`/students/${enr.studentId}`}
                            className="font-medium text-stone-900 hover:text-emerald-700 hover:underline dark:text-stone-100 dark:hover:text-emerald-400"
                          >
                            {enr.studentName}
                          </Link>
                          {enr.hasHealthAlert && (
                            <span
                              title="Health Alert on file"
                              className="inline-flex items-center rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                            >
                              <HeartPulse className="mr-1 h-2.5 w-2.5" />
                              Health
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-stone-500 dark:text-stone-400">
                          {enr.studentPhone}
                          {enr.studentEmail ? ` · ${enr.studentEmail}` : ''}
                        </div>
                        {enr.notes && (
                          <div className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">
                            {enr.notes}
                          </div>
                        )}
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap text-xs text-stone-600 dark:text-stone-300">
                        <div>{formatDateShort(enr.enrolledAt)}</div>
                        {(enr.startDate || enr.endDate) && (
                          <div className="text-[11px] text-stone-400">
                            {enr.startDate ? formatDateShort(enr.startDate) : 'Start'} –{' '}
                            {enr.endDate ? formatDateShort(enr.endDate) : 'Open'}
                          </div>
                        )}
                      </td>
                      <td className="py-3 pr-4 text-xs text-stone-700 dark:text-stone-300">
                        {enr.pricingPackage ? (
                          <div>
                            <div className="font-medium">{enr.pricingPackage.label}</div>
                            <div className="text-stone-500">
                              {formatCurrencyAmount(
                                enr.pricingPackage.effectivePrice,
                                enr.pricingPackage.currency
                              )}
                            </div>
                          </div>
                        ) : (
                          <span className="text-stone-400">None selected</span>
                        )}
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap">
                        <Badge variant={ENROLLMENT_STATUS_BADGE[enr.status] ?? 'default'}>
                          {enr.status}
                        </Badge>
                        {enr.cancellationReason && (
                          <div className="mt-0.5 text-[11px] text-rose-600 dark:text-rose-400">
                            {enr.cancellationReason}
                          </div>
                        )}
                      </td>
                      {canManage && (
                        <td className="py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {enr.status === 'ACTIVE' && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  setPendingTransition({
                                    enrollment: enr,
                                    nextStatus: 'PAUSED',
                                    title: 'Pause Student Enrollment?',
                                    description: `Pausing ${enr.studentName} excludes them from future session rosters until resumed. Past attendance remains preserved.`,
                                    confirmLabel: 'Pause Enrollment',
                                  })
                                }
                              >
                                <Pause className="mr-1 h-3 w-3" />
                                Pause
                              </Button>
                            )}
                            {enr.status === 'PAUSED' && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  setPendingTransition({
                                    enrollment: enr,
                                    nextStatus: 'ACTIVE',
                                    title: 'Resume Student Enrollment?',
                                    description: `Resuming ${enr.studentName} restores session roster eligibility for upcoming classes.`,
                                    confirmLabel: 'Resume Enrollment',
                                  })
                                }
                              >
                                <Play className="mr-1 h-3 w-3" />
                                Resume
                              </Button>
                            )}
                            {(enr.status === 'ACTIVE' || enr.status === 'PAUSED') && (
                              <>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() =>
                                    setPendingTransition({
                                      enrollment: enr,
                                      nextStatus: 'COMPLETED',
                                      title: 'Complete Enrollment?',
                                      description: `Mark ${enr.studentName}'s enrollment in ${batch.name} as Completed. Historical attendance remains readable.`,
                                      confirmLabel: 'Mark Completed',
                                    })
                                  }
                                >
                                  <CheckCircle2 className="mr-1 h-3 w-3" />
                                  Complete
                                </Button>
                                <Button
                                  size="sm"
                                  variant="danger"
                                  onClick={() =>
                                    setPendingTransition({
                                      enrollment: enr,
                                      nextStatus: 'CANCELLED',
                                      title: 'Cancel Student Enrollment?',
                                      description: `Cancelling ${enr.studentName}'s enrollment stops future session eligibility while preserving historical attendance.`,
                                      confirmLabel: 'Confirm Cancel',
                                      requireReason: false,
                                    })
                                  }
                                >
                                  <XCircle className="mr-1 h-3 w-3" />
                                  Cancel
                                </Button>
                              </>
                            )}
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

      {/* Enroll Existing Student Modal */}
      {showEnrollModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Enroll Existing Student"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-stone-200 bg-white p-6 shadow-2xl dark:border-stone-800 dark:bg-stone-950 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                  Enroll Existing Student
                </h3>
                <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">
                  Enrolls a studio student in <strong>{batch.name}</strong> for session attendance eligibility. No invoice or booking is generated automatically.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowEnrollModal(false)}
                className="text-stone-400 hover:text-stone-700 cursor-pointer"
              >
                ×
              </button>
            </div>

            {enrollError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
                {enrollError}
              </div>
            )}

            <form onSubmit={handleEnrollSubmit} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700 dark:text-stone-300">
                  Find Student *
                </label>
                <input
                  type="text"
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  placeholder="Filter directory by name or phone…"
                  className={INPUT_CLASS}
                />
                <select
                  required
                  value={selectedStudentId}
                  onChange={(e) => setSelectedStudentId(e.target.value)}
                  className={`${INPUT_CLASS} mt-2`}
                >
                  <option value="">
                    {loadingStudents ? 'Loading students…' : 'Select a student…'}
                  </option>
                  {studentOptions.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.fullName} ({st.mobilePhone})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700 dark:text-stone-300">
                  Batch Pricing Package (Optional)
                </label>
                <select
                  value={pricingPackageId}
                  onChange={(e) => setPricingPackageId(e.target.value)}
                  className={INPUT_CLASS}
                >
                  <option value="">No pricing package selected</option>
                  {activePackages.map((pkg) => (
                    <option key={pkg.id} value={pkg.id}>
                      {pkg.label} · {formatCurrencyAmount(pkg.effectivePrice, pkg.currency)} ({pkg.durationDays}d)
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-stone-700 dark:text-stone-300">
                    Effective Start Date (Optional)
                  </label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-stone-700 dark:text-stone-300">
                    Effective End Date (Optional)
                  </label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700 dark:text-stone-300">
                  Administrative Notes (Optional)
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional enrollment notes"
                  className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-emerald-600 focus:outline-none dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowEnrollModal(false)}
                  disabled={enrolling}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={enrolling}>
                  {enrolling ? 'Enrolling…' : 'Enroll Student'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Transition Confirmation Dialog */}
      {pendingTransition && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Enrollment Update"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-stone-200 bg-white p-6 shadow-2xl dark:border-stone-800 dark:bg-stone-950 space-y-4">
            <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100">
              {pendingTransition.title}
            </h3>
            <p className="text-xs text-stone-600 dark:text-stone-400">
              {pendingTransition.description}
            </p>
            <form onSubmit={handleConfirmTransition} className="space-y-4">
              {pendingTransition.nextStatus === 'CANCELLED' && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-stone-700 dark:text-stone-300">
                    Reason (Optional)
                  </label>
                  <input
                    type="text"
                    value={transitionReason}
                    onChange={(e) => setTransitionReason(e.target.value)}
                    placeholder="e.g., Schedule change"
                    className={INPUT_CLASS}
                  />
                </div>
              )}
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setPendingTransition(null);
                    setTransitionReason('');
                  }}
                  disabled={transitioning}
                >
                  Back
                </Button>
                <Button
                  type="submit"
                  variant={pendingTransition.nextStatus === 'CANCELLED' ? 'danger' : 'primary'}
                  disabled={transitioning}
                >
                  {transitioning ? 'Updating…' : pendingTransition.confirmLabel}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
