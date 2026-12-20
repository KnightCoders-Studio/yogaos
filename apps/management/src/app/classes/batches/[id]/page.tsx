'use client';

import React, { useState, useEffect, use } from 'react';
import Link from 'next/link';
import { useAuth } from '../../../../context/auth-context';
import { getApiClient, type BatchStudentRoster } from '@yogaos/api-client';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, Button, Badge } from '@yogaos/ui';
import type { BatchDetails, InstructorSummary, SessionDetails } from '@yogaos/contracts';
import { SequenceBatchAssignment } from '../../../../components/sequence-batch-assignment';

const DAYS_OF_WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function BatchDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const resolvedParams = use(params);
  const batchId = resolvedParams.id;

  const { activeTenantId, activeRole, token } = useAuth();
  const [batch, setBatch] = useState<BatchDetails | null>(null);
  const [sessions, setSessions] = useState<SessionDetails[]>([]);
  const [roster, setRoster] = useState<BatchStudentRoster | null>(null);
  const [rosterError, setRosterError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);

  // Cancellation Modal
  const [cancelModalSession, setCancelModalSession] = useState<SessionDetails | null>(null);
  const [cancellationReason, setCancellationReason] = useState('');

  // Assign Teacher Modal
  const [instructors, setInstructors] = useState<InstructorSummary[]>([]);
  const [showAssignTeacher, setShowAssignTeacher] = useState(false);
  const [selectedInstructorId, setSelectedInstructorId] = useState('');
  const [savingTeacher, setSavingTeacher] = useState(false);
  const [showSequenceAssignment, setShowSequenceAssignment] = useState(false);

  const client = getApiClient();
  if (token) client.setAuthToken(token);
  if (activeTenantId) client.setTenantId(activeTenantId);

  const canManage = activeRole === 'OWNER' || activeRole === 'MANAGER' || activeRole === 'INSTRUCTOR';
  const canManageSequence = activeRole === 'OWNER' || activeRole === 'MANAGER';

  const loadBatchData = async () => {
    if (!activeTenantId || !batchId) return;
    try {
      setLoading(true);
      setError(null);
      setRosterError(null);
      const [b, instList, studentRoster] = await Promise.all([
        client.getBatch(batchId),
        client.getInstructors().catch(() => []),
        // The roster needs student permissions; the rest of the page still works without it.
        client.getBatchStudents(batchId).catch((rosterErr: any) => {
          setRosterError(rosterErr?.message || 'Could not load students');
          return null;
        }),
      ]);
      setRoster(studentRoster);
      setBatch(b);
      setInstructors(instList);
      setSelectedInstructorId(b.instructorId);

      // Load sessions for this batch (next 60 days)
      const now = new Date();
      const startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
      const endDate = new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000).toISOString();
      const sList = await client.getSessions({
        startDate,
        endDate,
        branchId: b.branchId,
      });
      // Filter for this batch
      setSessions(sList.filter((s) => s.batchId === batchId));
    } catch (err: any) {
      setError(err.message || 'Failed to load batch details');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBatchData();
  }, [activeTenantId, batchId]);

  const handleGenerateNext30Days = async () => {
    if (!batch) return;
    try {
      setGenerating(true);
      setError(null);
      // Next 30 days from now or last session
      const targetDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      const result = await client.generateBatchSessions(batch.id, targetDate);
      setActionSuccess(`Generated ${result.generatedCount} sessions successfully.`);
      await loadBatchData();
    } catch (err: any) {
      setError(err.message || 'Failed to generate sessions');
    } finally {
      setGenerating(false);
    }
  };

  const handleCancelSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelModalSession) return;
    try {
      setError(null);
      await client.cancelSession(cancelModalSession.id, {
        cancellationReason,
      });
      setCancelModalSession(null);
      setCancellationReason('');
      setActionSuccess('Session cancelled successfully.');
      await loadBatchData();
    } catch (err: any) {
      setError(err.message || 'Failed to cancel session');
    }
  };

  const handleAssignTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!batch || !selectedInstructorId) return;
    try {
      setSavingTeacher(true);
      setError(null);
      await client.updateBatch(batch.id, { instructorId: selectedInstructorId });
      setShowAssignTeacher(false);
      setActionSuccess('Batch teacher assigned and upcoming scheduled sessions updated.');
      await loadBatchData();
    } catch (err: any) {
      setError(err?.message || 'Failed to assign teacher to batch');
    } finally {
      setSavingTeacher(false);
    }
  };

  if (loading) {
    return (
      <div className="container mx-auto max-w-7xl px-4 py-12 text-center text-stone-500">
        Loading batch information...
      </div>
    );
  }

  if (!batch) {
    return (
      <div className="container mx-auto max-w-7xl px-4 py-12 text-center">
        <h2 className="text-lg font-bold text-stone-900">Batch Not Found</h2>
        <Link href="/classes" className="mt-4 inline-block text-sm text-emerald-700 underline">
          Back to Classes & Batches
        </Link>
      </div>
    );
  }

  return (
    <div className="w-full py-2 sm:py-4">
      {/* Breadcrumb / Back Link */}
      <div className="mb-4">
        <Link href="/classes" className="text-xs font-semibold text-emerald-700 hover:underline">
          ← Back to Classes & Batches
        </Link>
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

      {/* Header */}
      <div className="mb-6 flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight text-stone-900">{batch.name}</h1>
            <Badge
              variant={
                batch.status === 'ACTIVE'
                  ? 'success'
                  : batch.status === 'PAUSED'
                  ? 'warning'
                  : 'outline'
              }
            >
              {batch.status}
            </Badge>
          </div>
          <p className="mt-1 text-sm text-stone-600">
            {batch.classTypeName} • {batch.branchName} • {batch.roomName}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link href="/classes/schedule">
            <Button variant="outline">View on Calendar</Button>
          </Link>
          {canManage && (
            <Button onClick={handleGenerateNext30Days} disabled={generating}>
              {generating ? 'Generating...' : '+ Generate Next 30 Days'}
            </Button>
          )}
        </div>
      </div>

      {/* Info Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-stone-500">Weekly Schedule</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-xl font-bold text-stone-900">
              {batch.daysOfWeek.map((d) => DAYS_OF_WEEK[d]).join(', ')}
            </div>
            <div className="text-sm text-stone-600 mt-1">
              {batch.startTime} - {batch.endTime} ({batch.sessionDurationMins} mins)
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2 flex flex-row items-center justify-between">
            <CardTitle className="text-sm font-medium text-stone-500">Instructor &amp; Room</CardTitle>
            {canManage && (
              <button
                type="button"
                onClick={() => setShowAssignTeacher(true)}
                className="text-xs font-semibold text-emerald-700 hover:underline cursor-pointer"
              >
                Assign / Change
              </button>
            )}
          </CardHeader>
          <CardContent>
            <div className="text-xl font-bold text-stone-900">{batch.instructorName}</div>
            <div className="text-sm text-stone-600 mt-1">
              Room: {batch.roomName} (Max: {batch.roomMaxCapacity})
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-stone-500">Capacity & Dates</CardTitle>
          </CardHeader>
          <CardContent>
            {roster && (
              <div className="mb-1 text-xs font-semibold text-emerald-700">
                {roster.activeCount} of {batch.capacity} seats filled
              </div>
            )}
            <div className="text-xl font-bold text-stone-900">
              {batch.capacity} Students{' '}
              <span className="text-xs text-stone-400 font-normal">
                / {batch.roomMaxCapacity} mats
              </span>
            </div>
            <div className="text-sm text-stone-600 mt-1">
              Started {new Date(batch.startDate).toLocaleDateString()}
              {batch.endDate ? ` • Ends ${new Date(batch.endDate).toLocaleDateString()}` : ' • Ongoing'}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card className="mb-8">
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base">Students in this batch</CardTitle>
            <CardDescription>
              Course trainees are added automatically when their admission is confirmed. Members appear when their plan is tied to this batch.
            </CardDescription>
          </div>
          {roster && (
            <span className="text-xs font-medium text-stone-500">
              {roster.activeCount} active / {batch.capacity} seats
            </span>
          )}
        </CardHeader>
        <CardContent className="p-0">
          {rosterError ? (
            <p className="px-4 pb-4 text-sm text-stone-500">{rosterError}</p>
          ) : !roster ? (
            <p className="px-4 pb-4 text-sm text-stone-500" role="status">Loading students…</p>
          ) : roster.students.length === 0 ? (
            <p className="px-4 pb-4 text-sm text-stone-500">
              No students yet. Confirm a course admission for this batch, or assign a plan tied to it.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm text-stone-700">
                <thead className="border-b border-stone-200 bg-stone-50 text-xs uppercase text-stone-500">
                  <tr>
                    <th className="px-4 py-3">Student</th>
                    <th className="px-4 py-3">Phone</th>
                    <th className="px-4 py-3">Joined through</th>
                    <th className="px-4 py-3">Since</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {roster.students.map((row) => (
                    <tr key={`${row.source}-${row.studentId}-${row.program}`}>
                      <td className="px-4 py-3">
                        <Link href={`/students/${row.studentId}`} className="font-medium text-stone-900 hover:text-emerald-700 hover:underline">
                          {row.fullName}
                        </Link>
                        {row.email && <div className="text-xs text-stone-500">{row.email}</div>}
                      </td>
                      <td className="px-4 py-3">{row.mobilePhone || '—'}</td>
                      <td className="px-4 py-3">
                        <span className={`mr-2 rounded px-1.5 py-0.5 text-[10px] font-semibold ${row.source === 'COURSE' ? 'bg-indigo-50 text-indigo-700' : 'bg-stone-100 text-stone-600'}`}>
                          {row.source === 'COURSE' ? (row.programKind === 'YTTC' ? 'YTTC' : 'Course') : 'Plan'}
                        </span>
                        {row.program}
                      </td>
                      <td className="px-4 py-3">
                        {new Date(row.since).toLocaleDateString()}
                        {row.until && <div className="text-xs text-stone-500">until {new Date(row.until).toLocaleDateString()}</div>}
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={row.status === 'ACTIVE' ? 'success' : row.status === 'COMPLETED' ? 'outline' : 'warning'}>
                          {row.status}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="mb-8">
        <CardHeader className="flex flex-row items-center justify-between">
          <div><CardTitle className="text-base">Default Sequence</CardTitle><CardDescription>Sequence version pinned to this batch</CardDescription></div>
          {canManageSequence && <Button variant="outline" onClick={() => setShowSequenceAssignment(true)}>{batch.defaultSequenceVersion ? 'Change' : 'Assign'}</Button>}
        </CardHeader>
        <CardContent>
          {batch.defaultSequenceVersion ? <div><p className="font-semibold text-stone-900">{batch.defaultSequenceVersion.sequence.title}</p><p className="mt-1 text-sm text-stone-600">Version {batch.defaultSequenceVersion.versionNumber} · {Math.floor(batch.defaultSequenceVersion.totalEstimatedDurationSecs / 60)} min {batch.defaultSequenceVersion.totalEstimatedDurationSecs % 60} sec · Published</p>{canManageSequence && <button onClick={async () => { try { await client.removeBatchDefaultSequence(batch.id); await loadBatchData(); setActionSuccess('Default Sequence removed.'); } catch (e: any) { setError(e.message ?? 'Could not remove Sequence'); } }} className="mt-3 text-sm text-rose-700 hover:underline">Remove</button>}</div> : <p className="text-sm text-stone-500">No sequence assigned. Save and publish a sequence, then select <strong>Assign</strong> here. <Link href="/sequences-v2" className="font-medium text-emerald-700 underline">Open Sequences</Link></p>}
        </CardContent>
      </Card>
      {showSequenceAssignment && <SequenceBatchAssignment batchId={batch.id} onClose={() => setShowSequenceAssignment(false)} onAssigned={() => { void loadBatchData(); }} />}

      {/* Generated Session Instances List */}
      <div className="mb-6 flex justify-between items-center">
        <div>
          <h2 className="text-lg font-bold text-stone-900">Generated Session Instances</h2>
          <p className="text-xs text-stone-500">
            Each individual session can be rescheduled or cancelled without breaking the recurring
            schedule series.
          </p>
        </div>
        <span className="text-xs text-stone-500 font-medium">
          {sessions.length} sessions in view window
        </span>
      </div>

      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-stone-700">
              <thead className="border-b border-stone-200 bg-stone-50 text-xs uppercase text-stone-500">
                <tr>
                  <th className="px-4 py-3">Session Date</th>
                  <th className="px-4 py-3">Timing (Local)</th>
                  <th className="px-4 py-3">Room</th>
                  <th className="px-4 py-3">Instructor</th>
                  <th className="px-4 py-3">Capacity</th>
                  <th className="px-4 py-3">Status</th>
                  {canManage && <th className="px-4 py-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {sessions.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-stone-500">
                      No upcoming sessions generated. Click "+ Generate Next 30 Days" above to
                      populate sessions.
                    </td>
                  </tr>
                ) : (
                  sessions.map((s) => {
                    const startDateObj = new Date(s.startTimestamp);
                    const endDateObj = new Date(s.endTimestamp);
                    const timeStr = `${startDateObj.toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })} - ${endDateObj.toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}`;
                    const isCancelled = s.status === 'CANCELLED';

                    return (
                      <tr key={s.id} className="hover:bg-stone-50/50">
                        <td className="px-4 py-3 font-medium text-stone-900">
                          {startDateObj.toLocaleDateString(undefined, {
                            weekday: 'short',
                            year: 'numeric',
                            month: 'short',
                            day: 'numeric',
                          })}
                        </td>
                        <td className="px-4 py-3 text-stone-700">{timeStr}</td>
                        <td className="px-4 py-3 text-stone-600">{s.roomName}</td>
                        <td className="px-4 py-3 font-medium text-stone-800">
                          {s.instructorName}
                        </td>
                        <td className="px-4 py-3">{s.capacity} mats</td>
                        <td className="px-4 py-3">
                          <Badge
                            variant={
                              s.status === 'SCHEDULED'
                                ? 'success'
                                : s.status === 'IN_PROGRESS'
                                ? 'default'
                                : s.status === 'COMPLETED'
                                ? 'outline'
                                : 'destructive'
                            }
                          >
                            {s.status}
                          </Badge>
                          {isCancelled && s.cancellationReason && (
                            <div className="text-xs text-red-600 mt-0.5 line-clamp-1">
                              Reason: {s.cancellationReason}
                            </div>
                          )}
                        </td>
                        {canManage && (
                          <td className="px-4 py-3 text-right">
                            {!isCancelled && (
                              <button
                                onClick={() => setCancelModalSession(s)}
                                className="text-xs text-stone-500 hover:text-red-700 font-medium"
                              >
                                Cancel Instance
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* ASSIGN TEACHER MODAL */}
      {showAssignTeacher && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl">
            <h2 className="mb-1 text-lg font-bold text-stone-900">Assign Teacher to Batch</h2>
            <p className="mb-4 text-xs text-stone-500">
              Changing the batch instructor automatically updates all future scheduled sessions for this batch.
            </p>
            <form onSubmit={handleAssignTeacher} className="space-y-4">
              <div>
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-medium text-stone-700">Teacher *</label>
                  <Link href="/teachers" className="text-[11px] font-semibold text-emerald-700 hover:underline">
                    + Add Teacher Profile
                  </Link>
                </div>
                <select
                  required
                  value={selectedInstructorId}
                  onChange={(e) => setSelectedInstructorId(e.target.value)}
                  className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                >
                  {instructors.map((inst) => (
                    <option key={inst.id} value={inst.id}>
                      {inst.displayName || inst.fullName} ({inst.role})
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setShowAssignTeacher(false)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={savingTeacher}>
                  {savingTeacher ? 'Saving...' : 'Assign Teacher'}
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
              This will cancel the session on{' '}
              <strong className="text-stone-900">
                {new Date(cancelModalSession.startTimestamp).toLocaleDateString()}
              </strong>{' '}
              without affecting other recurring sessions in this batch.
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
                  placeholder="e.g. Instructor ill, Studio maintenance, Public holiday"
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
                <Button type="submit" variant="danger">
                  Confirm Cancellation
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
