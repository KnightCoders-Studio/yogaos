'use client';

import { useState, type FormEvent } from 'react';
import { CalendarDays, GraduationCap, ListChecks, MessageCircleQuestion, Phone, Tag, User, Wallet, type LucideIcon } from 'lucide-react';
import type { CreateReminderInput, ReminderCategory, ReminderItem, ReminderTemplateItem } from '@yogaos/contracts';
import { Button } from '@yogaos/ui';
import { CHART, type ChartColor } from './dashboard-charts';
import { FormModal } from './form-modal';

export const REMINDER_KINDS: Record<ReminderCategory, { label: string; Icon: LucideIcon; color: ChartColor }> = {
  CLASS: { label: 'Class', Icon: CalendarDays, color: 'green' },
  FEE: { label: 'Fees', Icon: Wallet, color: 'orange' },
  LEAD: { label: 'Enquiry', Icon: MessageCircleQuestion, color: 'blue' },
  REGISTRATION: { label: 'Join request', Icon: GraduationCap, color: 'violet' },
  FOLLOW_UP: { label: 'Call back', Icon: Phone, color: 'pink' },
  TASK: { label: 'Task', Icon: ListChecks, color: 'blue' },
  PERSONAL: { label: 'Personal', Icon: User, color: 'violet' },
  GENERAL: { label: 'Other', Icon: Tag, color: 'green' },
};
export const tint = (color: ChartColor) => ({ color: CHART[color], backgroundColor: `color-mix(in srgb, ${CHART[color]} 14%, transparent)` });

const pad = (n: number) => String(n).padStart(2, '0');
const localInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
/** `days` from today at `hour` o'clock. */
export const dayAt = (days: number, hour: number) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(hour, 0, 0, 0); return d; };
const inAnHour = () => new Date(Date.now() + 3_600_000);

const BEFORE: [number, string][] = [[0, 'Only at that time'], [15, '15 minutes before'], [60, '1 hour before'], [1440, '1 day before']];
const REPEAT = [['NONE', 'Does not repeat'], ['DAILY', 'Every day'], ['WEEKLY', 'Every week'], ['MONTHLY', 'Every month']] as const;
const LABEL = 'block text-sm font-semibold text-stone-800 dark:text-stone-200';
const FIELD = 'mt-1.5 w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-900 focus-visible:border-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/30 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100';
const chip = (on: boolean) => `inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${on ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-stone-200 text-stone-700 hover:border-emerald-500 dark:border-stone-700 dark:text-stone-300'}`;

