'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { getApiClient } from '@yogaos/api-client';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, Button, Badge } from '@yogaos/ui';
import {
  Plus,
  Pencil,
  Trash2,
  Clock,
  UserCheck,
  Layers,
  CheckCircle2,
  AlertCircle,
  Power,
} from 'lucide-react';
import type {
  BatchDetails,
  BatchWeeklySlotDetails,
  InstructorSummary,
} from '@yogaos/contracts';
import {
  MONDAY_TO_SUNDAY,
  type PublishedSequenceOption,
  fetchPublishedV2SequenceOptions,
} from '../lib/batch-display';

interface BatchWeeklyPlannerProps {
  batch: BatchDetails;
  instructors: InstructorSummary[];
  isEditable: boolean;
  onChanged: (message: string) => Promise<void> | void;
  onPublishRequested?: () => Promise<void> | void;
  publishing?: boolean;
}

interface SlotEditorState {
  mode: 'create' | 'edit';
  slotId?: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  instructorId: string; // '' = inherit batch default
  sequenceMode: 'INHERIT' | 'NONE' | 'CUSTOM';
  defaultSequenceVersionId: string;
  title: string;
  description: string;
  isActive: boolean;
}

const INPUT_CLASS =
  'h-9 w-full rounded-lg border border-stone-300 bg-white px-3 text-sm text-stone-900 placeholder:text-stone-400 transition-colors focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:bg-stone-100 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 dark:placeholder:text-stone-500 dark:disabled:bg-stone-800';

