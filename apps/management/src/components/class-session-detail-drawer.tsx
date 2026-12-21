'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '../context/auth-context';
import { getApiClient } from '@yogaos/api-client';
import { Button, Badge } from '@yogaos/ui';
import {
  X,
  Clock,
  Calendar,
  User,
  BookOpen,
  Ban,
  Plus,
  ExternalLink,
  AlertCircle,
  Repeat,
  CheckCircle2,
  ClipboardCheck,
  Play,
  Loader2,
  Video,
} from 'lucide-react';
import { SessionAttendancePanel } from './session-attendance-panel';
import {
  extractConductorSessionId,
  getTeacherSessionActionFlags,
} from '../lib/teacher-session-actions';
import { studioInstant, studioLocalDate, studioLocalTime } from '@yogaos/contracts';
import type {
  BatchDetails,
  BatchWeeklySlotDetails,
  DeliveryModeType,
  InstructorSummary,
  SessionDetails,
  SessionStatusType,
} from '@yogaos/contracts';
import {
  MONDAY_TO_SUNDAY,
  MODE_LABELS,
  type PublishedSequenceOption,
  fetchPublishedV2SequenceOptions,
} from '../lib/batch-display';

type EditScope = 'SINGLE' | 'FUTURE';

interface ClassSessionDetailDrawerProps {
  session: SessionDetails | null;
  batch?: BatchDetails | null;
  instructors: InstructorSummary[];
  timezone: string;
  canManageSession: boolean; // OWNER, MANAGER, or INSTRUCTOR
  canManageRecurring: boolean; // OWNER or MANAGER
  onClose: () => void;
  onUpdated: (message: string) => Promise<void> | void;
  onScheduleMakeup: (session: SessionDetails) => void;
}

const INPUT_CLASS =
  'mt-1 h-9 w-full rounded-lg border border-stone-300 bg-white px-3 text-sm text-stone-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100';

