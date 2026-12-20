'use client';

import React, { useEffect, useState } from 'react';
import { getApiClient } from '@yogaos/api-client';
import { studioInstant, studioLocalDate } from '@yogaos/contracts';
import type {
  BatchDetails,
  DeliveryModeType,
  InstructorSummary,
  SessionDetails,
} from '@yogaos/contracts';
import { Button } from '@yogaos/ui';
import {
  fetchPublishedV2SequenceOptions,
  type PublishedSequenceOption,
} from '../lib/batch-display';

interface MakeupSessionModalProps {
  open: boolean;
  batches: BatchDetails[];
  instructors: InstructorSummary[];
  timezone: string;
  fixedBatchId?: string;
  defaultBatchId?: string;
  defaultDate?: string;
  mode?: 'MAKEUP' | 'ADD_CLASS';
  defaultOriginalSessionId?: string;
  cancelledSessions?: SessionDetails[];
  onClose: () => void;
  onCreated: (session: SessionDetails) => Promise<void> | void;
}

const INPUT_CLASS =
  'mt-1 h-9 w-full rounded-lg border border-stone-300 bg-white px-3 text-sm text-stone-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100';

export function MakeupSessionModal({
  open,
  batches,
  instructors,
  timezone,
  fixedBatchId,
  defaultBatchId,
  defaultDate,
  mode = 'MAKEUP',
  defaultOriginalSessionId,
  cancelledSessions = [],
  onClose,
  onCreated,
}: MakeupSessionModalProps) {
  const client = getApiClient();

  const [batchId, setBatchId] = useState(fixedBatchId || defaultBatchId || '');
  const [originalSessionId, setOriginalSessionId] = useState(defaultOriginalSessionId || '');
  const [date, setDate] = useState(() => studioLocalDate(new Date(), timezone || 'Asia/Kolkata'));
  const [startTime, setStartTime] = useState('10:00');
  const [endTime, setEndTime] = useState('11:00');
  const [instructorId, setInstructorId] = useState('');
  const [attachedSequenceVersionId, setAttachedSequenceVersionId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [deliveryMode, setDeliveryMode] = useState<DeliveryModeType>('OFFLINE');
  const [notes, setNotes] = useState('');

  const [sequenceOptions, setSequenceOptions] = useState<PublishedSequenceOption[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    const chosenBatchId = fixedBatchId || defaultBatchId || batches[0]?.id || '';
    const batch = batches.find((b) => b.id === chosenBatchId);
    setBatchId(chosenBatchId);
    setOriginalSessionId(defaultOriginalSessionId || '');
    setDate(defaultDate || studioLocalDate(new Date(), timezone || 'Asia/Kolkata'));
    setStartTime('10:00');
    setEndTime('11:00');
    setInstructorId(batch?.instructorId || instructors[0]?.id || '');
    setAttachedSequenceVersionId(batch?.defaultSequenceVersion?.id || '');
    setTitle(mode === 'ADD_CLASS' ? '' : batch ? `${batch.name} (Makeup)` : '');
    setDescription('');
    setDeliveryMode(batch?.deliveryMode || 'OFFLINE');
    setNotes('');
  }, [open, fixedBatchId, defaultBatchId, defaultDate, mode, defaultOriginalSessionId, batches, instructors, timezone]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    fetchPublishedV2SequenceOptions(client).then((opts) => {
      if (!cancelled) setSequenceOptions(opts);
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open) return null;

  const eligibleBatches = batches.filter((b) => b.status !== 'ARCHIVED');
  const batchCancelledOptions = cancelledSessions.filter(
    (s) => s.status === 'CANCELLED' && (!batchId || s.batchId === batchId)
  );

  const handleBatchChange = (nextId: string) => {
    setBatchId(nextId);
    const nextBatch = eligibleBatches.find((b) => b.id === nextId);
    if (nextBatch) {
      if (nextBatch.instructorId) setInstructorId(nextBatch.instructorId);
      setAttachedSequenceVersionId(nextBatch.defaultSequenceVersion?.id || '');
      setDeliveryMode(nextBatch.deliveryMode || 'OFFLINE');
      setTitle(`${nextBatch.name} (Makeup)`);
    }
    setOriginalSessionId('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    if (!batchId) {
      setError('Select a Batch for the makeup class.');
      return;
    }
    const start = studioInstant(date, startTime, timezone || 'Asia/Kolkata');
    const end = studioInstant(date, endTime, timezone || 'Asia/Kolkata');
    if (!(start < end)) {
      setError('End time must be strictly after start time.');
      return;
    }
    if (!instructorId) {
      setError('Select a teacher for this makeup class.');
      return;
    }

    try {
      setSubmitting(true);
      const created = await client.createMakeupSession({
        batchId,
        originalSessionId: originalSessionId || null,
        startTimestamp: start.toISOString(),
        endTimestamp: end.toISOString(),
        instructorId,
        attachedSequenceVersionId: attachedSequenceVersionId || null,
        title: title.trim() || null,
        description: description.trim() || null,
        deliveryMode,
        notes: notes.trim() || null,
      });
      await onCreated(created);
    } catch (err: any) {
      setError(err.message || 'Failed to schedule makeup session.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'ADD_CLASS' ? 'Add Class' : 'Schedule Makeup Class'}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto"
    >
      <div className="w-full max-w-lg rounded-xl border border-stone-200 bg-white p-6 shadow-xl dark:border-stone-800 dark:bg-stone-950 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
            {mode === 'ADD_CLASS' ? 'Add Class' : 'Schedule Makeup Class'}
          </h2>
          <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">
            {mode === 'ADD_CLASS'
              ? 'Creates a one-off class for this date without changing the recurring weekly schedule planner.'
              : 'Adds an extra dated session for a batch without changing its weekly schedule slots.'}
          </p>
        </div>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {!fixedBatchId && (
            <div>
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                Batch *
              </label>
              <select
                required
                value={batchId}
                onChange={(e) => handleBatchChange(e.target.value)}
                className={INPUT_CLASS}
              >
                <option value="">Select batch</option>
                {eligibleBatches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.branchName})
                  </option>
                ))}
              </select>
            </div>
          )}

          {batchCancelledOptions.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                Replacing Cancelled Session <span className="font-normal text-stone-400">(Optional)</span>
              </label>
              <select
                value={originalSessionId}
                onChange={(e) => setOriginalSessionId(e.target.value)}
                className={INPUT_CLASS}
              >
                <option value="">Standalone makeup session</option>
                {batchCancelledOptions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.sessionDate} · {s.title || s.classTypeName} ({s.cancellationReason || 'Cancelled'})
                  </option>
                ))}
              </select>
            </div>
          )}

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
                Start Time *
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
                End Time *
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
                Teacher *
              </label>
              <select
                required
                value={instructorId}
                onChange={(e) => setInstructorId(e.target.value)}
                className={INPUT_CLASS}
              >
                <option value="">Select teacher</option>
                {instructors.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.fullName}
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
                <option value="OFFLINE">In-Studio (Offline)</option>
                <option value="ONLINE">Online</option>
                <option value="HYBRID">Hybrid</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
              Studio V3 Sequence <span className="font-normal text-stone-400">(Optional)</span>
            </label>
            <select
              value={attachedSequenceVersionId}
              onChange={(e) => setAttachedSequenceVersionId(e.target.value)}
              className={INPUT_CLASS}
            >
              <option value="">No Sequence</option>
              {sequenceOptions.map((opt) => (
                <option key={opt.versionId} value={opt.versionId}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
              Class Title <span className="font-normal text-stone-400">(Optional)</span>
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Sunday Makeup Flow"
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
              Notes <span className="font-normal text-stone-400">(Optional)</span>
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional note about makeup session"
              className={INPUT_CLASS}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Scheduling…' : 'Create Makeup Class'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