export function BatchWeeklyPlanner({
  batch,
  instructors,
  isEditable,
  onChanged,
  onPublishRequested,
  publishing = false,
}: BatchWeeklyPlannerProps) {
  const client = getApiClient();

  const [slots, setSlots] = useState<BatchWeeklySlotDetails[]>(batch.weeklySlots ?? []);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [sequenceOptions, setSequenceOptions] = useState<PublishedSequenceOption[]>([]);
  const [sequencesLoading, setSequencesLoading] = useState(false);

  const [editor, setEditor] = useState<SlotEditorState | null>(null);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [savingSlot, setSavingSlot] = useState(false);

  const [confirmRemoveSlot, setConfirmRemoveSlot] = useState<BatchWeeklySlotDetails | null>(null);
  const [removingSlot, setRemovingSlot] = useState(false);

  useEffect(() => {
    setSlots(batch.weeklySlots ?? []);
  }, [batch.weeklySlots]);

  const reloadSlots = async () => {
    try {
      setLoading(true);
      setError(null);
      const list = await client.getBatchWeeklySchedule(batch.id);
      setSlots(list);
    } catch (err: any) {
      setError(err.message || 'Failed to load weekly schedule slots');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    setSequencesLoading(true);
    fetchPublishedV2SequenceOptions(client)
      .then((opts) => {
        if (!cancelled) setSequenceOptions(opts);
      })
      .finally(() => {
        if (!cancelled) setSequencesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const slotsByDay = useMemo(() => {
    const grouped = new Map<number, BatchWeeklySlotDetails[]>();
    for (const d of MONDAY_TO_SUNDAY) grouped.set(d.dayOfWeek, []);
    for (const slot of slots) {
      const list = grouped.get(slot.dayOfWeek) ?? [];
      list.push(slot);
      grouped.set(slot.dayOfWeek, list);
    }
    return grouped;
  }, [slots]);

  const activeSlots = useMemo(() => slots.filter((s) => s.isActive), [slots]);
  const missingTeacherOnActive = activeSlots.some((s) => !s.effectiveInstructorId);
  const canPublishReady =
    batch.status === 'DRAFT' && activeSlots.length > 0 && !missingTeacherOnActive;

  const openCreateForDay = (dayOfWeek: number) => {
    setEditorError(null);
    setEditor({
      mode: 'create',
      dayOfWeek,
      startTime: '07:00',
      endTime: '08:00',
      instructorId: '',
      sequenceMode: 'INHERIT',
      defaultSequenceVersionId: '',
      title: '',
      description: '',
      isActive: true,
    });
  };

  const openEditSlot = (slot: BatchWeeklySlotDetails) => {
    setEditorError(null);
    const sequenceMode: 'INHERIT' | 'NONE' | 'CUSTOM' = slot.inheritDefaultSequence
      ? 'INHERIT'
      : slot.defaultSequenceVersionId
        ? 'CUSTOM'
        : 'NONE';

    setEditor({
      mode: 'edit',
      slotId: slot.id,
      dayOfWeek: slot.dayOfWeek,
      startTime: slot.startTime,
      endTime: slot.endTime,
      instructorId: slot.instructorId ?? '',
      sequenceMode,
      defaultSequenceVersionId: slot.defaultSequenceVersionId ?? '',
      title: slot.title ?? '',
      description: slot.description ?? '',
      isActive: slot.isActive,
    });
  };

  const handleSaveSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editor || savingSlot) return;
    setEditorError(null);

    if (!editor.startTime || !editor.endTime || editor.startTime >= editor.endTime) {
      setEditorError('Start time must be strictly before end time.');
      return;
    }
    if (editor.sequenceMode === 'CUSTOM' && !editor.defaultSequenceVersionId) {
      setEditorError('Choose a published Studio V3 sequence or switch Sequence mode to Inherit / None.');
      return;
    }

    const payload = {
      dayOfWeek: editor.dayOfWeek,
      startTime: editor.startTime,
      endTime: editor.endTime,
      instructorId: editor.instructorId || null,
      inheritDefaultSequence: editor.sequenceMode === 'INHERIT',
      defaultSequenceVersionId:
        editor.sequenceMode === 'CUSTOM' ? editor.defaultSequenceVersionId || null : null,
      title: editor.title.trim() || null,
      description: editor.description.trim() || null,
      isActive: editor.isActive,
    };

    try {
      setSavingSlot(true);
      if (editor.mode === 'create') {
        await client.createBatchWeeklySlot(batch.id, payload);
        setEditor(null);
        await reloadSlots();
        await onChanged(
          batch.status === 'PUBLISHED'
            ? 'Weekly slot added and upcoming sessions generated.'
            : 'Weekly slot added to Draft schedule.'
        );
      } else if (editor.slotId) {
        await client.updateBatchWeeklySlot(batch.id, editor.slotId, payload);
        setEditor(null);
        await reloadSlots();
        await onChanged(
          batch.status === 'PUBLISHED'
            ? 'Weekly slot updated and untouched future sessions synchronized.'
            : 'Weekly slot updated.'
        );
      }
    } catch (err: any) {
      setEditorError(err.message || 'Could not save weekly slot.');
    } finally {
      setSavingSlot(false);
    }
  };

  const handleToggleSlotActive = async (slot: BatchWeeklySlotDetails) => {
    try {
      setError(null);
      await client.updateBatchWeeklySlot(batch.id, slot.id, { isActive: !slot.isActive });
      await reloadSlots();
      await onChanged(
        !slot.isActive
          ? 'Weekly slot enabled.'
          : 'Weekly slot deactivated and future untouched sessions cancelled.'
      );
    } catch (err: any) {
      setError(err.message || 'Could not toggle weekly slot status.');
    }
  };

  const handleConfirmRemove = async () => {
    if (!confirmRemoveSlot || removingSlot) return;
    try {
      setRemovingSlot(true);
      setError(null);
      await client.removeBatchWeeklySlot(batch.id, confirmRemoveSlot.id, 'DELETE');
      setConfirmRemoveSlot(null);
      await reloadSlots();
      await onChanged('Weekly slot removed. Future untouched sessions cancelled; historical records preserved.');
    } catch (err: any) {
      setError(err.message || 'Could not remove weekly slot.');
    } finally {
      setRemovingSlot(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Planner Summary & Publish Readiness Card */}
      <Card>
        <CardContent className="p-4 sm:p-5">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                  Weekly Schedule Planner
                </h2>
                <Badge variant={activeSlots.length > 0 ? 'success' : 'outline'}>
                  {activeSlots.length} Active {activeSlots.length === 1 ? 'Slot' : 'Slots'}
                </Badge>
              </div>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Configure recurring classes across Monday–Sunday in your studio timezone. Batch defaults:{' '}
                <strong className="text-stone-700 dark:text-stone-300">
                  {batch.instructorName || 'No default teacher'}
                </strong>{' '}
                ·{' '}
                <strong className="text-stone-700 dark:text-stone-300">
                  {batch.defaultSequenceVersion
                    ? `${batch.defaultSequenceVersion.sequence.title} v${batch.defaultSequenceVersion.versionNumber}`
                    : 'No default sequence'}
                </strong>
                .
              </p>
            </div>

            {batch.status === 'DRAFT' && isEditable && onPublishRequested && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Button
                  size="sm"
                  disabled={!canPublishReady || publishing}
                  onClick={() => void onPublishRequested()}
                >
                  <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                  {publishing ? 'Publishing & Generating…' : 'Publish Batch & Generate Sessions'}
                </Button>
              </div>
            )}
          </div>

          {batch.status === 'DRAFT' && (activeSlots.length === 0 || missingTeacherOnActive) && (
            <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
              {activeSlots.length === 0
                ? 'Add at least one active weekly slot below to enable publishing.'
                : 'Every active weekly slot needs a teacher (either via Batch default teacher or per-slot selection) before publishing.'}
            </div>
          )}
        </CardContent>
      </Card>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Monday - Sunday 7-Day Planner */}
      <div className="space-y-3">
        {MONDAY_TO_SUNDAY.map(({ dayOfWeek, label }) => {
          const daySlots = slotsByDay.get(dayOfWeek) ?? [];
          const activeDayCount = daySlots.filter((s) => s.isActive).length;
          const isDayOn = activeDayCount > 0;
          const isEditingThisDay = editor && editor.dayOfWeek === dayOfWeek;

          return (
            <Card key={dayOfWeek} className={isDayOn ? 'border-stone-200 dark:border-stone-800' : 'opacity-90'}>
              <CardHeader className="py-3.5 px-4 sm:px-5 border-b border-stone-100 dark:border-stone-800/80">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="text-sm font-semibold text-stone-900 dark:text-stone-100 w-24">
                      {label}
                    </span>
                    <Badge variant={isDayOn ? 'success' : 'outline'}>
                      {isDayOn ? `ON · ${activeDayCount} ${activeDayCount === 1 ? 'class' : 'classes'}` : 'OFF'}
                    </Badge>
                    {daySlots.length > activeDayCount && (
                      <span className="text-xs text-stone-400">
                        ({daySlots.length - activeDayCount} inactive)
                      </span>
                    )}
                  </div>

                  {isEditable && (
                    <Button
                      size="sm"
                      variant={isDayOn ? 'outline' : 'secondary'}
                      onClick={() => openCreateForDay(dayOfWeek)}
                      disabled={Boolean(editor)}
                    >
                      <Plus className="mr-1 h-3.5 w-3.5" />
                      Add Class
                    </Button>
                  )}
                </div>
              </CardHeader>

              <CardContent className="p-4 sm:px-5 space-y-3">
                {daySlots.length === 0 && !isEditingThisDay ? (
                  <p className="text-xs text-stone-400 dark:text-stone-500 py-1">
                    No classes scheduled on {label}. {isEditable ? 'Click "Add Class" to enable this day.' : ''}
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {daySlots.map((slot) => {
                      const isEditingThisSlot =
                        editor?.mode === 'edit' && editor.slotId === slot.id;
                      if (isEditingThisSlot) return null;

                      return (
                        <div
                          key={slot.id}
                          className={`flex flex-col gap-3 rounded-lg border p-3.5 sm:flex-row sm:items-center sm:justify-between ${
                            slot.isActive
                              ? 'border-stone-200 bg-stone-50/60 dark:border-stone-800 dark:bg-stone-900/40'
                              : 'border-dashed border-stone-300 bg-stone-100/60 opacity-75 dark:border-stone-700 dark:bg-stone-900/20'
                          }`}
                        >
                          <div className="space-y-1.5 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                                <Clock className="h-3.5 w-3.5 shrink-0" />
                                {slot.startTime} – {slot.endTime}
                              </span>
                              <span className="text-sm font-medium text-stone-900 dark:text-stone-100">
                                {slot.title || batch.name}
                              </span>
                              {!slot.isActive && <Badge variant="outline">Inactive</Badge>}
                            </div>

                            {slot.description && (
                              <p className="text-xs text-stone-600 dark:text-stone-400">
                                {slot.description}
                              </p>
                            )}

                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-stone-600 dark:text-stone-400">
                              <span className="inline-flex items-center gap-1.5">
                                <UserCheck className="h-3.5 w-3.5 text-stone-400" />
                                <strong className="font-medium text-stone-800 dark:text-stone-200">
                                  {slot.effectiveInstructorName || 'Unassigned'}
                                </strong>
                                {slot.inheritsInstructor ? (
                                  <span className="rounded bg-stone-200/70 px-1.5 py-0.5 text-[10px] text-stone-600 dark:bg-stone-800 dark:text-stone-400">
                                    Inherits Batch default
                                  </span>
                                ) : (
                                  <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] text-sky-800 dark:bg-sky-950/60 dark:text-sky-300">
                                    Slot override
                                  </span>
                                )}
                              </span>

                              <span className="inline-flex items-center gap-1.5">
                                <Layers className="h-3.5 w-3.5 text-stone-400" />
                                {slot.effectiveSequenceVersion ? (
                                  <>
                                    <span className="font-medium text-stone-800 dark:text-stone-200">
                                      {slot.effectiveSequenceVersion.sequence.title} · v
                                      {slot.effectiveSequenceVersion.versionNumber}
                                    </span>
                                    <span className="rounded bg-stone-200/70 px-1.5 py-0.5 text-[10px] text-stone-600 dark:bg-stone-800 dark:text-stone-400">
                                      {slot.inheritDefaultSequence ? 'Inherits Batch default' : 'Slot override'}
                                    </span>
                                  </>
                                ) : (
                                  <span className="text-stone-500">
                                    No Sequence{' '}
                                    {slot.inheritDefaultSequence ? '(Batch default: None)' : '(Slot override: None)'}
                                  </span>
                                )}
                              </span>
                            </div>
                          </div>

                          {isEditable && (
                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => openEditSlot(slot)}
                                disabled={Boolean(editor)}
                              >
                                <Pencil className="mr-1 h-3.5 w-3.5" />
                                Edit
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => void handleToggleSlotActive(slot)}
                                disabled={Boolean(editor)}
                                title={slot.isActive ? 'Deactivate slot' : 'Activate slot'}
                              >
                                <Power className="mr-1 h-3.5 w-3.5" />
                                {slot.isActive ? 'Disable' : 'Enable'}
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setConfirmRemoveSlot(slot)}
                                disabled={Boolean(editor)}
                                className="text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-950/30"
                              >
                                <Trash2 className="mr-1 h-3.5 w-3.5" />
                                Remove
                              </Button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Inline Slot Add/Edit Form */}
                {isEditingThisDay && editor && (
                  <form
                    onSubmit={handleSaveSlot}
                    className="rounded-lg border border-emerald-200 bg-emerald-50/30 p-4 space-y-4 dark:border-emerald-900/60 dark:bg-emerald-950/20"
                  >
                    <div className="flex items-center justify-between">
                      <h4 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                        {editor.mode === 'create' ? `New Class on ${label}` : `Edit Class Slot (${label})`}
                      </h4>
                    </div>

                    {editorError && (
                      <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
                        {editorError}
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-stone-700 dark:text-stone-300">
                          Weekday *
                        </label>
                        <select
                          value={editor.dayOfWeek}
                          onChange={(e) =>
                            setEditor((prev) => (prev ? { ...prev, dayOfWeek: Number(e.target.value) } : null))
                          }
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
                        <label className="mb-1 block text-xs font-medium text-stone-700 dark:text-stone-300">
                          Start Time *
                        </label>
                        <input
                          type="time"
                          required
                          value={editor.startTime}
                          onChange={(e) =>
                            setEditor((prev) => (prev ? { ...prev, startTime: e.target.value } : null))
                          }
                          className={INPUT_CLASS}
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-medium text-stone-700 dark:text-stone-300">
                          End Time *
                        </label>
                        <input
                          type="time"
                          required
                          value={editor.endTime}
                          onChange={(e) =>
                            setEditor((prev) => (prev ? { ...prev, endTime: e.target.value } : null))
                          }
                          className={INPUT_CLASS}
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-medium text-stone-700 dark:text-stone-300">
                          Teacher
                        </label>
                        <select
                          value={editor.instructorId}
                          onChange={(e) =>
                            setEditor((prev) => (prev ? { ...prev, instructorId: e.target.value } : null))
                          }
                          className={INPUT_CLASS}
                        >
                          <option value="">
                            Inherit Batch Default ({batch.instructorName || 'Unassigned'})
                          </option>
                          {instructors.map((inst) => (
                            <option key={inst.id} value={inst.id}>
                              {inst.fullName}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-stone-700 dark:text-stone-300">
                          Class Title <span className="font-normal text-stone-400">(Optional)</span>
                        </label>
                        <input
                          type="text"
                          value={editor.title}
                          onChange={(e) =>
                            setEditor((prev) => (prev ? { ...prev, title: e.target.value } : null))
                          }
                          placeholder={`Defaults to "${batch.name}"`}
                          className={INPUT_CLASS}
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-medium text-stone-700 dark:text-stone-300">
                          Studio V3 Sequence <span className="font-normal text-stone-400">(Optional)</span>
                        </label>
                        <select
                          value={
                            editor.sequenceMode === 'INHERIT'
                              ? '__INHERIT__'
                              : editor.sequenceMode === 'NONE'
                                ? '__NONE__'
                                : editor.defaultSequenceVersionId
                          }
                          disabled={sequencesLoading}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === '__INHERIT__') {
                              setEditor((prev) =>
                                prev
                                  ? { ...prev, sequenceMode: 'INHERIT', defaultSequenceVersionId: '' }
                                  : null
                              );
                            } else if (val === '__NONE__') {
                              setEditor((prev) =>
                                prev
                                  ? { ...prev, sequenceMode: 'NONE', defaultSequenceVersionId: '' }
                                  : null
                              );
                            } else {
                              setEditor((prev) =>
                                prev
                                  ? { ...prev, sequenceMode: 'CUSTOM', defaultSequenceVersionId: val }
                                  : null
                              );
                            }
                          }}
                          className={INPUT_CLASS}
                        >
                          <option value="__INHERIT__">
                            Inherit Batch Default (
                            {batch.defaultSequenceVersion
                              ? `${batch.defaultSequenceVersion.sequence.title} · v${batch.defaultSequenceVersion.versionNumber}`
                              : 'No Sequence'}
                            )
                          </option>
                          <option value="__NONE__">No Sequence (Slot Override)</option>
                          {sequenceOptions.map((opt) => (
                            <option key={opt.versionId} value={opt.versionId}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-stone-700 dark:text-stone-300">
                        Class Description <span className="font-normal text-stone-400">(Optional)</span>
                      </label>
                      <input
                        type="text"
                        value={editor.description}
                        onChange={(e) =>
                          setEditor((prev) => (prev ? { ...prev, description: e.target.value } : null))
                        }
                        placeholder="Optional session theme, props, or focus notes"
                        className={INPUT_CLASS}
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <label className="inline-flex items-center gap-2 text-xs text-stone-700 dark:text-stone-300">
                        <input
                          type="checkbox"
                          checked={editor.isActive}
                          onChange={(e) =>
                            setEditor((prev) => (prev ? { ...prev, isActive: e.target.checked } : null))
                          }
                          className="h-4 w-4 rounded border-stone-300 text-emerald-600 focus:ring-emerald-500"
                        />
                        Active slot (generates upcoming sessions when batch is Published)
                      </label>

                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setEditor(null)}
                          disabled={savingSlot}
                        >
                          Cancel
                        </Button>
                        <Button type="submit" size="sm" disabled={savingSlot}>
                          {savingSlot ? 'Saving…' : editor.mode === 'create' ? 'Save Slot' : 'Save Changes'}
                        </Button>
                      </div>
                    </div>
                  </form>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Confirmation Dialog before slot removal */}
      {confirmRemoveSlot && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Remove Weekly Slot"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-stone-200 bg-white p-6 shadow-xl dark:border-stone-800 dark:bg-stone-950 space-y-4">
            <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100">
              Remove Weekly Class Slot?
            </h3>
            <p className="text-sm text-stone-600 dark:text-stone-400">
              Removing{' '}
              <strong>
                {confirmRemoveSlot.title || batch.name} ({confirmRemoveSlot.startTime} –{' '}
                {confirmRemoveSlot.endTime})
              </strong>{' '}
              stops future generation for this slot and cancels untouched future scheduled sessions. Completed, cancelled, and manually overridden sessions remain preserved.
            </p>
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => setConfirmRemoveSlot(null)}
                disabled={removingSlot}
              >
                Cancel
              </Button>
              <Button variant="danger" onClick={handleConfirmRemove} disabled={removingSlot}>
                {removingSlot ? 'Removing…' : 'Confirm Remove'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