export function ClassSessionDetailDrawer({
  session,
  batch,
  instructors,
  timezone,
  canManageSession,
  canManageRecurring,
  onClose,
  onUpdated,
  onScheduleMakeup,
}: ClassSessionDetailDrawerProps) {
  const client = getApiClient();
  const router = useRouter();
  const {activeRole,user} = useAuth();

  const [sequenceOptions, setSequenceOptions] = useState<PublishedSequenceOption[]>([]);
  const [sourceSlot, setSourceSlot] = useState<BatchWeeklySlotDetails | null>(null);
  const [editScope, setEditScope] = useState<EditScope>('SINGLE');
  const [showEditForm, setShowEditForm] = useState(false);

  // Single occurrence ("Only this class") form state
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [instructorId, setInstructorId] = useState('');
  const [date, setDate] = useState('');
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [sequenceVersionId, setSequenceVersionId] = useState('');
  const [status, setStatus] = useState<SessionStatusType>('SCHEDULED');
  const [deliveryMode, setDeliveryMode] = useState<DeliveryModeType>('OFFLINE');

  // Recurring ("This and future classes") form state
  const [slotDayOfWeek, setSlotDayOfWeek] = useState(1);
  const [slotStartTime, setSlotStartTime] = useState('07:00');
  const [slotEndTime, setSlotEndTime] = useState('08:00');
  const [slotInstructorId, setSlotInstructorId] = useState(''); // '' = inherit batch default
  const [slotSequenceMode, setSlotSequenceMode] = useState<'INHERIT' | 'NONE' | 'CUSTOM'>('INHERIT');
  const [slotSequenceVersionId, setSlotSequenceVersionId] = useState('');
  const [slotTitle, setSlotTitle] = useState('');
  const [slotDescription, setSlotDescription] = useState('');

  // Cancellation dialog state
  const [showCancelDialog, setShowCancelDialog] = useState(false);
  const [cancellationReason, setCancellationReason] = useState('');
  const [cancelling, setCancelling] = useState(false);

  // Attendance / Roster modal state
  const [showAttendanceModal, setShowAttendanceModal] = useState(false);

  const [saving, setSaving] = useState(false);
  const [updatingLifecycle, setUpdatingLifecycle] = useState(false);
  const [launchingSequence, setLaunchingSequence] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const safeTz = timezone || 'Asia/Kolkata';

  useEffect(() => {
    if (!session) return;
    let active = true;
    fetchPublishedV2SequenceOptions(client).then((opts) => {
      if (active) setSequenceOptions(opts);
    });
    return () => {
      active = false;
    };
  }, [session?.id]);

  useEffect(() => {
    if (!session) return;
    setError(null);
    setShowEditForm(false);
    setEditScope('SINGLE');
    setShowCancelDialog(false);
    setCancellationReason('');

    const startObj = new Date(session.startTimestamp);
    const endObj = new Date(session.endTimestamp);

    setTitle(session.title || '');
    setDescription(session.description || '');
    setInstructorId(session.instructorId);
    setDate(studioLocalDate(startObj, safeTz));
    setStartTime(studioLocalTime(startObj, safeTz));
    setEndTime(studioLocalTime(endObj, safeTz));
    setSequenceVersionId(session.attachedSequenceVersionId || '');
    setStatus(session.status);
    setDeliveryMode(session.deliveryMode || 'OFFLINE');

    // Resolve backing BatchWeeklySlot when available
    const fromLoadedBatch =
      batch?.weeklySlots?.find((s) => s.id === session.sourceWeeklySlotId) ?? null;

    if (fromLoadedBatch) {
      setSourceSlot(fromLoadedBatch);
      prefillRecurringSlot(fromLoadedBatch);
    } else if (session.sourceWeeklySlotId && session.batchId && canManageRecurring) {
      client
        .getBatchWeeklySchedule(session.batchId)
        .then((slots) => {
          const found = slots.find((s) => s.id === session.sourceWeeklySlotId) ?? null;
          setSourceSlot(found);
          if (found) prefillRecurringSlot(found);
        })
        .catch(() => setSourceSlot(null));
    } else {
      setSourceSlot(null);
    }
  }, [session?.id, batch?.id, safeTz, canManageRecurring]);

  const prefillRecurringSlot = (slot: BatchWeeklySlotDetails) => {
    setSlotDayOfWeek(slot.dayOfWeek);
    setSlotStartTime(slot.startTime);
    setSlotEndTime(slot.endTime);
    setSlotInstructorId(slot.instructorId || '');
    if (slot.inheritDefaultSequence) {
      setSlotSequenceMode('INHERIT');
      setSlotSequenceVersionId('');
    } else if (slot.defaultSequenceVersionId) {
      setSlotSequenceMode('CUSTOM');
      setSlotSequenceVersionId(slot.defaultSequenceVersionId);
    } else {
      setSlotSequenceMode('NONE');
      setSlotSequenceVersionId('');
    }
    setSlotTitle(slot.title || '');
    setSlotDescription(slot.description || '');
  };

  if (!session) return null;

  const isCancelled = session.status === 'CANCELLED';
  const isCompleted = session.status === 'COMPLETED';
  const canCancel = canManageSession && !isCancelled && !isCompleted;
  const canEdit = canManageSession && !isCancelled && !isCompleted;
  const teacherFlags = getTeacherSessionActionFlags(session, canManageSession);
  const supportsRecurringScope = Boolean(
    canManageRecurring && session.batchId && session.sourceWeeklySlotId && sourceSlot && !session.isMakeup
  );

  const handleQuickStatusChange = async (nextStatus: 'IN_PROGRESS' | 'COMPLETED') => {
    if (updatingLifecycle) return;
    setUpdatingLifecycle(true);
    setError(null);
    try {
      await client.updateSession(session.id, { status: nextStatus });
      await onUpdated(
        nextStatus === 'IN_PROGRESS'
          ? 'Class started and marked In Progress.'
          : 'Class marked Completed.'
      );
    } catch (err: any) {
      setError(err?.message || 'Failed to update class status.');
    } finally {
      setUpdatingLifecycle(false);
    }
  };

  const handleLaunchSequence = async () => {
    if (launchingSequence) return;
    if (!session.attachedSequenceVersionId) {
      setError('No published Studio V3 sequence is attached to this class.');
      return;
    }
    setLaunchingSequence(true);
    setError(null);
    try {
      const res = await client.launchConductorV2ForClassSession(session.id);
      const conductorId = extractConductorSessionId(res);
      if (!conductorId) {
        throw new Error('Sequence player session could not be resolved.');
      }
      onClose();
      router.push(`/conductor-v2/${conductorId}`);
    } catch (err: any) {
      setError(err?.message || 'Unable to launch sequence playback.');
      setLaunchingSequence(false);
    }
  };

  const startFormatted = new Date(session.startTimestamp).toLocaleTimeString([], {
    timeZone: safeTz,
    hour: '2-digit',
    minute: '2-digit',
  });
  const endFormatted = new Date(session.endTimestamp).toLocaleTimeString([], {
    timeZone: safeTz,
    hour: '2-digit',
    minute: '2-digit',
  });
  const dateFormatted = new Date(session.startTimestamp).toLocaleDateString(undefined, {
    timeZone: safeTz,
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    try {
      setSaving(true);
      setError(null);

      if (editScope === 'SINGLE') {
        const start = studioInstant(date, startTime, safeTz);
        const end = studioInstant(date, endTime, safeTz);
        if (!(start < end)) {
          throw new Error('End time must be after start time.');
        }

        await client.updateSession(session.id, {
          instructorId,
          startTimestamp: start.toISOString(),
          endTimestamp: end.toISOString(),
          status: status !== session.status ? status : undefined,
          deliveryMode,
          title: title.trim() ? title.trim() : null,
          description: description.trim() ? description.trim() : null,
          attachedSequenceVersionId: sequenceVersionId || null,
        });

        await onUpdated('Updated only this class occurrence.');
      } else {
        if (!session.batchId || !session.sourceWeeklySlotId) {
          throw new Error('Recurring weekly rule is not linked to this session.');
        }
        if (slotStartTime >= slotEndTime) {
          throw new Error('End time must be after start time.');
        }
        if (slotSequenceMode === 'CUSTOM' && !slotSequenceVersionId) {
          throw new Error('Choose a published Studio V3 Sequence or pick Inherit / No Sequence.');
        }

        await client.updateBatchWeeklySlot(session.batchId, session.sourceWeeklySlotId, {
          dayOfWeek: slotDayOfWeek,
          startTime: slotStartTime,
          endTime: slotEndTime,
          instructorId: slotInstructorId || null,
          inheritDefaultSequence: slotSequenceMode === 'INHERIT',
          defaultSequenceVersionId:
            slotSequenceMode === 'CUSTOM' ? slotSequenceVersionId || null : null,
          title: slotTitle.trim() ? slotTitle.trim() : null,
          description: slotDescription.trim() ? slotDescription.trim() : null,
        });

        await onUpdated('Updated recurring weekly slot and synchronized future untouched classes.');
      }
    } catch (err: any) {
      setError(err.message || 'Could not save changes.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cancelling) return;
    const reason = cancellationReason.trim();
    if (!reason) {
      setError('A cancellation reason is required.');
      return;
    }

    try {
      setCancelling(true);
      setError(null);
      await client.cancelSession(session.id, { cancellationReason: reason });
      setShowCancelDialog(false);
      await onUpdated('Class cancelled. Future regeneration for this occurrence is blocked.');
    } catch (err: any) {
      setError(err.message || 'Failed to cancel class.');
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Class Session Details"
      className="fixed inset-0 z-50 flex justify-end bg-stone-950/45 backdrop-blur-xs animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget && !showCancelDialog) onClose();
      }}
    >
      <div className="animate-drawer-right flex h-full w-full max-w-lg flex-col border-l border-stone-200 bg-white shadow-2xl dark:border-stone-800 dark:bg-stone-950">
        {/* Drawer Header */}
        <div className="flex items-start justify-between gap-3 border-b border-stone-200 px-5 py-4 dark:border-stone-800">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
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
              >
                {session.status}
              </Badge>
              {session.isMakeup && <Badge variant="warning">Makeup Class</Badge>}
              {session.isManualOverride && !session.isMakeup && (
                <Badge variant="outline">Manual Override</Badge>
              )}
              {session.sourceWeeklySlotId && !session.isMakeup && (
                <Badge variant="outline">Recurring</Badge>
              )}
            </div>
            <h2 className="truncate text-lg font-semibold text-stone-900 dark:text-stone-100">
              {session.title || session.batchName || session.classTypeName || 'Class Session'}
            </h2>
            {session.batchName && session.batchId && (
              <Link
                href={`/classes/batches/${session.batchId}`}
                className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline dark:text-emerald-400"
              >
                {session.batchName}
                <ExternalLink className="h-3 w-3" />
              </Link>
            )}
          </div>
          <button
            type="button"
            aria-label="Close class details"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700 dark:hover:bg-stone-800 dark:hover:text-stone-200 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Class Summary Details */}
          <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-4 space-y-2.5 text-sm dark:border-stone-800 dark:bg-stone-900/60">
            <div className="flex items-center gap-2 text-stone-800 dark:text-stone-200">
              <Calendar className="h-4 w-4 shrink-0 text-stone-400" />
              <span className="font-medium">{dateFormatted}</span>
            </div>
            <div className="flex items-center gap-2 text-stone-800 dark:text-stone-200">
              <Clock className="h-4 w-4 shrink-0 text-stone-400" />
              <span>
                {startFormatted} – {endFormatted} ({safeTz}) ·{' '}
                {MODE_LABELS[session.deliveryMode] ?? session.deliveryMode}
              </span>
            </div>
            <div className="flex items-center gap-2 text-stone-800 dark:text-stone-200">
              <User className="h-4 w-4 shrink-0 text-stone-400" />
              <span>Teacher: {session.instructorName}</span>
            </div>
            <div className="flex items-center gap-2 text-stone-800 dark:text-stone-200">
              <BookOpen className="h-4 w-4 shrink-0 text-stone-400" />
              <span>
                Sequence:{' '}
                {session.attachedSequenceVersion
                  ? `${session.attachedSequenceVersion.sequence.title} · v${session.attachedSequenceVersion.versionNumber}`
                  : 'No Sequence assigned'}
              </span>
            </div>
            {session.description && (
              <p className="border-t border-stone-200 pt-2 text-xs text-stone-600 dark:border-stone-800 dark:text-stone-400">
                {session.description}
              </p>
            )}
          </div>

          {(activeRole === "OWNER" || (activeRole === "INSTRUCTOR" && session.instructorId === user?.id)) && !isCancelled && !isCompleted && (
            <fieldset className="rounded-xl border p-3 space-y-2">
              <legend className="font-semibold text-sm">Student Access</legend>
              {(["classTimeAccess", "viewSequence", "livePresentation"] as const).map((key, i) => (
                <label key={key} className="flex gap-2 text-sm">
                  <input type="checkbox" checked={session.studentAccessConfig?.[key] ?? true} onChange={async e => {
                    try { await client.updateSession(session.id, { studentAccessConfig: { ...(session.studentAccessConfig ?? { classTimeAccess: true, viewSequence: true, livePresentation: true }), [key]: e.target.checked } }); await onUpdated("Student access saved."); } catch (err) { window.alert(String(err)); }
                  }} />{["Class-Time Access", "View Sequence", "Live Presentation"][i]}
                </label>
              ))}
            </fieldset>
          )}
          {isCancelled && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200 space-y-1">
              <div className="flex items-center gap-1.5 font-semibold">
                <Ban className="h-3.5 w-3.5" />
                Class Cancelled
              </div>
              <p>Reason: {session.cancellationReason || 'No reason provided'}</p>
              <p className="text-[11px] opacity-85">
                This occurrence stays recorded and will not be regenerated by the 30-day scheduler.
              </p>
            </div>
          )}

          {isCompleted && (
            <div className="rounded-xl border border-stone-200 bg-stone-50 p-3 text-xs text-stone-600 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-400">
              <CheckCircle2 className="mr-1.5 inline h-3.5 w-3.5 text-emerald-600" />
              Completed classes are locked and cannot be edited or cancelled.
            </div>
          )}

          {/* Action Buttons Bar */}
          <div className="flex flex-wrap items-center gap-2">
            {teacherFlags.canStart && !showEditForm && (
              <Button
                size="sm"
                variant="primary"
                disabled={updatingLifecycle || launchingSequence}
                onClick={() => void handleQuickStatusChange('IN_PROGRESS')}
              >
                {updatingLifecycle ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="mr-1.5 h-3.5 w-3.5" />
                )}
                Start Class
              </Button>
            )}

            {teacherFlags.canComplete && !showEditForm && (
              <Button
                size="sm"
                variant="outline"
                className="border-emerald-600 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-500 dark:text-emerald-300"
                disabled={updatingLifecycle || launchingSequence}
                onClick={() => void handleQuickStatusChange('COMPLETED')}
              >
                {updatingLifecycle ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                )}
                Complete Class
              </Button>
            )}

            {teacherFlags.canLaunchSequence && (
              <Button
                size="sm"
                variant="outline"
                disabled={launchingSequence || updatingLifecycle}
                onClick={() => void handleLaunchSequence()}
              >
                {launchingSequence ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <BookOpen className="mr-1.5 h-3.5 w-3.5" />
                )}
                Launch / Resume Sequence
              </Button>
            )}

            {canEdit && !showEditForm && (
              <Button size="sm" variant="outline" onClick={() => setShowEditForm(true)}>
                Edit Class
              </Button>
            )}

            {!isCancelled && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setShowAttendanceModal(true)}
              >
                <ClipboardCheck className="mr-1.5 h-3.5 w-3.5" />
                Attendance / Roster
              </Button>
            )}

            {!isCancelled && (
              <Link href={`/classes/sessions/${session.id}/attendance`}>
                <Button size="sm" variant="outline">
                  Open Class
                </Button>
              </Link>
            )}

            {teacherFlags.canJoinLive && (
              <Link href={`/live/${session.id}`}>
                <Button size="sm" variant="outline">
                  <Video className="mr-1.5 h-3.5 w-3.5" />
                  Live Classroom
                </Button>
              </Link>
            )}

            {canCancel && (
              <Button
                size="sm"
                variant="danger"
                onClick={() => {
                  setError(null);
                  setShowCancelDialog(true);
                }}
              >
                <Ban className="mr-1.5 h-3.5 w-3.5" />
                Cancel Class
              </Button>
            )}

            {isCancelled && canManageRecurring && session.batchId && (
              <Button
                size="sm"
                onClick={() => {
                  onClose();
                  onScheduleMakeup(session);
                }}
              >
                <Plus className="mr-1.5 h-3.5 w-3.5" />
                Schedule Makeup Class
              </Button>
            )}
          </div>

          {/* Explicit Edit Form: Only this class vs This and future classes */}
          {showEditForm && canEdit && (
            <form
              onSubmit={handleSaveEdit}
              className="rounded-xl border border-stone-200 bg-white p-4 space-y-4 dark:border-stone-800 dark:bg-stone-900"
            >
              <div className="space-y-2">
                <span className="block text-xs font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
                  Edit Scope
                </span>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setEditScope('SINGLE')}
                    className={`rounded-lg border p-2.5 text-left transition-colors cursor-pointer ${
                      editScope === 'SINGLE'
                        ? 'border-emerald-600 bg-emerald-50/70 dark:border-emerald-500 dark:bg-emerald-950/30'
                        : 'border-stone-200 hover:border-stone-300 dark:border-stone-700'
                    }`}
                  >
                    <div className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                      Only this class
                    </div>
                    <div className="mt-0.5 text-[11px] text-stone-500 dark:text-stone-400">
                      Updates just this date ({date}). Leaves weekly routine unchanged.
                    </div>
                  </button>

                  {supportsRecurringScope && (
                    <button
                      type="button"
                      onClick={() => setEditScope('FUTURE')}
                      className={`rounded-lg border p-2.5 text-left transition-colors cursor-pointer ${
                        editScope === 'FUTURE'
                          ? 'border-emerald-600 bg-emerald-50/70 dark:border-emerald-500 dark:bg-emerald-950/30'
                          : 'border-stone-200 hover:border-stone-300 dark:border-stone-700'
                      }`}
                    >
                      <div className="flex items-center gap-1 text-xs font-semibold text-stone-900 dark:text-stone-100">
                        <Repeat className="h-3 w-3 text-emerald-600" />
                        This and future classes
                      </div>
                      <div className="mt-0.5 text-[11px] text-stone-500 dark:text-stone-400">
                        Updates weekly slot &amp; syncs untouched future classes.
                      </div>
                    </button>
                  )}
                </div>

                {editScope === 'FUTURE' && supportsRecurringScope && (
                  <p className="rounded-md bg-amber-50 px-3 py-2 text-[11px] text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                    Past, completed, cancelled, and manually overridden classes are preserved automatically.
                  </p>
                )}
              </div>

              {editScope === 'SINGLE' ? (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                      Class Title (Optional)
                    </label>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder={session.batchName || 'Uses batch name'}
                      className={INPUT_CLASS}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                      Description (Optional)
                    </label>
                    <textarea
                      rows={2}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-emerald-600 focus:outline-none dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                        Teacher *
                      </label>
                      <select
                        required
                        value={instructorId}
                        onChange={(e) => setInstructorId(e.target.value)}
                        className={INPUT_CLASS}
                      >
                        {instructors.map((inst) => (
                          <option key={inst.id} value={inst.id}>
                            {inst.fullName}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                        Status
                      </label>
                      <select
                        value={status}
                        onChange={(e) => setStatus(e.target.value as SessionStatusType)}
                        className={INPUT_CLASS}
                      >
                        <option value="SCHEDULED">Scheduled</option>
                        <option value="IN_PROGRESS">In Progress</option>
                        <option value="COMPLETED">Completed (Final)</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                        Date *
                      </label>
                      <input
                        type="date"
                        required
                        value={date}
                        onChange={(e) => setDate(e.target.value)}
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                        Start *
                      </label>
                      <input
                        type="time"
                        required
                        value={startTime}
                        onChange={(e) => setStartTime(e.target.value)}
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                        End *
                      </label>
                      <input
                        type="time"
                        required
                        value={endTime}
                        onChange={(e) => setEndTime(e.target.value)}
                        className={INPUT_CLASS}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                        Studio V3 Sequence
                      </label>
                      <select
                        value={sequenceVersionId}
                        onChange={(e) => setSequenceVersionId(e.target.value)}
                        className={INPUT_CLASS}
                      >
                        <option value="">No Sequence assigned</option>
                        {sequenceOptions.map((seq) => (
                          <option key={seq.versionId} value={seq.versionId}>
                            {seq.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                        Delivery Mode
                      </label>
                      <select
                        value={deliveryMode}
                        onChange={(e) => setDeliveryMode(e.target.value as DeliveryModeType)}
                        className={INPUT_CLASS}
                      >
                        <option value="OFFLINE">Offline (Studio)</option>
                        <option value="ONLINE">Online (Live Video)</option>
                        <option value="HYBRID">Hybrid (Studio + Online)</option>
                      </select>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                        Weekday *
                      </label>
                      <select
                        value={slotDayOfWeek}
                        onChange={(e) => setSlotDayOfWeek(Number(e.target.value))}
                        className={INPUT_CLASS}
                      >
                        {MONDAY_TO_SUNDAY.map((d) => (
                          <option key={d.dayOfWeek} value={d.dayOfWeek}>
                            {d.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                        Start Time *
                      </label>
                      <input
                        type="time"
                        required
                        value={slotStartTime}
                        onChange={(e) => setSlotStartTime(e.target.value)}
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                        End Time *
                      </label>
                      <input
                        type="time"
                        required
                        value={slotEndTime}
                        onChange={(e) => setSlotEndTime(e.target.value)}
                        className={INPUT_CLASS}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                      Recurring Teacher
                    </label>
                    <select
                      value={slotInstructorId}
                      onChange={(e) => setSlotInstructorId(e.target.value)}
                      className={INPUT_CLASS}
                    >
                      <option value="">
                        Inherit Batch Default ({batch?.instructorName || 'Unassigned'})
                      </option>
                      {instructors.map((inst) => (
                        <option key={inst.id} value={inst.id}>
                          {inst.fullName}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                        Recurring Sequence Rule
                      </label>
                      <select
                        value={slotSequenceMode}
                        onChange={(e) =>
                          setSlotSequenceMode(e.target.value as 'INHERIT' | 'NONE' | 'CUSTOM')
                        }
                        className={INPUT_CLASS}
                      >
                        <option value="INHERIT">Inherit Batch Default</option>
                        <option value="NONE">No Sequence</option>
                        <option value="CUSTOM">Specific Published Sequence</option>
                      </select>
                    </div>

                    {slotSequenceMode === 'CUSTOM' && (
                      <div>
                        <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                          Sequence *
                        </label>
                        <select
                          value={slotSequenceVersionId}
                          onChange={(e) => setSlotSequenceVersionId(e.target.value)}
                          className={INPUT_CLASS}
                        >
                          <option value="">Select sequence…</option>
                          {sequenceOptions.map((seq) => (
                            <option key={seq.versionId} value={seq.versionId}>
                              {seq.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                      Class Title (Optional)
                    </label>
                    <input
                      type="text"
                      value={slotTitle}
                      onChange={(e) => setSlotTitle(e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                      Description (Optional)
                    </label>
                    <textarea
                      rows={2}
                      value={slotDescription}
                      onChange={(e) => setSlotDescription(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-emerald-600 focus:outline-none dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
                    />
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setShowEditForm(false)}
                  disabled={saving}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={saving}>
                  {saving
                    ? 'Saving…'
                    : editScope === 'SINGLE'
                    ? 'Save Only This Class'
                    : 'Save This & Future Classes'}
                </Button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* Dedicated Class Cancellation Confirmation Modal */}
      {showCancelDialog && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Class Cancellation"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-stone-200 bg-white p-6 shadow-2xl dark:border-stone-800 dark:bg-stone-950 space-y-4">
            <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100">
              Cancel Class Session?
            </h3>
            <p className="text-xs text-stone-600 dark:text-stone-400">
              This cancels only the class on <strong>{dateFormatted}</strong> ({startFormatted} –{' '}
              {endFormatted}). The recurring weekly routine and other sessions remain untouched, and
              this occurrence will not be regenerated automatically.
            </p>
            <form onSubmit={handleConfirmCancel} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                  Cancellation Reason *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={cancellationReason}
                  onChange={(e) => setCancellationReason(e.target.value)}
                  placeholder="e.g., Teacher unavailable, public holiday"
                  className={INPUT_CLASS}
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setShowCancelDialog(false);
                    setCancellationReason('');
                  }}
                  disabled={cancelling}
                >
                  Keep Class
                </Button>
                <Button type="submit" variant="danger" disabled={cancelling}>
                  {cancelling ? 'Cancelling…' : 'Confirm Cancellation'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Session Attendance & Roster Modal */}
      {showAttendanceModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Session Attendance and Roster"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 p-4"
        >
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-xl border border-stone-200 bg-white shadow-2xl dark:border-stone-800 dark:bg-stone-950">
            <div className="flex items-center justify-between border-b border-stone-200 px-5 py-3.5 dark:border-stone-800">
              <div className="flex items-center gap-3">
                <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                  Attendance / Roster
                </h3>
                <Link
                  href={`/classes/sessions/${session.id}/attendance`}
                  className="text-xs font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                >
                  Open Full Page ↗
                </Link>
              </div>
              <button
                type="button"
                aria-label="Close attendance"
                onClick={() => setShowAttendanceModal(false)}
                className="rounded-lg p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700 dark:hover:bg-stone-800 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="overflow-y-auto p-5">
              <SessionAttendancePanel
                sessionId={session.id}
                timezone={safeTz}
                canMark={canManageSession}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