/** Popup to add a reminder, or to change `item`. */
export function ReminderForm({ item, templates, onClose, onSave }: {
  item: ReminderItem | null;
  templates: ReminderTemplateItem[];
  onClose: () => void;
  onSave: (input: CreateReminderInput) => Promise<void>;
}) {
  const [title, setTitle] = useState(item?.title ?? '');
  const [notes, setNotes] = useState(item?.description ?? '');
  const [category, setCategory] = useState<ReminderCategory>(item?.category ?? 'GENERAL');
  const [due, setDue] = useState(() => localInput(item ? new Date(item.snoozedUntil ?? item.dueAt) : inAnHour()));
  const [startDue] = useState(due);
  const [before, setBefore] = useState(String(item ? item.advanceMinutes[0] ?? 0 : 15));
  const [repeat, setRepeat] = useState(item?.recurrenceRule ?? 'NONE');
  const [team, setTeam] = useState(item?.visibility === 'TEAM');
  const [important, setImportant] = useState(item?.priority === 'HIGH' || item?.priority === 'URGENT');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const quick: [string, Date][] = [['In 1 hour', inAnHour()], ...(new Date().getHours() < 17 ? [['Today 6 pm', dayAt(0, 18)] as [string, Date]] : []), ['Tomorrow 9 am', dayAt(1, 9)], ['Next week', dayAt(7, 9)]];
  const beforeChoices = BEFORE.some(([n]) => String(n) === before) ? BEFORE : [...BEFORE, [Number(before), `${before} minutes before`] as [number, string]];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const at = new Date(due);
    if (Number.isNaN(at.getTime())) return setError('Choose a date and time.');
    if (due !== startDue || !item) if (at.getTime() < Date.now() - 60_000) return setError('This time has already passed. Choose a later time.');
    setSaving(true); setError('');
    const wasImportant = item?.priority === 'HIGH' || item?.priority === 'URGENT';
    try {
      await onSave({
        title: title.trim(), description: notes.trim() || null, category,
        priority: item && important === wasImportant ? item.priority : important ? 'HIGH' : 'MEDIUM',
        visibility: team ? 'TEAM' : 'PRIVATE',
        // An unchanged time is sent as it was, so that a snooze is not lost.
        dueAt: item && due === startDue ? item.dueAt : at.toISOString(),
        advanceMinutes: item && String(item.advanceMinutes[0] ?? 0) === before ? item.advanceMinutes : before === '0' ? [] : [Number(before)],
        recurrenceRule: repeat as CreateReminderInput['recurrenceRule'],
      });
    } catch (err) { setError(err instanceof Error ? err.message : 'The reminder could not be saved.'); setSaving(false); }
  };

  return <FormModal title={item ? 'Change reminder' : 'New reminder'} subtitle="You get an alert when it is time." onClose={onClose} error={error}>
    <form onSubmit={(e) => void submit(e)} className="space-y-5">
      {!item && templates.length > 0 && <div className="flex flex-wrap gap-2">{templates.map((t) => <button key={t.id} type="button" className={chip(false)} onClick={() => {
        setTitle(t.title); setNotes(t.description ?? ''); setCategory(t.category); setRepeat(t.recurrenceRule ?? 'NONE'); setImportant(t.priority === 'HIGH' || t.priority === 'URGENT');
      }}>{t.name}</button>)}</div>}
      <label className={LABEL}>What should we remind you about?
        <input required minLength={2} maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Call Asha about the morning batch" className={`${FIELD} font-normal`} />
      </label>
      <fieldset><legend className={LABEL}>About</legend>
        <div className="mt-2 flex flex-wrap gap-2">{(Object.keys(REMINDER_KINDS) as ReminderCategory[]).map((k) => { const { label, Icon } = REMINDER_KINDS[k]; return <button key={k} type="button" aria-pressed={category === k} onClick={() => setCategory(k)} className={chip(category === k)}><Icon size={14} aria-hidden="true" />{label}</button>; })}</div>
      </fieldset>
      <div>
        <label className={LABEL}>When
          <input type="datetime-local" required value={due} onChange={(e) => setDue(e.target.value)} className={`${FIELD} font-normal`} />
        </label>
        <div className="mt-2 flex flex-wrap gap-2">{quick.map(([label, at]) => <button key={label} type="button" aria-pressed={due === localInput(at)} onClick={() => setDue(localInput(at))} className={chip(due === localInput(at))}>{label}</button>)}</div>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className={LABEL}>Alert me early
          <select value={before} onChange={(e) => setBefore(e.target.value)} className={`${FIELD} font-normal`}>{beforeChoices.map(([n, label]) => <option key={n} value={n}>{label}</option>)}</select>
        </label>
        <label className={LABEL}>Repeat
          <select value={repeat} onChange={(e) => setRepeat(e.target.value)} className={`${FIELD} font-normal`}>{REPEAT.map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select>
        </label>
      </div>
      <label className={LABEL}>Notes (optional)
        <textarea rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} className={`${FIELD} font-normal`} />
      </label>
      <div className="space-y-3 text-sm text-stone-700 dark:text-stone-300">
        <label className="flex items-center gap-3"><input type="checkbox" checked={important} onChange={(e) => setImportant(e.target.checked)} className="h-5 w-5 accent-emerald-700" />Important</label>
        <label className="flex items-center gap-3"><input type="checkbox" checked={team} onChange={(e) => setTeam(e.target.checked)} className="h-5 w-5 accent-emerald-700" />Show it to all studio staff</label>
      </div>
      <div className="flex justify-end gap-2 border-t border-stone-200 pt-4 dark:border-stone-800">
        <Button type="button" variant="outline" onClick={onClose}>Close</Button>
        <Button type="submit" variant="primary" disabled={saving}>{saving ? 'Saving…' : item ? 'Save changes' : 'Add reminder'}</Button>
      </div>
    </form>
  </FormModal>;
}
